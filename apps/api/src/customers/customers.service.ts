import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateCustomerInput, ListQuery, UpdateCustomerInput } from '@repairdesk/shared';
import { v7 as uuidv7 } from 'uuid';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { DatabaseService } from '../database/database.service';

const COLUMNS = 'id, name, phone, email, notes, notify_opt_out, created_at, updated_at';

/**
 * Note there is no `WHERE shop_id = ...` here on purpose: tenant isolation is enforced by
 * Postgres RLS via withTenant(). A forgotten filter cannot leak data across shops.
 */
@Injectable()
export class CustomersService {
  constructor(private readonly db: DatabaseService, private readonly audit: AuditService) {}

  async list(user: AuthUser, q: ListQuery) {
    return this.db.withTenant(user.shopId, async (c) => {
      const params: unknown[] = [];
      const where = ['deleted_at IS NULL'];
      if (q.cursor) {
        params.push(q.cursor);
        where.push(`id < $${params.length}`);
      }
      if (q.q) {
        params.push(`%${q.q.replace(/[%_\\]/g, '\\$&')}%`);
        where.push(`(name ILIKE $${params.length} OR phone LIKE $${params.length})`);
      }
      params.push(q.limit + 1);
      // uuidv7 ids are time-ordered, so keyset pagination on id is stable and index-friendly.
      const { rows } = await c.query(
        `SELECT ${COLUMNS} FROM customers WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT $${params.length}`,
        params,
      );
      const hasMore = rows.length > q.limit;
      const items = hasMore ? rows.slice(0, q.limit) : rows;
      return { items, nextCursor: hasMore ? items[items.length - 1].id : null };
    });
  }

  async get(user: AuthUser, id: string) {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query(`SELECT ${COLUMNS} FROM customers WHERE id = $1 AND deleted_at IS NULL`, [id]);
      if (!rows[0]) throw new NotFoundException('Customer not found');
      return rows[0];
    });
  }

  async create(user: AuthUser, input: CreateCustomerInput) {
    const id = uuidv7();
    try {
      return await this.db.withTenant(user.shopId, async (c) => {
        const { rows } = await c.query(
          `INSERT INTO customers (id, shop_id, name, phone, email, notes, notify_opt_out) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${COLUMNS}`,
          [id, user.shopId, input.name, input.phone, input.email ?? null, input.notes ?? null, input.notifyOptOut ?? false],
        );
        await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'customer.created', entity: 'customer', entityId: id });
        return rows[0];
      });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new ConflictException('A customer with this phone already exists');
      throw err;
    }
  }

  async update(user: AuthUser, id: string, input: UpdateCustomerInput) {
    const sets: string[] = [];
    const params: unknown[] = [];
    const cols = { name: 'name', phone: 'phone', email: 'email', notes: 'notes', notifyOptOut: 'notify_opt_out' } as const;
    for (const key of Object.keys(cols) as (keyof typeof cols)[]) {
      if (input[key] !== undefined) {
        params.push(input[key]);
        sets.push(`${cols[key]} = $${params.length}`);
      }
    }
    if (!sets.length) return this.get(user, id);
    params.push(id);

    try {
      return await this.db.withTenant(user.shopId, async (c) => {
        const { rows } = await c.query(
          `UPDATE customers SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length} AND deleted_at IS NULL RETURNING ${COLUMNS}`,
          params,
        );
        if (!rows[0]) throw new NotFoundException('Customer not found');
        await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'customer.updated', entity: 'customer', entityId: id, meta: { fields: Object.keys(input) } });
        return rows[0];
      });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new ConflictException('A customer with this phone already exists');
      throw err;
    }
  }

  async remove(user: AuthUser, id: string) {
    await this.db.withTenant(user.shopId, async (c) => {
      const { rowCount } = await c.query('UPDATE customers SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL', [id]);
      if (!rowCount) throw new NotFoundException('Customer not found');
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'customer.deleted', entity: 'customer', entityId: id });
    });
  }
}
