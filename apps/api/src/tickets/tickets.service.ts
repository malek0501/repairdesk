import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  canTransition,
  TICKET_STATUSES,
  type AssignmentSettings,
  type ChangeStatusInput,
  type CreateTicketInput,
  type NotificationEvent,
  type TicketListQuery,
  type TicketStatus,
  type UpdateTicketInput,
} from '@repairdesk/shared';
import { randomBytes } from 'crypto';
import { PoolClient } from 'pg';
import { v7 as uuidv7 } from 'uuid';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { CryptoService } from '../common/crypto.service';
import { DatabaseService } from '../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';

/** Which status changes trigger a customer message. */
const STATUS_NOTIFICATIONS: Partial<Record<TicketStatus, NotificationEvent>> = {
  awaiting_approval: 'awaiting_approval',
  awaiting_parts: 'awaiting_parts',
  ready: 'ready',
};

const BOARD_STATUSES = TICKET_STATUSES.filter((s) => s !== 'picked_up' && s !== 'cancelled');
const CLOSED: readonly TicketStatus[] = ['picked_up', 'cancelled'];

// passcode_enc is deliberately never selected; only has_passcode is exposed.
const SELECT = `
  SELECT t.id, t.number, t.status, t.problem, t.estimate_amount, t.final_amount, t.assigned_to, t.promised_at,
         t.public_token, t.created_at, t.updated_at, t.customer_id, t.device_id,
         (t.passcode_enc IS NOT NULL) AS has_passcode,
         (SELECT CASE WHEN q.status = 'pending' AND q.expires_at <= now() THEN 'expired' ELSE q.status END
            FROM ticket_quotes q WHERE q.ticket_id = t.id ORDER BY q.created_at DESC LIMIT 1) AS quote_status,
         c.name AS customer_name, c.phone AS customer_phone, a.name AS assigned_name,
         d.brand, d.model, d.imei, d.color
  FROM tickets t
  JOIN customers c ON c.id = t.customer_id
  JOIN devices d ON d.id = t.device_id
  LEFT JOIN users a ON a.id = t.assigned_to`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toTicket(r: any) {
  return {
    ...r,
    // bigint columns arrive as strings from pg; amounts are well below 2^53.
    estimate_amount: r.estimate_amount === null ? null : Number(r.estimate_amount),
    final_amount: r.final_amount === null ? null : Number(r.final_amount),
  };
}

@Injectable()
export class TicketsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(user: AuthUser, input: CreateTicketInput) {
    const ticketId = uuidv7();
    await this.db.withTenant(user.shopId, async (c) => {
      const cust = await c.query('SELECT 1 FROM customers WHERE id = $1 AND deleted_at IS NULL', [input.customerId]);
      if (!cust.rowCount) throw new NotFoundException('Customer not found');
      if (input.assignedTo) await this.assertAssignable(c, input.assignedTo);
      const auto = input.assignedTo ? null : await this.autoAssignee(c, user);
      const assignee = input.assignedTo ?? auto;

      const deviceId = uuidv7();
      await c.query(
        `INSERT INTO devices (id, shop_id, customer_id, brand, model, imei, color) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [deviceId, user.shopId, input.customerId, input.device.brand, input.device.model, input.device.imei ?? null, input.device.color ?? null],
      );

      // The row lock on shops serializes concurrent creations, so numbers are gapless and unique per shop.
      const { rows } = await c.query('UPDATE shops SET ticket_counter = ticket_counter + 1 WHERE id = $1 RETURNING ticket_counter', [user.shopId]);

      await c.query(
        `INSERT INTO tickets (id, shop_id, number, customer_id, device_id, problem, estimate_amount, promised_at, passcode_enc, assigned_to, public_token)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          ticketId, user.shopId, rows[0].ticket_counter, input.customerId, deviceId, input.problem,
          input.estimateAmount ?? null, input.promisedAt ?? null,
          input.passcode ? this.crypto.encrypt(input.passcode) : null,
          assignee ?? null, randomBytes(32).toString('base64url'),
        ],
      );
      await this.event(c, user, ticketId, { type: 'created', toStatus: 'received' });
      if (assignee) await this.event(c, user, ticketId, { type: 'assigned', note: await this.nameOf(c, assignee) });
      await this.notifications.enqueue(c, user.shopId, ticketId, 'ticket_received');
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'ticket.created', entity: 'ticket', entityId: ticketId });
    });
    return this.get(user, ticketId);
  }

  async get(user: AuthUser, id: string) {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query(`${SELECT} WHERE t.id = $1`, [id]);
      if (!rows[0]) throw new NotFoundException('Ticket not found');
      const events = await c.query(
        `SELECT e.id, e.type, e.from_status, e.to_status, e.note, e.actor_id, u.name AS actor_name, e.created_at
         FROM ticket_events e LEFT JOIN users u ON u.id = e.actor_id
         WHERE e.ticket_id = $1 ORDER BY e.id`,
        [id],
      );
      const quotes = await c.query(
        `SELECT q.id, q.amount, q.previous_amount, q.reason, q.expires_at, q.created_at, q.decided_at, q.decided_via, q.decision_note,
                CASE WHEN q.status = 'pending' AND q.expires_at <= now() THEN 'expired' ELSE q.status END AS status,
                u.name AS created_by_name, d.name AS decided_by_name
         FROM ticket_quotes q LEFT JOIN users u ON u.id = q.created_by LEFT JOIN users d ON d.id = q.decided_by
         WHERE q.ticket_id = $1 ORDER BY q.created_at DESC`,
        [id],
      );
      return { ...toTicket(rows[0]), events: events.rows, quotes: quotes.rows.map((q) => ({ ...q, amount: Number(q.amount), previous_amount: q.previous_amount === null ? null : Number(q.previous_amount) })) };
    });
  }

  async list(user: AuthUser, q: TicketListQuery) {
    return this.db.withTenant(user.shopId, async (c) => {
      const params: unknown[] = [];
      const where: string[] = ['TRUE'];
      for (const [col, val] of [['t.status', q.status], ['t.customer_id', q.customerId], ['t.id <', q.cursor]] as const) {
        if (val === undefined) continue;
        params.push(val);
        where.push(col.endsWith('<') ? `${col} $${params.length}` : `${col} = $${params.length}`);
      }
      if (q.scope !== 'all') {
        params.push(CLOSED);
        where.push(q.scope === 'closed' ? `t.status = ANY($${params.length})` : `NOT (t.status = ANY($${params.length}))`);
      }
      if (q.q) {
        const text = q.q.replace(/^#/, '').trim();
        // "#12" or a short number ("12") means repair number 12 only: matching it inside phone numbers would bury the answer.
        if (/^[0-9]{1,9}$/.test(text) && (q.q.startsWith('#') || text.length <= 5)) {
          params.push(Number(text));
          where.push(`t.number = $${params.length}`);
        } else {
          const like = '%' + text.replace(/[\\%_]/g, (ch) => '\\' + ch) + '%'; // % and _ are plain characters here
          params.push(like);
          const ilike = `$${params.length}`;
          where.push(`(d.brand ILIKE ${ilike} OR d.model ILIKE ${ilike} OR d.imei ILIKE ${ilike} OR c.name ILIKE ${ilike} OR c.phone ILIKE ${ilike} OR (d.brand || ' ' || d.model) ILIKE ${ilike})`);
        }
      }
      // Dates are the shop's calendar days (a repair dropped off at 23:30 local time belongs to that day)
      for (const [day, op] of [[q.from, '>='], [q.to, '<=']] as const) {
        if (!day) continue;
        params.push(day);
        where.push(`(t.created_at AT TIME ZONE (SELECT timezone FROM shops LIMIT 1))::date ${op} $${params.length}::date`);
      }
      params.push(q.limit + 1);
      const { rows } = await c.query(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY t.id DESC LIMIT $${params.length}`, params);
      const hasMore = rows.length > q.limit;
      const items = (hasMore ? rows.slice(0, q.limit) : rows).map(toTicket);
      return { items, nextCursor: hasMore ? items[items.length - 1].id : null };
    });
  }

  /** Kanban data: per active status, the true count plus the most recently updated N cards. */
  async board(user: AuthUser, perColumn = 20) {
    return this.db.withTenant(user.shopId, async (c) => {
      const counts = await c.query('SELECT status, count(*)::int AS n FROM tickets WHERE status = ANY($1) GROUP BY status', [BOARD_STATUSES]);
      const cards = await c.query(
        `SELECT * FROM (
           SELECT ranked.*, row_number() OVER (PARTITION BY status ORDER BY updated_at DESC) AS rn FROM (${SELECT}
             WHERE t.status = ANY($1)) ranked
         ) x WHERE rn <= $2 ORDER BY status, updated_at DESC`,
        [BOARD_STATUSES, perColumn],
      );
      const columns = Object.fromEntries(BOARD_STATUSES.map((s) => [s, { count: 0, items: [] as unknown[] }]));
      for (const r of counts.rows) columns[r.status].count = r.n;
      for (const r of cards.rows) {
        delete r.rn;
        columns[r.status].items.push(toTicket(r));
      }
      return { columns };
    });
  }

  async update(user: AuthUser, id: string, input: UpdateTicketInput) {
    const map = {
      problem: 'problem', estimateAmount: 'estimate_amount', finalAmount: 'final_amount',
      promisedAt: 'promised_at', assignedTo: 'assigned_to',
    } as const;
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [key, col] of Object.entries(map)) {
      const v = input[key as keyof UpdateTicketInput];
      if (v === undefined) continue;
      params.push(v);
      sets.push(`${col} = $${params.length}`);
    }
    if (!sets.length) return this.get(user, id);
    params.push(id);

    await this.db.withTenant(user.shopId, async (c) => {
      if (input.assignedTo) await this.assertAssignable(c, input.assignedTo);
      const res = await c.query(`UPDATE tickets SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length}`, params);
      if (!res.rowCount) throw new NotFoundException('Ticket not found');
      const others = Object.keys(input).filter((k) => k !== 'assignedTo');
      if (others.length) await this.event(c, user, id, { type: 'updated', note: others.join(',') });
      if (input.assignedTo !== undefined) await this.event(c, user, id, { type: 'assigned', note: input.assignedTo ? await this.nameOf(c, input.assignedTo) : '' });
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'ticket.updated', entity: 'ticket', entityId: id, meta: { fields: Object.keys(input) } });
    });
    return this.get(user, id);
  }

  async changeStatus(user: AuthUser, id: string, input: ChangeStatusInput) {
    await this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query('SELECT status FROM tickets WHERE id = $1 FOR UPDATE', [id]);
      if (!rows[0]) throw new NotFoundException('Ticket not found');
      const from = rows[0].status as TicketStatus;
      if (!canTransition(from, input.status)) {
        throw new ConflictException(`Cannot move a ticket from "${from}" to "${input.status}"`);
      }
      // Closing a ticket erases the stored device passcode.
      await c.query(
        `UPDATE tickets SET status = $2, updated_at = now(), passcode_enc = CASE WHEN $3 THEN NULL ELSE passcode_enc END WHERE id = $1`,
        [id, input.status, CLOSED.includes(input.status)],
      );
      if (input.status !== 'awaiting_approval') {
        // The repair moved on (closed, or the shop overrode the wait): an open proposal can no longer be answered, so it is withdrawn.
        await c.query("UPDATE ticket_quotes SET status = 'withdrawn' WHERE ticket_id = $1 AND status = 'pending'", [id]);
      }
      await this.event(c, user, id, { type: 'status_changed', fromStatus: from, toStatus: input.status, note: input.note });
      const taken = await c.query('SELECT assigned_to FROM tickets WHERE id = $1', [id]);
      if (!taken.rows[0].assigned_to) {
        const auto = await this.autoAssignee(c, user);
        if (auto) {
          await c.query('UPDATE tickets SET assigned_to = $2 WHERE id = $1', [id, auto]);
          await this.event(c, user, id, { type: 'assigned', note: await this.nameOf(c, auto) });
        }
      }
      const notify = STATUS_NOTIFICATIONS[input.status];
      if (notify) await this.notifications.enqueue(c, user.shopId, id, notify);
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'ticket.status_changed', entity: 'ticket', entityId: id, meta: { from, to: input.status } });
    });
    return this.get(user, id);
  }

  /** Only the assigned technician (or an owner/manager) may reveal a passcode, only while the ticket is open. */
  async revealPasscode(user: AuthUser, id: string) {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query('SELECT status, assigned_to, passcode_enc FROM tickets WHERE id = $1', [id]);
      const t = rows[0];
      if (!t) throw new NotFoundException('Ticket not found');
      const privileged = user.role === 'owner' || user.role === 'manager';
      if (!privileged && t.assigned_to !== user.userId) throw new ForbiddenException('Ticket is not assigned to you');
      if (!t.passcode_enc || CLOSED.includes(t.status)) throw new NotFoundException('No passcode stored');
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'ticket.passcode_revealed', entity: 'ticket', entityId: id });
      return { passcode: this.crypto.decrypt(t.passcode_enc) };
    });
  }

  async publicStatus(token: string, pool: DatabaseService['pool']) {
    const { rows } = await pool.query('SELECT * FROM public_ticket_status($1)', [token]);
    if (!rows[0]) throw new NotFoundException();
    return rows[0];
  }

  /**
   * Who a new or untouched repair is assigned to automatically: a technician is always assigned to the repairs they register or work on.
   * Owners and managers only when the shop asked for it (shops where the owner repairs too).
   */
  private async autoAssignee(c: PoolClient, user: AuthUser): Promise<string | null> {
    if (user.role === 'technician') return user.userId;
    if (user.role !== 'owner' && user.role !== 'manager') return null;
    const { rows } = await c.query("SELECT settings->'assignment'->>'autoCreator' AS on FROM shops WHERE id = $1", [user.shopId]);
    return rows[0]?.on === 'true' ? user.userId : null;
  }

  private async nameOf(c: PoolClient, userId: string) {
    return (await c.query('SELECT name FROM users WHERE id = $1', [userId])).rows[0]?.name ?? '';
  }

  /** People a repair can be assigned to (active staff who repair or run the shop). */
  async assignees(user: AuthUser) {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query("SELECT id, name, role FROM users WHERE status = 'active' AND role IN ('owner','manager','technician') ORDER BY name");
      return rows as Array<{ id: string; name: string; role: string }>;
    });
  }

  async getAssignmentSettings(user: AuthUser): Promise<AssignmentSettings> {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query("SELECT settings->'assignment'->>'autoCreator' AS on FROM shops WHERE id = $1", [user.shopId]);
      return { autoCreator: rows[0]?.on === 'true' };
    });
  }

  async setAssignmentSettings(user: AuthUser, s: AssignmentSettings) {
    return this.db.withTenant(user.shopId, async (c) => {
      await c.query("UPDATE shops SET settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{assignment}', $2::jsonb, true) WHERE id = $1", [user.shopId, JSON.stringify(s)]);
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'settings.assignment_changed', entity: 'shop', entityId: user.shopId, meta: { ...s } });
      return s;
    });
  }

  private async assertAssignable(c: PoolClient, userId: string) {
    const r = await c.query("SELECT 1 FROM users WHERE id = $1 AND status = 'active'", [userId]);
    if (!r.rowCount) throw new BadRequestException('Assignee not found in this shop');
  }

  private event(
    c: PoolClient,
    user: AuthUser,
    ticketId: string,
    e: { type: string; fromStatus?: string; toStatus?: string; note?: string },
  ) {
    return c.query(
      `INSERT INTO ticket_events (id, shop_id, ticket_id, type, from_status, to_status, note, actor_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [uuidv7(), user.shopId, ticketId, e.type, e.fromStatus ?? null, e.toStatus ?? null, e.note ?? null, user.userId],
    );
  }
}
