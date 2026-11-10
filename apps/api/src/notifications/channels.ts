import { Injectable } from '@nestjs/common';
import { AppConfig } from '../config/app-config';

export interface OutgoingMessage {
  to: string; // E.164, e.g. +21612345678
  body: string;
}

export interface NotificationChannel {
  readonly name: 'sms' | 'whatsapp';
  send(msg: OutgoingMessage): Promise<{ providerId: string }>;
}

/** The provider rejected the message for a reason retrying cannot fix (bad number, blocked, etc.). */
export class PermanentSendError extends Error {}

/**
 * Development/test driver: records messages instead of sending them, so a local environment can
 * never text real customers by accident.
 */
export class ConsoleChannel implements NotificationChannel {
  static readonly sent: Array<OutgoingMessage & { channel: string }> = [];
  /** Test hook: makes the next N sends on a channel fail ('transient' or 'permanent'). */
  static failures: Record<string, Array<'transient' | 'permanent'>> = {};

  constructor(readonly name: 'sms' | 'whatsapp') {}

  async send(msg: OutgoingMessage) {
    const fail = ConsoleChannel.failures[this.name]?.shift();
    if (fail === 'permanent') throw new PermanentSendError(`[console:${this.name}] rejected`);
    if (fail === 'transient') throw new Error(`[console:${this.name}] temporarily unavailable`);
    ConsoleChannel.sent.push({ ...msg, channel: this.name });
    return { providerId: `console-${ConsoleChannel.sent.length}` };
  }
}

async function ensureOk(res: Response, provider: string) {
  if (res.ok) return;
  const text = (await res.text().catch(() => '')).slice(0, 300);
  // 4xx (except 429 rate limiting) will not succeed on retry.
  if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new PermanentSendError(`${provider} ${res.status}: ${text}`);
  throw new Error(`${provider} ${res.status}: ${text}`);
}

export class TwilioSmsChannel implements NotificationChannel {
  readonly name = 'sms' as const;
  constructor(private readonly sid: string, private readonly token: string, private readonly from: string) {}

  async send({ to, body }: OutgoingMessage) {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${this.sid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${this.sid}:${this.token}`).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ To: to, From: this.from, Body: body }),
      signal: AbortSignal.timeout(10_000),
    });
    await ensureOk(res, 'twilio');
    return { providerId: ((await res.json()) as { sid: string }).sid };
  }
}

/**
 * WhatsApp Cloud API. NOTE: free-form text is only delivered inside the 24h customer-service window.
 * Business-initiated messages (our case) require Meta-approved template messages, so before going live
 * this must be switched to `type: 'template'` with approved template names. Until then, the SMS
 * fallback carries delivery.
 */
export class WhatsAppCloudChannel implements NotificationChannel {
  readonly name = 'whatsapp' as const;
  constructor(private readonly token: string, private readonly phoneNumberId: string) {}

  async send({ to, body }: OutgoingMessage) {
    const res = await fetch(`https://graph.facebook.com/v21.0/${this.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: to.replace('+', ''), type: 'text', text: { body } }),
      signal: AbortSignal.timeout(10_000),
    });
    await ensureOk(res, 'whatsapp');
    return { providerId: ((await res.json()) as { messages: Array<{ id: string }> }).messages[0].id };
  }
}

@Injectable()
export class ChannelRegistry {
  private readonly channels = new Map<string, NotificationChannel>();

  constructor(config: AppConfig) {
    const e = config.env;
    if (e.NOTIFY_DRIVER === 'console') {
      this.channels.set('sms', new ConsoleChannel('sms'));
      this.channels.set('whatsapp', new ConsoleChannel('whatsapp'));
      return;
    }
    if (e.TWILIO_ACCOUNT_SID && e.TWILIO_AUTH_TOKEN && e.TWILIO_FROM) {
      this.channels.set('sms', new TwilioSmsChannel(e.TWILIO_ACCOUNT_SID, e.TWILIO_AUTH_TOKEN, e.TWILIO_FROM));
    }
    if (e.WHATSAPP_TOKEN && e.WHATSAPP_PHONE_NUMBER_ID) {
      this.channels.set('whatsapp', new WhatsAppCloudChannel(e.WHATSAPP_TOKEN, e.WHATSAPP_PHONE_NUMBER_ID));
    }
  }

  get(name: string): NotificationChannel | undefined {
    return this.channels.get(name);
  }
}
