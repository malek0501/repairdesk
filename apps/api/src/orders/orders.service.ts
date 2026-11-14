import { BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  canMoveOrder,
  DEFAULT_ORDER_SETTINGS,
  orderSettingsSchema,
  type OrderListQuery,
  type OrderSettings,
  type OrderStatus,
  type OrderStatusChange,
  type PlaceOrderInput,
  type ProductOnlineInput,
} from '@repairdesk/shared';
import { randomBytes } from 'crypto';
import { PoolClient } from 'pg';
import sharp from 'sharp';
import { v7 as uuidv7 } from 'uuid';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { assertModule } from '../common/shop-settings';
import { DatabaseService } from '../database/database.service';
import { MailService } from '../mail/mail.service';
import { StorageService } from '../storage/storage.service';

/** Country calling codes of the countries a shop can be in (see the web app's country list). */
const DIAL: Record<string, string> = { TN: '216', DZ: '213', MA: '212', LY: '218', EG: '20', FR: '33' };

/** "98 123 456" typed by a Tunisian customer → "+21698123456". Null when it cannot be a phone number. */
export function normalizePhone(raw: string, country: string): string | null {
  let s = raw.replace(/[\s.-]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (!s.startsWith('+')) s = '+' + (DIAL[country] ?? '216') + s.replace(/^0+/, '');
  return /^\+[1-9][0-9]{7,14}$/.test(s) ? s : null;
}

const PENDING_PER_PHONE = 3;
/** Product photos live next to repair photos: <shop>/<products namespace>/<part id>.jpg (one per product, overwritten). */
const productKey = (shopId: string, partId: string) => `${shopId}/00000000-0000-4000-8000-0000000000aa/${partId}.jpg`;

export function orderSettingsOf(settings: { orders?: unknown } | null | undefined): OrderSettings {
  const parsed = orderSettingsSchema.safeParse({ ...DEFAULT_ORDER_SETTINGS, ...((settings?.orders as object) ?? {}) });
  return parsed.success ? parsed.data : DEFAULT_ORDER_SETTINGS;
}

/** Delivery fee for a subtotal: the flat fee, or free from the shop's threshold. */
export function deliveryFeeFor(subtotal: number, s: OrderSettings) {
  return s.freeDeliveryFrom !== null && subtotal >= s.freeDeliveryFrom ? 0 : s.deliveryFee;
}

/**
 * Orders placed from a shop's public page (module "orders"). Cash on delivery: no payment here. Prices come from the
 * catalog, never from the browser. Stock is taken when the shop accepts the order and given back if it is cancelled or
 * returned. Staff screens run inside the shop's tenant transaction like everything else.
 */
@Injectable()
export class OrdersService {
  private readonly log = new Logger(OrdersService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly storage: StorageService,
  ) {}

  // ---------------------------------------------------------------- public (buyers)

  async place(slug: string, input: PlaceOrderInput) {
    if (input.website) throw new BadRequestException('Invalid order'); // trap field filled: a bot
    const shop = (await this.db.pool.query('SELECT * FROM public_order_shop($1)', [slug])).rows[0];
    if (!shop) throw new NotFoundException();
    const phone = normalizePhone(input.phone, shop.country);
    if (!phone) throw new BadRequestException({ message: 'Invalid phone number', code: 'phone' });

    const placed = await this.db.withTenant(shop.shop_id, async (c) => {
      const pending = (await c.query("SELECT count(*)::int AS n FROM orders WHERE customer_phone = $1 AND status = 'new'", [phone])).rows[0].n;
      if (pending >= PENDING_PER_PHONE) throw new HttpException({ message: 'Too many orders waiting for this phone number', code: 'too_many' }, 429);

      const ids = input.items.map((i) => i.productId);
      // What can be ordered: an online article without colours, or one colour of an online article (its price, or the article's).
      const { rows: products } = await c.query(
        `SELECT p.id, p.name, p.variant_label, coalesce(p.sell_price, g.sell_price) AS sell_price, p.stock
         FROM parts p LEFT JOIN parts g ON g.id = p.variant_of
         WHERE p.id = ANY($1) AND NOT p.archived
           AND CASE WHEN p.variant_of IS NULL
                    THEN p.online AND p.sell_price IS NOT NULL AND NOT EXISTS (SELECT 1 FROM parts v WHERE v.variant_of = p.id AND NOT v.archived)
                    ELSE g.online AND NOT g.archived AND g.sell_price IS NOT NULL END`,
        [ids],
      );
      const byId = new Map(products.map((p) => [p.id as string, p]));
      const missing = ids.filter((id) => !byId.has(id));
      if (missing.length) throw new ConflictException({ message: 'Some products are no longer available', code: 'unavailable', products: missing });
      const short = input.items.filter((i) => byId.get(i.productId)!.stock < i.quantity).map((i) => i.productId);
      if (short.length) throw new ConflictException({ message: 'Not enough in stock', code: 'out_of_stock', products: short });

      const subtotal = input.items.reduce((n, i) => n + Number(byId.get(i.productId)!.sell_price) * i.quantity, 0);
      const fee = deliveryFeeFor(subtotal, orderSettingsOf(shop.settings));
      const number = (await c.query('UPDATE shops SET order_counter = order_counter + 1 WHERE id = $1 RETURNING order_counter', [shop.shop_id])).rows[0].order_counter as number;
      const id = uuidv7();
      const token = randomBytes(32).toString('base64url');
      await c.query(
        `INSERT INTO orders (id, shop_id, number, customer_name, customer_phone, region, city, address, note, subtotal, delivery_fee, total, public_token)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [id, shop.shop_id, number, input.name, phone, input.region, input.city, input.address, input.note, subtotal, fee, subtotal + fee, token],
      );
      for (const i of input.items) {
        const p = byId.get(i.productId)!;
        await c.query('INSERT INTO order_items (id, shop_id, order_id, part_id, name, variant_label, unit_price, quantity) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [uuidv7(), shop.shop_id, id, p.id, p.name, p.variant_label, p.sell_price, i.quantity]);
      }
      await this.event(c, shop.shop_id, id, null, { type: 'created', to: 'new' });
      await this.audit.record(c, { shopId: shop.shop_id, action: 'order.placed', entity: 'order', entityId: id, meta: { number, total: subtotal + fee } });
      const owners = (await c.query("SELECT name, email FROM users WHERE role = 'owner' AND status = 'active'")).rows;
      const shopRow = (await c.query('SELECT locale, currency FROM shops WHERE id = $1', [shop.shop_id])).rows[0];
      return { id, number, token, total: subtotal + fee, items: input.items.length, owners, locale: shopRow.locale, currency: String(shopRow.currency).trim() };
    });

    // The owner hears about it by email right away (never blocks the buyer, never fails the order).
    const decimals = placed.currency === 'TND' || placed.currency === 'LYD' ? 3 : 2; // minor units: millimes for TND/LYD
    const details = `${(placed.total / 10 ** decimals).toFixed(decimals)} ${placed.currency} · ${input.name} (${input.region})`;
    for (const o of placed.owners) this.mail.sendInBackground(o.email, 'new_order', placed.locale, { name: o.name, code: String(placed.number), details });
    return { number: placed.number, token: placed.token, total: placed.total };
  }

  async publicStatus(token: string) {
    const { rows } = await this.db.pool.query('SELECT public_order_status($1) AS o', [token]);
    if (!rows[0]?.o) throw new NotFoundException();
    return rows[0].o;
  }

  async publicProductPhoto(slug: string, partId: string) {
    const { rows } = await this.db.pool.query('SELECT public_product_photo($1, $2) AS id', [slug, partId]);
    if (!rows[0]?.id) throw new NotFoundException();
    try {
      return await this.storage.get(productKey(rows[0].id, partId));
    } catch {
      throw new NotFoundException();
    }
  }

  // ---------------------------------------------------------------- staff

  async list(user: AuthUser, q: OrderListQuery) {
    return this.db.withTenant(user.shopId, async (c) => {
      await assertModule(c, user.shopId, 'orders');
      const params: unknown[] = [];
      const where: string[] = ['TRUE'];
      if (q.status === 'open') where.push("o.status IN ('new', 'accepted', 'shipped')");
      else if (q.status) {
        params.push(q.status);
        where.push(`o.status = $${params.length}`);
      }
      if (q.q) {
        const text = q.q.replace(/^#/, '');
        params.push(`%${text.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
        const like = `$${params.length}`;
        where.push(/^\d{1,7}$/.test(text) ? `(o.number = ${Number(text)} OR o.customer_phone ILIKE ${like})` : `(o.customer_name ILIKE ${like} OR o.customer_phone ILIKE ${like} OR o.region ILIKE ${like})`);
      }
      if (q.cursor) {
        params.push(q.cursor);
        where.push(`o.id < $${params.length}`);
      }
      params.push(q.limit + 1);
      const { rows } = await c.query(
        `SELECT o.id, o.number, o.status, o.customer_name, o.customer_phone, o.region, o.city, o.total, o.created_at, o.updated_at, o.carrier, o.tracking,
                (SELECT coalesce(sum(i.quantity), 0)::int FROM order_items i WHERE i.order_id = o.id) AS items
         FROM orders o WHERE ${where.join(' AND ')} ORDER BY o.id DESC LIMIT $${params.length}`,
        params,
      );
      const more = rows.length > q.limit;
      const items = (more ? rows.slice(0, q.limit) : rows).map((r) => ({ ...r, total: Number(r.total) }));
      return { items, nextCursor: more ? items[items.length - 1].id : null };
    });
  }

  /** Counts for the menu badge and the orders screen tabs. */
  async summary(user: AuthUser) {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query("SELECT status, count(*)::int AS n FROM orders WHERE status IN ('new', 'accepted', 'shipped') GROUP BY status");
      const n = (s: string) => rows.find((r) => r.status === s)?.n ?? 0;
      return { new: n('new'), accepted: n('accepted'), shipped: n('shipped') };
    });
  }

  async get(user: AuthUser, id: string) {
    return this.db.withTenant(user.shopId, async (c) => {
      const o = (await c.query('SELECT * FROM orders WHERE id = $1', [id])).rows[0];
      if (!o) throw new NotFoundException('Order not found');
      const items = (await c.query('SELECT i.id, i.part_id, i.name, i.variant_label, i.unit_price, i.quantity, p.stock FROM order_items i JOIN parts p ON p.id = i.part_id WHERE i.order_id = $1 ORDER BY i.name, i.variant_label', [id])).rows;
      const events = (await c.query('SELECT e.id, e.type, e.from_status, e.to_status, e.note, e.created_at, u.name AS actor_name FROM order_events e LEFT JOIN users u ON u.id = e.actor_id WHERE e.order_id = $1 ORDER BY e.created_at', [id])).rows;
      // What this phone number did before in this shop: helps spot customers who refuse parcels.
      const history = (await c.query(
        `SELECT count(*) FILTER (WHERE status = 'delivered')::int AS delivered, count(*) FILTER (WHERE status = 'returned')::int AS returned,
                count(*) FILTER (WHERE status = 'rejected')::int AS rejected, count(*)::int AS total
         FROM orders WHERE customer_phone = $1 AND id <> $2`,
        [o.customer_phone, id],
      )).rows[0];
      return {
        ...o,
        subtotal: Number(o.subtotal),
        delivery_fee: Number(o.delivery_fee),
        total: Number(o.total),
        items: items.map((i) => ({ ...i, unit_price: Number(i.unit_price) })),
        events,
        history,
      };
    });
  }

  /**
   * Moves an order forward. Accepting takes the products from stock (all or nothing: refused if one is missing).
   * Cancelling an accepted order or receiving it back gives the stock back. Shipping records the delivery company and the
   * tracking number.
   */
  async changeStatus(user: AuthUser, id: string, input: OrderStatusChange) {
    await this.db.withTenant(user.shopId, async (c) => {
      await assertModule(c, user.shopId, 'orders');
      const o = (await c.query('SELECT status, number FROM orders WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!o) throw new NotFoundException('Order not found');
      const from = o.status as OrderStatus;
      if (!canMoveOrder(from, input.status)) throw new ConflictException(`Cannot move an order from "${from}" to "${input.status}"`);

      const items = (await c.query("SELECT part_id, CASE WHEN variant_label IS NULL THEN name ELSE name || ' — ' || variant_label END AS name, quantity FROM order_items WHERE order_id = $1", [id])).rows;
      if (input.status === 'accepted') {
        const short: string[] = [];
        for (const i of items) {
          const r = await c.query('UPDATE parts SET stock = stock - $2, updated_at = now() WHERE id = $1 AND stock >= $2', [i.part_id, i.quantity]);
          if (!r.rowCount) short.push(i.name);
        }
        if (short.length) throw new ConflictException({ message: 'Not enough in stock', code: 'out_of_stock', products: short }); // rolls everything back
        for (const i of items) await this.move(c, user, i.part_id, -i.quantity, 'sold', id);
      }
      if ((input.status === 'cancelled' && from === 'accepted') || input.status === 'returned') {
        for (const i of items) {
          await c.query('UPDATE parts SET stock = stock + $2, updated_at = now() WHERE id = $1', [i.part_id, i.quantity]);
          await this.move(c, user, i.part_id, i.quantity, 'unsold', id);
        }
      }
      const sets = ['status = $2', 'updated_at = now()'];
      const params: unknown[] = [id, input.status];
      if (input.status === 'shipped') {
        params.push(input.carrier ?? '', input.tracking ?? '');
        sets.push(`carrier = $${params.length - 1}`, `tracking = $${params.length}`);
      }
      await c.query(`UPDATE orders SET ${sets.join(', ')} WHERE id = $1`, params);
      const note = input.status === 'shipped' ? [input.carrier, input.tracking].filter(Boolean).join(' · ') : input.note;
      await this.event(c, user.shopId, id, user.userId, { type: 'status_changed', from, to: input.status, note });
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'order.status_changed', entity: 'order', entityId: id, meta: { from, to: input.status } });
    });
    return this.get(user, id);
  }

  async getSettings(user: AuthUser): Promise<OrderSettings> {
    return this.db.withTenant(user.shopId, async (c) => orderSettingsOf((await c.query('SELECT settings FROM shops WHERE id = $1', [user.shopId])).rows[0]?.settings));
  }

  async setSettings(user: AuthUser, s: OrderSettings) {
    await this.db.withTenant(user.shopId, async (c) => {
      await c.query("UPDATE shops SET settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{orders}', $2::jsonb, true) WHERE id = $1", [user.shopId, JSON.stringify(s)]);
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'settings.orders_changed', entity: 'shop', entityId: user.shopId, meta: { ...s } });
    });
    return s;
  }

  // ---------------------------------------------------------------- catalog (stock:manage)

  /** Shows or hides a part in the online catalog. A part needs a selling price to be sold online. */
  async setOnline(user: AuthUser, partId: string, input: ProductOnlineInput) {
    await this.db.withTenant(user.shopId, async (c) => {
      await assertModule(c, user.shopId, 'stock');
      const p = (await c.query('SELECT sell_price, variant_of FROM parts WHERE id = $1', [partId])).rows[0];
      if (!p) throw new NotFoundException('Part not found');
      if (p.variant_of) throw new BadRequestException({ message: 'Put the article online, not one colour', code: 'is_color' });
      if (input.online && p.sell_price === null) throw new BadRequestException({ message: 'Set a selling price first', code: 'no_price' });
      await c.query('UPDATE parts SET online = $2, description = coalesce($3, description), updated_at = now() WHERE id = $1', [partId, input.online, input.description ?? null]);
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'part.online_changed', entity: 'part', entityId: partId, meta: { online: input.online } });
    });
    return { ok: true };
  }

  /** The ONE photo of a product (re-encoded, 1200 px max, fixed key: a new photo replaces the old one). */
  async uploadProductPhoto(user: AuthUser, partId: string, raw: Buffer) {
    let clean: Buffer;
    try {
      clean = await sharp(raw, { limitInputPixels: 50_000_000 }).rotate().resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    } catch {
      throw new BadRequestException('File is not a valid image');
    }
    await this.db.withTenant(user.shopId, async (c) => {
      const r = await c.query('UPDATE parts SET photo_version = $2, updated_at = now() WHERE id = $1', [partId, Date.now()]);
      if (!r.rowCount) throw new NotFoundException('Part not found');
      await this.storage.put(productKey(user.shopId, partId), clean); // inside the transaction: a failed write leaves no version
    });
    return { ok: true };
  }

  async deleteProductPhoto(user: AuthUser, partId: string) {
    await this.storage.remove(productKey(user.shopId, partId));
    await this.db.withTenant(user.shopId, (c) => c.query('UPDATE parts SET photo_version = NULL, updated_at = now() WHERE id = $1', [partId]));
    return { ok: true };
  }

  // ---------------------------------------------------------------- helpers

  private event(c: PoolClient, shopId: string, orderId: string, actorId: string | null, e: { type: string; from?: string; to?: string; note?: string }) {
    return c.query(
      'INSERT INTO order_events (id, shop_id, order_id, type, from_status, to_status, note, actor_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [uuidv7(), shopId, orderId, e.type, e.from ?? null, e.to ?? null, e.note ?? null, actorId],
    );
  }

  private move(c: PoolClient, user: AuthUser, partId: string, delta: number, reason: 'sold' | 'unsold', orderId: string) {
    return c.query(
      'INSERT INTO part_moves (id, shop_id, part_id, delta, reason, order_id, actor_id) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [uuidv7(), user.shopId, partId, delta, reason, orderId, user.userId],
    );
  }
}
