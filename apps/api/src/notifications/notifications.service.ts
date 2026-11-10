import { Injectable, NotFoundException } from '@nestjs/common';
import {
  NOTIFICATION_EVENTS,
  type NotificationEvent,
  type NotificationListQuery,
  type NotificationSettings,
} from '@repairdesk/shared';
import { PoolClient } from 'pg';
import { v7 as uuidv7 } from 'uuid';
import { AuthUser } from '../auth/auth.types';
import { BillingService } from '../billing/billing.service';
import { AppConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';
import { formatMoney } from '../tickets/receipt.service';
import { DEFAULT_TEMPLATES, Locale, renderTemplate } from './templates';

const DEFAULT_SETTINGS: NotificationSettings = { enabled: true, channels: ['whatsapp', 'sms'], dailyLimit: 200 };
const PHONE_RE = /^\+[1-9][0-9]{6,14}$/;

@Injectable()
export class NotificationsService {
  constructor(private readonly db: DatabaseService, private readonly config: AppConfig, private readonly billing: BillingService) {}

  /**
   * Queue a customer message. MUST be called with the caller's tenant transaction so the outbox row
   * commits (or rolls back) together with the ticket change that triggered it.
   * Returns the notification id, or null when the shop has notifications disabled.
   */
  async enqueue(c: PoolClient, shopId: string, ticketId: string, event: NotificationEvent, opts: { estimate?: number } = {}): Promise<string | null> {
    const { rows } = await c.query(
      `SELECT s.name AS shop_name, s.currency, s.locale, s.settings,
              t.number, t.estimate_amount, t.public_token, t.customer_id,
              cu.name AS customer_name, cu.phone, cu.notify_opt_out,
              d.brand, d.model
       FROM tickets t
       JOIN shops s ON s.id = t.shop_id
       JOIN customers cu ON cu.id = t.customer_id
       JOIN devices d ON d.id = t.device_id
       WHERE t.id = $1`,
      [ticketId],
    );
    const r = rows[0];
    if (!r) return null;

    const settings = { ...DEFAULT_SETTINGS, ...(r.settings?.notifications ?? {}) } as NotificationSettings;
    if (!settings.enabled) return null;
    const sub = await this.billing.current(c);

    const locale = r.locale as Locale;
    const custom = await c.query('SELECT body FROM notification_templates WHERE event = $1 AND locale = $2', [event, locale]);
    const template = custom.rows[0]?.body ?? DEFAULT_TEMPLATES[event][locale];
    const body = renderTemplate(template, {
      customer_name: r.customer_name,
      ticket_number: String(r.number),
      device: `${r.brand} ${r.model}`,
      shop_name: r.shop_name,
      estimate: (opts.estimate ?? r.estimate_amount) === null || (opts.estimate ?? r.estimate_amount) === undefined ? '' : formatMoney(Number(opts.estimate ?? r.estimate_amount), r.currency.trim(), locale),
      tracking_url: `${this.config.env.PUBLIC_WEB_URL}/t/${r.public_token}`,
    });

    let skipReason: string | null = null;
    if (sub.readOnly) skipReason = 'Subscription inactive: customer messages are paused';
    else if (r.notify_opt_out) skipReason = 'Customer opted out of notifications';
    else if (!PHONE_RE.test(r.phone)) skipReason = 'Phone number is not in international format (+...)';
    else {
      const used = await c.query("SELECT count(*)::int AS n FROM notifications WHERE created_at > now() - interval '1 day' AND status <> 'skipped'");
      if (used.rows[0].n >= settings.dailyLimit) skipReason = 'Daily notification limit reached';
    }

    const id = uuidv7();
    await c.query(
      `INSERT INTO notifications (id, shop_id, ticket_id, customer_id, event, to_phone, body, channels, status, last_error)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, shopId, ticketId, r.customer_id, event, r.phone, body, settings.channels, skipReason ? 'skipped' : 'pending', skipReason],
    );
    return id;
  }

  async list(user: AuthUser, q: NotificationListQuery) {
    return this.db.withTenant(user.shopId, async (c) => {
      const params: unknown[] = [];
      const where: string[] = ['TRUE'];
      const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
      if (q.ticketId) add('ticket_id = ?', q.ticketId);
      if (q.status) add('status = ?', q.status);
      if (q.cursor) add('id < ?', q.cursor);
      params.push(q.limit + 1);
      const { rows } = await c.query(
        `SELECT id, ticket_id, event, to_phone, body, channels, channel_used, status, attempts, last_error, created_at, sent_at
         FROM notifications WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT $${params.length}`,
        params,
      );
      const hasMore = rows.length > q.limit;
      const items = hasMore ? rows.slice(0, q.limit) : rows;
      return { items, nextCursor: hasMore ? items[items.length - 1].id : null };
    });
  }

  async getSettings(user: AuthUser): Promise<NotificationSettings> {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query('SELECT settings FROM shops WHERE id = $1', [user.shopId]);
      return { ...DEFAULT_SETTINGS, ...(rows[0]?.settings?.notifications ?? {}) };
    });
  }

  async updateSettings(user: AuthUser, s: NotificationSettings) {
    await this.db.withTenant(user.shopId, (c) =>
      c.query(
        `UPDATE shops SET settings = jsonb_set(settings, '{notifications}', $2::jsonb, true) WHERE id = $1`,
        [user.shopId, JSON.stringify(s)],
      ),
    );
    return s;
  }

  /** Effective template per event for the shop's language: the shop's override, or the built-in default. */
  async listTemplates(user: AuthUser) {
    return this.db.withTenant(user.shopId, async (c) => {
      const shop = await c.query('SELECT locale FROM shops WHERE id = $1', [user.shopId]);
      const locale = shop.rows[0].locale as Locale;
      const custom = await c.query('SELECT event, body FROM notification_templates WHERE locale = $1', [locale]);
      const byEvent = new Map(custom.rows.map((r) => [r.event, r.body]));
      return NOTIFICATION_EVENTS.map((event) => ({
        event,
        locale,
        body: byEvent.get(event) ?? DEFAULT_TEMPLATES[event][locale],
        custom: byEvent.has(event),
      }));
    });
  }

  async setTemplate(user: AuthUser, event: NotificationEvent, body: string) {
    await this.db.withTenant(user.shopId, async (c) => {
      const shop = await c.query('SELECT locale FROM shops WHERE id = $1', [user.shopId]);
      await c.query(
        `INSERT INTO notification_templates (shop_id, event, locale, body) VALUES ($1,$2,$3,$4)
         ON CONFLICT (shop_id, event, locale) DO UPDATE SET body = EXCLUDED.body, updated_at = now()`,
        [user.shopId, event, shop.rows[0].locale, body],
      );
    });
    return (await this.listTemplates(user)).find((t) => t.event === event);
  }

  async resetTemplate(user: AuthUser, event: NotificationEvent) {
    const n = await this.db.withTenant(user.shopId, async (c) => {
      const shop = await c.query('SELECT locale FROM shops WHERE id = $1', [user.shopId]);
      return (await c.query('DELETE FROM notification_templates WHERE event = $1 AND locale = $2', [event, shop.rows[0].locale])).rowCount;
    });
    if (!n) throw new NotFoundException('No custom template to reset');
  }
}
