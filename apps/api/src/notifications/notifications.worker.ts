import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AppConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';
import { ChannelRegistry, PermanentSendError } from './channels';

export const MAX_ATTEMPTS = 5;
const LEASE_SECONDS = 120;
const BATCH = 20;
const POLL_MS = 2000;

/** 30s, 2m, 8m, 32m ... */
export const backoffSeconds = (attempt: number) => 30 * 4 ** (attempt - 1);

interface Claimed {
  id: string;
  to_phone: string;
  body: string;
  channels: string[];
  attempts: number;
}

/**
 * Drains the notification outbox. Safe to run in any number of instances: rows are leased with
 * FOR UPDATE SKIP LOCKED, and a crashed worker's lease simply expires and the row is retried.
 * Delivery is at-least-once (a crash between the provider call and recording success can resend).
 */
@Injectable()
export class NotificationsWorker implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(NotificationsWorker.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly db: DatabaseService, private readonly channels: ChannelRegistry, private readonly config: AppConfig) {}

  onModuleInit() {
    if (!this.config.env.NOTIFICATIONS_WORKER_ENABLED) return;
    if (this.config.env.NODE_ENV === 'production' && this.config.env.NOTIFY_DRIVER === 'console') {
      this.log.warn('NOTIFY_DRIVER=console in production: customer messages are NOT being delivered');
    }
    this.timer = setInterval(() => void this.runOnce().catch((e) => this.log.error(e)), POLL_MS);
    this.timer.unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    while (this.running) await new Promise((r) => setTimeout(r, 20)); // let an in-flight batch finish
  }

  /** Processes one batch; returns how many notifications were handled. */
  async runOnce(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const { rows } = await this.db.pool.query<Claimed>('SELECT * FROM claim_notifications($1, $2)', [BATCH, LEASE_SECONDS]);
      for (const n of rows) await this.process(n);
      return rows.length;
    } finally {
      this.running = false;
    }
  }

  private async process(n: Claimed) {
    if (n.attempts > MAX_ATTEMPTS) return this.finish(n.id, 'failed', null, null, 'Gave up after max attempts');

    const errors: string[] = [];
    let permanentEverywhere = true;
    for (const name of n.channels) {
      const channel = this.channels.get(name);
      if (!channel) {
        errors.push(`${name}: not configured`);
        continue;
      }
      try {
        const { providerId } = await channel.send({ to: n.to_phone, body: n.body });
        return this.finish(n.id, 'sent', name, providerId, null);
      } catch (err) {
        errors.push(`${name}: ${(err as Error).message}`);
        if (!(err instanceof PermanentSendError)) permanentEverywhere = false;
      }
    }

    const message = errors.join(' | ');
    if (permanentEverywhere || n.attempts >= MAX_ATTEMPTS) return this.finish(n.id, 'failed', null, null, message);
    return this.finish(n.id, 'pending', null, null, message, backoffSeconds(n.attempts));
  }

  private finish(id: string, status: 'sent' | 'failed' | 'pending', channel: string | null, providerId: string | null, error: string | null, retryIn = 0) {
    return this.db.pool.query('SELECT finish_notification($1,$2,$3,$4,$5,$6)', [id, status, channel, providerId, error, retryIn]);
  }
}
