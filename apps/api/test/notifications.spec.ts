import { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import request from 'supertest';
import { ConsoleChannel, PermanentSendError, TwilioSmsChannel, WhatsAppCloudChannel } from '../src/notifications/channels';
import { MAX_ATTEMPTS, NotificationsWorker, backoffSeconds } from '../src/notifications/notifications.worker';
import { renderTemplate } from '../src/notifications/templates';
import { createApp, db, PASSWORD, registerShop, uniqueEmail, uniquePhone } from './helpers';

describe('notifications', () => {
  let app: INestApplication;
  let worker: NotificationsWorker;
  let owner: Awaited<ReturnType<typeof registerShop>>;
  const http = () => request(app.getHttpServer());

  // Direct owner connection, used only to fast-forward retry timers and inspect rows.
  let admin: Client;

  const drain = async () => {
    for (let i = 0; i < 20 && (await worker.runOnce()) > 0; i++);
  };
  const makeDue = (shopId: string) =>
    admin.query("UPDATE notifications SET next_attempt_at = now() - interval '1 second' WHERE shop_id = $1 AND status = 'pending'", [shopId]);

  async function customer(s = owner, extra: object = {}) {
    return (await http().post('/api/v1/customers').set(s.auth).send({ name: 'Sami Ben Ali', phone: uniquePhone(), ...extra }).expect(201)).body;
  }
  async function ticket(s = owner, customerId?: string) {
    const c = customerId ?? (await customer(s)).id;
    return (await http().post('/api/v1/tickets').set(s.auth).send({ customerId: c, device: { brand: 'Apple', model: 'iPhone 13' }, problem: 'Cracked screen', estimateAmount: 120000 }).expect(201)).body;
  }
  const status = (id: string, s: string, auth = owner.auth) => http().post(`/api/v1/tickets/${id}/status`).set(auth).send({ status: s });
  const rows = async (shopId: string, ticketId?: string) =>
    (await admin.query(`SELECT * FROM notifications WHERE shop_id = $1 ${ticketId ? 'AND ticket_id = $2' : ''} ORDER BY id`, ticketId ? [shopId, ticketId] : [shopId])).rows;

  beforeAll(async () => {
    app = await createApp();
    worker = app.get(NotificationsWorker);
    admin = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
    await admin.connect();
    owner = await registerShop(app);
    await drain();
  });
  afterAll(async () => {
    await admin.end();
    await app.close();
  });
  beforeEach(async () => {
    // Deliver anything an earlier test left queued, so simulated failures hit only this test's messages.
    ConsoleChannel.failures = {};
    await drain();
  });

  describe('delivery', () => {
    it('queues a message when a ticket is created and the worker delivers it with the tracking link', async () => {
      const t = await ticket();
      expect((await rows(owner.shopId, t.id)).map((r) => [r.event, r.status])).toEqual([['ticket_received', 'pending']]);

      ConsoleChannel.sent.length = 0;
      await drain();
      const [n] = await rows(owner.shopId, t.id);
      expect(n.status).toBe('sent');
      expect(n.channel_used).toBe('whatsapp'); // first preferred channel
      expect(n.provider_id).toMatch(/^console-/);

      const msg = ConsoleChannel.sent.find((m) => m.to === t.customer_phone)!;
      expect(msg.body).toContain('Sami Ben Ali');
      expect(msg.body).toContain('Apple iPhone 13');
      expect(msg.body).toContain(`/t/${t.public_token}`);
    });

    it('notifies on awaiting_approval (with the formatted quote) and ready, but not on other statuses', async () => {
      const t = await ticket();
      await status(t.id, 'diagnosed').expect(200);
      await status(t.id, 'awaiting_approval').expect(200);
      await status(t.id, 'repairing').expect(200);
      await status(t.id, 'ready').expect(200);
      expect((await rows(owner.shopId, t.id)).map((r) => r.event)).toEqual(['ticket_received', 'awaiting_approval', 'ready']);

      ConsoleChannel.sent.length = 0;
      await drain();
      const quote = ConsoleChannel.sent.find((m) => m.to === t.customer_phone && m.body.includes('devis'))!;
      expect(quote.body).toMatch(/120[\s  ]?,000/); // 120000 millimes = 120,000 TND (3 decimals), French formatting
    });

    it('does not queue anything for an illegal status change (transaction rolled back)', async () => {
      const t = await ticket();
      await status(t.id, 'ready').expect(409);
      expect(await rows(owner.shopId, t.id)).toHaveLength(1);
    });
  });

  describe('fallback and retries', () => {
    it('falls back to SMS when WhatsApp rejects the message permanently', async () => {
      ConsoleChannel.failures = { whatsapp: ['permanent'] };
      const t = await ticket();
      await drain();
      const [n] = await rows(owner.shopId, t.id);
      expect(n.status).toBe('sent');
      expect(n.channel_used).toBe('sms');
    });

    it('retries transient failures with backoff, then succeeds', async () => {
      ConsoleChannel.failures = { whatsapp: ['transient'], sms: ['transient'] };
      const t = await ticket();
      await drain();
      let [n] = await rows(owner.shopId, t.id);
      expect(n.status).toBe('pending');
      expect(n.attempts).toBe(1);
      expect(n.last_error).toContain('temporarily unavailable');
      expect(new Date(n.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 20_000);

      await drain(); // not due yet: nothing happens
      expect((await rows(owner.shopId, t.id))[0].attempts).toBe(1);

      await makeDue(owner.shopId);
      await drain();
      [n] = await rows(owner.shopId, t.id);
      expect(n.status).toBe('sent');
      expect(n.attempts).toBe(2);
    });

    it('gives up after the maximum number of attempts', async () => {
      ConsoleChannel.failures = { whatsapp: Array(10).fill('transient'), sms: Array(10).fill('transient') };
      const t = await ticket();
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        await makeDue(owner.shopId);
        await drain();
      }
      const [n] = await rows(owner.shopId, t.id);
      expect(n.status).toBe('failed');
      expect(n.attempts).toBe(MAX_ATTEMPTS);
    });

    it('fails immediately when every channel rejects permanently', async () => {
      ConsoleChannel.failures = { whatsapp: ['permanent'], sms: ['permanent'] };
      const t = await ticket();
      await drain();
      const [n] = await rows(owner.shopId, t.id);
      expect(n.status).toBe('failed');
      expect(n.attempts).toBe(1);
    });

    it('recovers a notification whose worker crashed (expired lease)', async () => {
      const t = await ticket();
      await admin.query("UPDATE notifications SET status='sending', attempts=1, locked_until = now() - interval '1 minute' WHERE ticket_id = $1", [t.id]);
      await drain();
      expect((await rows(owner.shopId, t.id))[0].status).toBe('sent');
    });

    it('two workers never claim the same notification', async () => {
      const s = await registerShop(app);
      const c = await customer(s);
      for (let i = 0; i < 12; i++) await ticket(s, c.id);
      const claim = () => db(app).pool.query('SELECT id FROM claim_notifications(100, 60)');
      const [a, b] = await Promise.all([claim(), claim()]);
      const ids = [...a.rows, ...b.rows].map((r) => r.id);
      expect(new Set(ids).size).toBe(ids.length);
      await admin.query("UPDATE notifications SET status='pending', locked_until=NULL WHERE status='sending'");
      await drain();
    });

    it('backs off exponentially', () => {
      expect([1, 2, 3, 4].map(backoffSeconds)).toEqual([30, 120, 480, 1920]);
    });
  });

  describe('consent, limits and settings', () => {
    it('skips customers who opted out and records why', async () => {
      const c = await customer(owner, { notifyOptOut: true });
      const t = await ticket(owner, c.id);
      ConsoleChannel.sent.length = 0;
      await drain();
      const [n] = await rows(owner.shopId, t.id);
      expect(n.status).toBe('skipped');
      expect(n.last_error).toMatch(/opted out/);
      expect(ConsoleChannel.sent.find((m) => m.to === c.phone)).toBeUndefined();
    });

    it('skips phone numbers that are not in international format', async () => {
      const c = await customer(owner, { phone: '22123456' });
      const t = await ticket(owner, c.id);
      expect((await rows(owner.shopId, t.id))[0].status).toBe('skipped');
    });

    it('enforces the shop daily limit', async () => {
      const s = await registerShop(app);
      await http().put('/api/v1/notifications/settings').set(s.auth).send({ enabled: true, channels: ['sms'], dailyLimit: 2 }).expect(200);
      const c = await customer(s);
      for (let i = 0; i < 3; i++) await ticket(s, c.id);
      expect((await rows(s.shopId)).map((r) => r.status)).toEqual(['pending', 'pending', 'skipped']);
    });

    it('queues nothing when notifications are disabled', async () => {
      const s = await registerShop(app);
      await http().put('/api/v1/notifications/settings').set(s.auth).send({ enabled: false, channels: ['sms'] }).expect(200);
      await ticket(s);
      expect(await rows(s.shopId)).toHaveLength(0);
    });

    it('respects the configured channel list', async () => {
      const s = await registerShop(app);
      await http().put('/api/v1/notifications/settings').set(s.auth).send({ enabled: true, channels: ['sms'] }).expect(200);
      const t = await ticket(s);
      await drain();
      expect((await rows(s.shopId, t.id))[0].channel_used).toBe('sms');
    });

    it('validates settings', async () => {
      await http().put('/api/v1/notifications/settings').set(owner.auth).send({ enabled: true, channels: [] }).expect(400);
      await http().put('/api/v1/notifications/settings').set(owner.auth).send({ enabled: true, channels: ['telegram'] }).expect(400);
    });
  });

  describe('templates', () => {
    it('lets a shop override a template and reset it, with placeholder validation', async () => {
      const s = await registerShop(app);
      const before = await http().get('/api/v1/notifications/templates').set(s.auth).expect(200);
      expect(before.body).toHaveLength(5); // the 4 status messages + the pick-up reminder
      expect(before.body.every((t: { custom: boolean }) => !t.custom)).toBe(true);

      await http().put('/api/v1/notifications/templates/ready').set(s.auth).send({ body: 'Salut {customer_name}, votre {device} est PRET.' }).expect(200);
      const t = await ticket(s);
      await http().post(`/api/v1/tickets/${t.id}/status`).set(s.auth).send({ status: 'diagnosed' }).expect(200);
      await http().post(`/api/v1/tickets/${t.id}/status`).set(s.auth).send({ status: 'repairing' }).expect(200);
      await http().post(`/api/v1/tickets/${t.id}/status`).set(s.auth).send({ status: 'ready' }).expect(200);
      const ready = (await rows(s.shopId, t.id)).find((r) => r.event === 'ready');
      expect(ready.body).toBe('Salut Sami Ben Ali, votre Apple iPhone 13 est PRET.');

      await http().put('/api/v1/notifications/templates/ready').set(s.auth).send({ body: 'Hello {password}' }).expect(400);
      await http().put('/api/v1/notifications/templates/nonsense').set(s.auth).send({ body: 'Hello there' }).expect(400);
      await http().delete('/api/v1/notifications/templates/ready').set(s.auth).expect(204);
      await http().delete('/api/v1/notifications/templates/ready').set(s.auth).expect(404);
    });

    it('renders safely', () => {
      expect(renderTemplate('Hi {customer_name}{unknown}!', { customer_name: 'Ali\r\nBcc: evil\u0000' })).toBe('Hi Ali Bcc: evil!'); // CR/LF/NUL become spaces, so header-style injection can't add lines
    });
  });

  describe('access control and isolation', () => {
    it('only owners/managers manage settings and templates', async () => {
      const email = uniqueEmail('tech');
      await http().post('/api/v1/users').set(owner.auth).send({ name: 'Tech', email, password: PASSWORD, role: 'technician' }).expect(201);
      const login = await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
      const tech = { Authorization: `Bearer ${login.body.accessToken}` };
      await http().get('/api/v1/notifications/settings').set(tech).expect(403);
      await http().put('/api/v1/notifications/templates/ready').set(tech).send({ body: 'hacked message' }).expect(403);
      await http().get('/api/v1/notifications').set(tech).expect(200); // may view history
    });

    it("another shop cannot see this shop's messages", async () => {
      const t = await ticket();
      const other = await registerShop(app);
      const res = await http().get(`/api/v1/notifications?ticketId=${t.id}`).set(other.auth).expect(200);
      expect(res.body.items).toHaveLength(0);
      const mine = await http().get(`/api/v1/notifications?ticketId=${t.id}`).set(owner.auth).expect(200);
      expect(mine.body.items).toHaveLength(1);
    });

    it('request handlers cannot rewrite notification state directly (only the worker functions can)', async () => {
      const t = await ticket();
      await expect(
        db(app).withTenant(owner.shopId, (c) => c.query("UPDATE notifications SET status='sent' WHERE ticket_id=$1", [t.id])),
      ).rejects.toThrow(/permission denied/);
      await expect(db(app).withTenant(owner.shopId, (c) => c.query('DELETE FROM notifications'))).rejects.toThrow(/permission denied/);
    });
  });
});

describe('live channel adapters (fetch mocked, no network)', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });
  const mockFetch = (status: number, body: unknown) => {
    const fn = jest.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
    global.fetch = fn as unknown as typeof fetch;
    return fn;
  };

  it('twilio: sends a correctly formed request and returns the message sid', async () => {
    const fn = mockFetch(201, { sid: 'SM123' });
    const out = await new TwilioSmsChannel('ACxxx', 'tok', '+15550001111').send({ to: '+21612345678', body: 'Hello' });
    expect(out.providerId).toBe('SM123');
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/ACxxx/Messages.json');
    expect(init.headers.Authorization).toBe('Basic ' + Buffer.from('ACxxx:tok').toString('base64'));
    expect(init.body.get('To')).toBe('+21612345678');
  });

  it('twilio: 4xx is permanent, 5xx and 429 are retryable', async () => {
    const ch = new TwilioSmsChannel('a', 'b', '+1');
    mockFetch(400, { message: 'invalid number' });
    await expect(ch.send({ to: '+1', body: 'x' })).rejects.toBeInstanceOf(PermanentSendError);
    mockFetch(503, {});
    await expect(ch.send({ to: '+1', body: 'x' })).rejects.not.toBeInstanceOf(PermanentSendError);
    mockFetch(429, {});
    await expect(ch.send({ to: '+1', body: 'x' })).rejects.not.toBeInstanceOf(PermanentSendError);
  });

  it('whatsapp: posts to the Graph API with a digits-only recipient', async () => {
    const fn = mockFetch(200, { messages: [{ id: 'wamid.1' }] });
    const out = await new WhatsAppCloudChannel('tok', '555').send({ to: '+21612345678', body: 'Hello' });
    expect(out.providerId).toBe('wamid.1');
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe('https://graph.facebook.com/v21.0/555/messages');
    expect(JSON.parse(init.body)).toMatchObject({ to: '21612345678', type: 'text' });
  });
});
