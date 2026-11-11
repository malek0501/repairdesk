import { Injectable, NotFoundException } from '@nestjs/common';
import { AccessInfo, accessState, SubscriptionStatus } from '@repairdesk/shared';
import { PoolClient } from 'pg';
import { AppConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';

export interface SubscriptionView extends AccessInfo {
  status: SubscriptionStatus;
  planCode: string | null;
  suspendedReason: string | null;
}

@Injectable()
export class BillingService {
  constructor(private readonly db: DatabaseService, private readonly config: AppConfig) {}

  get graceDays() {
    return this.config.env.BILLING_GRACE_DAYS;
  }

  /** Starts the free trial. Called inside the registration transaction. */
  async startTrial(c: PoolClient, shopId: string) {
    // Terms chosen by the operator on the invitation this shop used (none in open registration = server defaults)
    const terms = (await c.query('SELECT trial_days, grace_days FROM shop_invite_terms($1)', [shopId])).rows[0];
    await c.query(
      `INSERT INTO shop_subscriptions (shop_id, status, current_period_end, grace_days) VALUES ($1, 'trial', now() + make_interval(days => $2), $3)`,
      [shopId, terms?.trial_days ?? this.config.env.BILLING_TRIAL_DAYS, terms?.grace_days ?? null],
    );
  }

  /** Subscription of the tenant whose transaction `c` is. A shop without a row is treated as expired, never as free. */
  async current(c: PoolClient): Promise<SubscriptionView> {
    const { rows } = await c.query('SELECT status, plan_code, current_period_end, suspended_reason, grace_days FROM shop_subscriptions');
    const r = rows[0];
    if (!r) {
      return { ...accessState({ status: 'cancelled', currentPeriodEnd: new Date(0) }, 0), status: 'cancelled', planCode: null, suspendedReason: null };
    }
    return {
      ...accessState({ status: r.status, currentPeriodEnd: r.current_period_end }, r.grace_days ?? this.graceDays),
      status: r.status,
      planCode: r.plan_code,
      suspendedReason: r.suspended_reason,
    };
  }

  forShop(shopId: string) {
    return this.db.withTenant(shopId, (c) => this.current(c));
  }

  async overview(shopId: string) {
    return this.db.withTenant(shopId, async (c) => {
      const subscription = await this.current(c);
      const invoices = (
        await c.query(
          `SELECT id, number, plan_code, period_start, period_end, amount_millimes, currency, method, paid_at FROM invoices ORDER BY paid_at DESC LIMIT 100`,
        )
      ).rows;
      const plans = (await c.query('SELECT code, name, months, price_millimes FROM plans WHERE active ORDER BY months')).rows;
      return { subscription, invoices, plans, graceDays: this.graceDays };
    });
  }

  async invoiceDoc(shopId: string, invoiceId: string) {
    return this.db.withTenant(shopId, async (c) => {
      const { rows } = await c.query(
        `SELECT i.*, p.name AS plan_name, p.months, s.name AS shop_name, s.locale, s.timezone,
                (SELECT u.name FROM users u WHERE u.role = 'owner' ORDER BY u.created_at LIMIT 1) AS owner_name
         FROM invoices i JOIN plans p ON p.code = i.plan_code JOIN shops s ON s.id = i.shop_id WHERE i.id = $1`,
        [invoiceId],
      );
      if (!rows[0]) throw new NotFoundException('Invoice not found');
      return rows[0];
    });
  }
}
