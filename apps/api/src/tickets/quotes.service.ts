import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { QUOTE_VALID_DAYS, type ProposeQuoteInput, type StaffQuoteDecisionInput, type TicketStatus } from '@repairdesk/shared';
import { v7 as uuidv7 } from 'uuid';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { DatabaseService } from '../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';
import { TicketsService } from './tickets.service';

/** Statuses from which a price proposal makes sense (the repair has been looked at, and is not finished). */
const CAN_PROPOSE: readonly TicketStatus[] = ['diagnosed', 'awaiting_approval', 'awaiting_parts', 'repairing'];

@Injectable()
export class QuotesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly tickets: TicketsService,
  ) {}

  /**
   * Staff proposes a price. The repair moves to "awaiting approval" and the customer is messaged a link where they accept
   * or decline. A newer proposal replaces any open one. The ticket's price only changes when the customer says yes.
   */
  async propose(user: AuthUser, ticketId: string, input: ProposeQuoteInput) {
    await this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query('SELECT status, estimate_amount FROM tickets WHERE id = $1 FOR UPDATE', [ticketId]);
      const t = rows[0];
      if (!t) throw new NotFoundException('Ticket not found');
      if (!CAN_PROPOSE.includes(t.status)) throw new ConflictException(`A quote cannot be proposed while the repair is "${t.status}"`);

      await c.query("UPDATE ticket_quotes SET status = 'withdrawn' WHERE ticket_id = $1 AND status = 'pending'", [ticketId]);
      const id = uuidv7();
      await c.query(
        `INSERT INTO ticket_quotes (id, shop_id, ticket_id, amount, previous_amount, reason, expires_at, created_by)
         VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(days => $7), $8)`,
        [id, user.shopId, ticketId, input.amount, t.estimate_amount, input.reason, QUOTE_VALID_DAYS, user.userId],
      );
      if (t.status !== 'awaiting_approval') await c.query("UPDATE tickets SET status = 'awaiting_approval', updated_at = now() WHERE id = $1", [ticketId]);
      else await c.query('UPDATE tickets SET updated_at = now() WHERE id = $1', [ticketId]);
      await this.event(c, user, ticketId, 'quote_proposed', t.status, 'awaiting_approval', `${input.amount}${input.reason ? ` - ${input.reason}` : ''}`);
      await this.notifications.enqueue(c, user.shopId, ticketId, 'awaiting_approval', { estimate: input.amount });
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'quote.proposed', entity: 'ticket', entityId: ticketId, meta: { quote: id, amount: input.amount, previous: t.estimate_amount === null ? null : Number(t.estimate_amount) } });
    });
    return this.tickets.get(user, ticketId);
  }

  /** The customer answered by phone or in the shop: staff records it (who, when, a note). Works even if the link expired or got locked. */
  async decideForCustomer(user: AuthUser, ticketId: string, input: StaffQuoteDecisionInput) {
    await this.db.withTenant(user.shopId, async (c) => {
      const t = (await c.query('SELECT status FROM tickets WHERE id = $1 FOR UPDATE', [ticketId])).rows[0];
      if (!t) throw new NotFoundException('Ticket not found');
      const q = (await c.query("SELECT id, amount FROM ticket_quotes WHERE ticket_id = $1 AND status = 'pending' FOR UPDATE", [ticketId])).rows[0];
      if (!q || t.status !== 'awaiting_approval') throw new ConflictException('No quote is waiting for an answer');

      await c.query(
        `UPDATE ticket_quotes SET status = $2, decided_at = now(), decided_via = 'staff', decided_by = $3, decision_note = $4 WHERE id = $1`,
        [q.id, input.accept ? 'accepted' : 'declined', user.userId, input.note ?? null],
      );
      if (input.accept) await c.query("UPDATE tickets SET estimate_amount = $2, status = 'repairing', updated_at = now() WHERE id = $1", [ticketId, q.amount]);
      else await c.query('UPDATE tickets SET updated_at = now() WHERE id = $1', [ticketId]);
      await this.event(c, user, ticketId, input.accept ? 'quote_accepted' : 'quote_declined', 'awaiting_approval', input.accept ? 'repairing' : 'awaiting_approval', `by phone/in shop${input.note ? ` - ${input.note}` : ''}`);
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: input.accept ? 'quote.accepted' : 'quote.declined', entity: 'ticket', entityId: ticketId, meta: { quote: q.id, via: 'staff', amount: Number(q.amount) } });
    });
    return this.tickets.get(user, ticketId);
  }

  private event(c: import('pg').PoolClient, user: AuthUser, ticketId: string, type: string, from: string, to: string, note: string) {
    return c.query(
      `INSERT INTO ticket_events (id, shop_id, ticket_id, type, from_status, to_status, note, actor_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [uuidv7(), user.shopId, ticketId, type, from, to, note, user.userId],
    );
  }

  // ---- customer side (no login: the unguessable token identifies the repair) ----

  async publicQuote(token: string, pool: DatabaseService['pool']) {
    const { rows } = await pool.query('SELECT * FROM public_ticket_quote($1)', [token]);
    const r = rows[0];
    if (!r) return null;
    return {
      amount: Number(r.amount),
      previousAmount: r.previous_amount === null ? null : Number(r.previous_amount),
      reason: r.reason,
      status: r.status as string,
      expiresAt: r.expires_at,
      decidedAt: r.decided_at,
      locked: r.locked as boolean,
      currency: (r.currency as string).trim(),
      timezone: r.timezone as string,
    };
  }

  async publicDecide(token: string, code: string, accept: boolean, pool: DatabaseService['pool']) {
    const { rows } = await pool.query('SELECT public_decide_quote($1,$2,$3) AS result', [token, code, accept]);
    return { result: rows[0].result as 'accepted' | 'declined' | 'invalid_code' | 'locked' | 'expired' | 'none' };
  }
}
