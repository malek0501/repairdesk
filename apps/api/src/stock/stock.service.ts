import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  roleHasPermission,
  type AddColorInput,
  type AddTicketPartInput,
  type CreatePartInput,
  type ImportPartsInput,
  type PartListQuery,
  type StockMoveInput,
  type UpdatePartInput,
} from '@repairdesk/shared';
import { PoolClient } from 'pg';
import { v7 as uuidv7 } from 'uuid';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { assertModule } from '../common/shop-settings';
import { DatabaseService } from '../database/database.service';

const PART_COLUMNS = `p.id, p.name, p.compatible, p.quality, p.cost_price, p.sell_price, p.supplier, p.supplier_phone,
  p.min_stock, p.stock, p.archived, p.created_at, p.updated_at, p.online, p.description, p.photo_version,
  p.variant_of, p.variant_label, p.variant_color,
  EXISTS (SELECT 1 FROM parts v WHERE v.variant_of = p.id AND NOT v.archived) AS has_variants,
  (SELECT coalesce(sum(tp.quantity), 0)::int FROM ticket_parts tp WHERE tp.part_id = p.id AND tp.status = 'waiting') AS waiting`;

/**
 * Parts catalog and stock (optional module). Stock only changes through `part_moves` rows written in the same transaction,
 * so the history always explains the number on hand. Technicians can see parts and put them on repairs, but never see
 * purchase prices (margins are for the owner and managers).
 */
@Injectable()
export class StockService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  private seesCosts(user: AuthUser) {
    return roleHasPermission(user.role, 'stock:manage');
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private shape(user: AuthUser, r: any) {
    const costs = this.seesCosts(user);
    return {
      ...r,
      cost_price: costs ? Number(r.cost_price) : null,
      sell_price: r.sell_price === null ? null : Number(r.sell_price),
      supplier_phone: costs ? r.supplier_phone : null,
      // An article with colours has no stock of its own: its colours carry the alerts.
      low: !r.has_variants && r.stock <= r.min_stock,
    };
  }

  private async move(c: PoolClient, user: AuthUser, partId: string, delta: number, reason: string, ticketId: string | null = null, note = '') {
    await c.query(
      'INSERT INTO part_moves (id, shop_id, part_id, delta, reason, ticket_id, note, actor_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [uuidv7(), user.shopId, partId, delta, reason, ticketId, note, user.userId],
    );
  }

  async list(user: AuthUser, q: PartListQuery) {
    return this.db.withTenant(user.shopId, async (c) => {
      await assertModule(c, user.shopId, 'stock');
      const params: unknown[] = [];
      const where: string[] = [q.archived ? 'TRUE' : 'NOT p.archived'];
      if (q.q) {
        params.push(`%${q.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
        where.push(`(p.name ILIKE $${params.length} OR p.compatible ILIKE $${params.length} OR p.supplier ILIKE $${params.length} OR p.variant_label ILIKE $${params.length})`);
      }
      if (q.low) where.push('p.stock <= p.min_stock AND NOT EXISTS (SELECT 1 FROM parts v WHERE v.variant_of = p.id AND NOT v.archived)');
      const { rows } = await c.query(`SELECT ${PART_COLUMNS} FROM parts p WHERE ${where.join(' AND ')} ORDER BY (p.stock <= p.min_stock) DESC, p.name LIMIT 500`, params);
      return rows.map((r) => this.shape(user, r));
    });
  }

  private async insertPart(c: PoolClient, user: AuthUser, p: CreatePartInput, reason: 'initial' | 'import') {
    const id = uuidv7();
    await c.query(
      `INSERT INTO parts (id, shop_id, name, compatible, quality, cost_price, sell_price, supplier, supplier_phone, min_stock, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, user.shopId, p.name, p.compatible, p.quality, p.costPrice, p.sellPrice, p.supplier, p.supplierPhone, p.minStock, p.stock],
    );
    if (p.stock > 0) await this.move(c, user, id, p.stock, reason);
    return id;
  }

  async create(user: AuthUser, p: CreatePartInput) {
    const id = await this.db.withTenant(user.shopId, async (c) => {
      await assertModule(c, user.shopId, 'stock');
      const id = await this.insertPart(c, user, p, 'initial');
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'part.created', entity: 'part', entityId: id, meta: { name: p.name, stock: p.stock } });
      return id;
    });
    return this.get(user, id);
  }

  /** CSV import of the starting stock (parsed by the web app). All rows or none. */
  async import(user: AuthUser, input: ImportPartsInput) {
    return this.db.withTenant(user.shopId, async (c) => {
      await assertModule(c, user.shopId, 'stock');
      for (const p of input.parts) await this.insertPart(c, user, p, 'import');
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'part.imported', entity: 'part', meta: { count: input.parts.length } });
      return { imported: input.parts.length };
    });
  }

  /**
   * Adds a colour to an article. The colour copies the article's details and gets its own stock. An article that still
   * has stock of its own must first be counted down to 0 (the stock is then entered colour by colour).
   */
  async addColor(user: AuthUser, articleId: string, input: AddColorInput) {
    const id = await this.db.withTenant(user.shopId, async (c) => {
      await assertModule(c, user.shopId, 'stock');
      const a = (await c.query('SELECT p.*, EXISTS (SELECT 1 FROM parts v WHERE v.variant_of = p.id AND NOT v.archived) AS has_variants FROM parts p WHERE p.id = $1 AND NOT p.archived FOR UPDATE', [articleId])).rows[0];
      if (!a) throw new NotFoundException('Part not found');
      if (a.variant_of) throw new BadRequestException({ message: 'A colour cannot have colours', code: 'is_color' });
      if (!a.has_variants && a.stock > 0) throw new ConflictException({ message: 'Count the article down to 0 first', code: 'article_stock' });
      const waiting = (await c.query("SELECT 1 FROM ticket_parts WHERE part_id = $1 AND status = 'waiting' LIMIT 1", [articleId])).rowCount;
      if (waiting) throw new ConflictException({ message: 'Repairs are waiting for this article', code: 'article_waiting' });
      const id = uuidv7();
      try {
        await c.query('SAVEPOINT color');
        await c.query(
          `INSERT INTO parts (id, shop_id, name, compatible, quality, cost_price, sell_price, supplier, supplier_phone, min_stock, stock, variant_of, variant_label, variant_color)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [id, user.shopId, a.name, a.compatible, a.quality, a.cost_price, input.sellPrice, a.supplier, a.supplier_phone, a.min_stock, input.stock, articleId, input.label, input.color.toLowerCase()],
        );
      } catch (err) {
        if ((err as { code?: string }).code === '23505') {
          await c.query('ROLLBACK TO SAVEPOINT color');
          throw new ConflictException({ message: 'This colour already exists', code: 'duplicate' });
        }
        throw err;
      }
      if (input.stock > 0) await this.move(c, user, id, input.stock, 'initial');
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'part.color_added', entity: 'part', entityId: id, meta: { article: articleId, label: input.label, stock: input.stock } });
      return id;
    });
    return this.get(user, id);
  }

  async get(user: AuthUser, id: string) {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query(`SELECT ${PART_COLUMNS} FROM parts p WHERE p.id = $1`, [id]);
      if (!rows[0]) throw new NotFoundException('Part not found');
      return this.shape(user, rows[0]);
    });
  }

  async update(user: AuthUser, id: string, input: UpdatePartInput) {
    const map = {
      name: 'name', compatible: 'compatible', quality: 'quality', costPrice: 'cost_price', sellPrice: 'sell_price',
      supplier: 'supplier', supplierPhone: 'supplier_phone', minStock: 'min_stock', archived: 'archived',
    } as const;
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.variantLabel !== undefined) {
      params.push(input.variantLabel);
      sets.push(`variant_label = $${params.length}`);
    }
    if (input.variantColor !== undefined) {
      params.push(input.variantColor.toLowerCase());
      sets.push(`variant_color = $${params.length}`);
    }
    for (const [key, col] of Object.entries(map)) {
      const v = input[key as keyof UpdatePartInput];
      if (v === undefined) continue;
      params.push(v);
      sets.push(`${col} = $${params.length}`);
    }
    if (sets.length) {
      params.push(id);
      await this.db.withTenant(user.shopId, async (c) => {
        await assertModule(c, user.shopId, 'stock');
        const kind = (await c.query('SELECT variant_of FROM parts WHERE id = $1', [id])).rows[0];
        if (!kind) throw new NotFoundException('Part not found');
        if (!kind.variant_of && (input.variantLabel !== undefined || input.variantColor !== undefined)) throw new BadRequestException('Only a colour has a colour name');
        try {
          await c.query('SAVEPOINT part_update');
          await c.query(`UPDATE parts SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length}`, params);
        } catch (err) {
          if ((err as { code?: string }).code === '23505') {
            await c.query('ROLLBACK TO SAVEPOINT part_update');
            throw new ConflictException({ message: 'This colour already exists', code: 'duplicate' });
          }
          throw err;
        }
        if (!kind.variant_of) {
          // The shared details of an article are the same for all its colours (each colour keeps its own price and alert level).
          await c.query(
            `UPDATE parts v SET name = a.name, compatible = a.compatible, quality = a.quality, cost_price = a.cost_price,
                    supplier = a.supplier, supplier_phone = a.supplier_phone, archived = v.archived OR a.archived, updated_at = now()
             FROM parts a WHERE a.id = $1 AND v.variant_of = a.id`,
            [id],
          );
        }
        await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'part.updated', entity: 'part', entityId: id, meta: { fields: Object.keys(input) } });
      });
    }
    return this.get(user, id);
  }

  /** Stock received (+), counted again (±) or sent back (−). Never below zero. */
  async addMove(user: AuthUser, id: string, m: StockMoveInput) {
    await this.db.withTenant(user.shopId, async (c) => {
      await assertModule(c, user.shopId, 'stock');
      await this.refuseArticleWithColors(c, id);
      const res = await c.query('UPDATE parts SET stock = stock + $2, updated_at = now() WHERE id = $1 AND stock + $2 >= 0 RETURNING stock', [id, m.delta]);
      if (!res.rowCount) {
        const exists = await c.query('SELECT 1 FROM parts WHERE id = $1', [id]);
        if (!exists.rowCount) throw new NotFoundException('Part not found');
        throw new ConflictException('Not enough stock');
      }
      await this.move(c, user, id, m.delta, m.reason, null, m.note);
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'part.stock_moved', entity: 'part', entityId: id, meta: { delta: m.delta, reason: m.reason } });
    });
    return this.get(user, id);
  }

  /** The stock of an article with colours lives in its colours: no stock move on the article itself. */
  private async refuseArticleWithColors(c: PoolClient, id: string) {
    const r = await c.query('SELECT 1 FROM parts v WHERE v.variant_of = $1 AND NOT v.archived LIMIT 1', [id]);
    if (r.rowCount) throw new BadRequestException({ message: 'Choose a colour of this article', code: 'has_colors' });
  }

  async moves(user: AuthUser, id: string) {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query(
        `SELECT m.id, m.delta, m.reason, m.note, m.created_at, m.ticket_id, t.number AS ticket_number, m.order_id, o.number AS order_number, u.name AS actor_name
         FROM part_moves m LEFT JOIN tickets t ON t.id = m.ticket_id LEFT JOIN orders o ON o.id = m.order_id LEFT JOIN users u ON u.id = m.actor_id
         WHERE m.part_id = $1 ORDER BY m.created_at DESC LIMIT 100`,
        [id],
      );
      return rows;
    });
  }

  /**
   * What to buy: parts at or below their alert level, or waited for by repairs, grouped by supplier.
   * Suggested quantity refills to twice the alert level (at least 1) plus what repairs are waiting for.
   */
  async shoppingList(user: AuthUser) {
    return this.db.withTenant(user.shopId, async (c) => {
      await assertModule(c, user.shopId, 'stock');
      const { rows } = await c.query(
        `SELECT * FROM (SELECT ${PART_COLUMNS} FROM parts p WHERE NOT p.archived) x
         WHERE (x.stock <= x.min_stock AND NOT x.has_variants) OR x.waiting > 0 ORDER BY x.supplier, x.name, x.variant_label`,
      );
      const groups = new Map<string, { supplier: string; supplierPhone: string | null; items: Array<Record<string, unknown>> }>();
      for (const r of rows) {
        const key = r.supplier || '';
        if (!groups.has(key)) groups.set(key, { supplier: r.supplier, supplierPhone: r.supplier_phone, items: [] });
        const target = Math.max(1, r.min_stock * 2);
        const toOrder = Math.max(0, target - r.stock) + r.waiting;
        groups.get(key)!.items.push({ id: r.id, name: r.variant_label ? `${r.name} — ${r.variant_label}` : r.name, quality: r.quality, stock: r.stock, minStock: r.min_stock, waiting: r.waiting, toOrder: Math.max(1, toOrder) });
      }
      return [...groups.values()];
    });
  }

  // ---------- Parts on a repair ----------

  async ticketParts(user: AuthUser, ticketId: string) {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query(
        `SELECT tp.id, tp.part_id, tp.quantity, tp.status, tp.unit_cost, tp.created_at, tp.used_at, CASE WHEN p.variant_label IS NULL THEN p.name ELSE p.name || ' — ' || p.variant_label END AS name, p.quality, p.stock
         FROM ticket_parts tp JOIN parts p ON p.id = tp.part_id WHERE tp.ticket_id = $1 ORDER BY tp.created_at`,
        [ticketId],
      );
      const costs = this.seesCosts(user);
      return rows.map((r) => ({ ...r, unit_cost: costs ? Number(r.unit_cost) : null }));
    });
  }

  private async ticketOpen(c: PoolClient, ticketId: string) {
    const { rows } = await c.query('SELECT status FROM tickets WHERE id = $1', [ticketId]);
    if (!rows[0]) throw new NotFoundException('Ticket not found');
    if (['picked_up', 'cancelled'].includes(rows[0].status)) throw new BadRequestException('This repair is closed');
  }

  private ticketEvent(c: PoolClient, user: AuthUser, ticketId: string, type: string, note: string) {
    return c.query('INSERT INTO ticket_events (id, shop_id, ticket_id, type, note, actor_id) VALUES ($1,$2,$3,$4,$5,$6)', [uuidv7(), user.shopId, ticketId, type, note, user.userId]);
  }

  /** Takes the part from stock now if there is enough; otherwise the repair is recorded as waiting for it. */
  async addToTicket(user: AuthUser, ticketId: string, input: AddTicketPartInput) {
    await this.db.withTenant(user.shopId, async (c) => {
      await assertModule(c, user.shopId, 'stock');
      await this.ticketOpen(c, ticketId);
      const part = (await c.query("SELECT CASE WHEN variant_label IS NULL THEN name ELSE name || ' — ' || variant_label END AS name, cost_price FROM parts WHERE id = $1 AND NOT archived", [input.partId])).rows[0];
      if (!part) throw new NotFoundException('Part not found');
      await this.refuseArticleWithColors(c, input.partId);
      const taken = await c.query('UPDATE parts SET stock = stock - $2, updated_at = now() WHERE id = $1 AND stock >= $2 RETURNING stock', [input.partId, input.quantity]);
      const status = taken.rowCount ? 'used' : 'waiting';
      const id = uuidv7();
      await c.query(
        `INSERT INTO ticket_parts (id, shop_id, ticket_id, part_id, quantity, status, unit_cost, created_by, used_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $6 = 'used' THEN now() END)`,
        [id, user.shopId, ticketId, input.partId, input.quantity, status, part.cost_price, user.userId],
      );
      if (status === 'used') await this.move(c, user, input.partId, -input.quantity, 'used', ticketId);
      await this.ticketEvent(c, user, ticketId, status === 'used' ? 'part_used' : 'part_waiting', `${input.quantity} × ${part.name}`);
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'ticket.part_added', entity: 'ticket', entityId: ticketId, meta: { partId: input.partId, quantity: input.quantity, status } });
    });
    return this.ticketParts(user, ticketId);
  }

  /** The awaited part arrived: take it from stock now (cost frozen at today's purchase price). */
  async useWaiting(user: AuthUser, ticketId: string, ticketPartId: string) {
    await this.db.withTenant(user.shopId, async (c) => {
      await assertModule(c, user.shopId, 'stock');
      const tp = (await c.query("SELECT tp.part_id, tp.quantity, p.name, p.cost_price FROM ticket_parts tp JOIN parts p ON p.id = tp.part_id WHERE tp.id = $1 AND tp.ticket_id = $2 AND tp.status = 'waiting' FOR UPDATE OF tp", [ticketPartId, ticketId])).rows[0];
      if (!tp) throw new NotFoundException('Waiting part not found');
      const taken = await c.query('UPDATE parts SET stock = stock - $2, updated_at = now() WHERE id = $1 AND stock >= $2', [tp.part_id, tp.quantity]);
      if (!taken.rowCount) throw new ConflictException('Not enough stock');
      await c.query("UPDATE ticket_parts SET status = 'used', used_at = now(), unit_cost = $2 WHERE id = $1", [ticketPartId, tp.cost_price]);
      await this.move(c, user, tp.part_id, -tp.quantity, 'used', ticketId);
      await this.ticketEvent(c, user, ticketId, 'part_used', `${tp.quantity} × ${tp.name}`);
    });
    return this.ticketParts(user, ticketId);
  }

  /** Removes a part from the repair; one taken from stock goes back to stock. */
  async removeFromTicket(user: AuthUser, ticketId: string, ticketPartId: string) {
    await this.db.withTenant(user.shopId, async (c) => {
      await this.ticketOpen(c, ticketId);
      const tp = (await c.query('SELECT tp.part_id, tp.quantity, tp.status, p.name FROM ticket_parts tp JOIN parts p ON p.id = tp.part_id WHERE tp.id = $1 AND tp.ticket_id = $2 FOR UPDATE OF tp', [ticketPartId, ticketId])).rows[0];
      if (!tp) throw new NotFoundException('Part not on this repair');
      await c.query('DELETE FROM ticket_parts WHERE id = $1', [ticketPartId]);
      if (tp.status === 'used') {
        await c.query('UPDATE parts SET stock = stock + $2, updated_at = now() WHERE id = $1', [tp.part_id, tp.quantity]);
        await this.move(c, user, tp.part_id, tp.quantity, 'unused', ticketId);
      }
      await this.ticketEvent(c, user, ticketId, 'part_removed', `${tp.quantity} × ${tp.name}`);
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'ticket.part_removed', entity: 'ticket', entityId: ticketId, meta: { partId: tp.part_id, quantity: tp.quantity } });
    });
    return this.ticketParts(user, ticketId);
  }
}
