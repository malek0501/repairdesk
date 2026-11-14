import { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import request from 'supertest';
import { createApp, db, registerShop, uniquePhone } from './helpers';

describe('send from the shop\'s own WhatsApp', () => {
  let app: INestApplication;
  let owner: Client;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
    owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
    await owner.connect();
  });
  afterAll(async () => {
    await owner.end();
    await app.close();
  });

  async function setup() {
    const shop = await registerShop(app, 'Atelier Wa');
    const phone = uniquePhone();
    const cust = (await http().post('/api/v1/customers').set(shop.auth).send({ name: 'Karim Trabelsi', phone }).expect(201)).body;
    const ticket = (await http().post('/api/v1/tickets').set(shop.auth).send({
      customerId: cust.id, device: { brand: 'Apple', model: 'iPhone 13' }, problem: 'Screen', estimateAmount: 70000,
    }).expect(201)).body;
    return { shop, phone, cust, ticket };
  }

  it('gives the four messages with a wa.me link to the customer, written with their name and tracking link', async () => {
    const { shop, phone, ticket } = await setup();
    const res = await http().get(`/api/v1/notifications/whatsapp/${ticket.id}`).set(shop.auth).expect(200);
    expect(res.body).toMatchObject({ phone, valid: true, optedOut: false });
    expect(res.body.links.map((l: { event: string }) => l.event)).toEqual(['ticket_received', 'awaiting_approval', 'awaiting_parts', 'ready', 'pickup_reminder']);
    for (const l of res.body.links) {
      const url = new URL(l.url);
      expect(url.origin + url.pathname).toBe(`https://wa.me/${phone.slice(1)}`);
      expect(url.searchParams.get('text')).toBe(l.body);
      expect(l.body).toContain('Karim Trabelsi');
    }
    const ready = res.body.links.find((l: { event: string }) => l.event === 'ready');
    expect(ready.body).toContain('iPhone 13');
  });

  it('the approval message carries the PROPOSED price and the tracking link', async () => {
    const { shop, ticket } = await setup();
    await http().post(`/api/v1/tickets/${ticket.id}/status`).set(shop.auth).send({ status: 'diagnosed' }).expect(200);
    await http().post(`/api/v1/tickets/${ticket.id}/quote`).set(shop.auth).send({ amount: 100000, reason: 'Battery' }).expect(201);
    const res = await http().get(`/api/v1/notifications/whatsapp/${ticket.id}`).set(shop.auth).expect(200);
    const l = res.body.links.find((x: { event: string }) => x.event === 'awaiting_approval');
    expect(l.body).toMatch(/100[\s,.]?000/);
    expect(l.body).not.toMatch(/\b70[\s,.]?000/);
    expect(l.body).toContain('/t/');
  });

  it('flags a number that is not international, and customers who opted out', async () => {
    const { shop, ticket, cust } = await setup();
    await owner.query("UPDATE customers SET phone = '20123456' WHERE id = $1", [cust.id]);
    const bad = (await http().get(`/api/v1/notifications/whatsapp/${ticket.id}`).set(shop.auth).expect(200)).body;
    expect(bad.valid).toBe(false);
    expect(bad.links.every((l: { url: string }) => l.url === '')).toBe(true);

    await owner.query("UPDATE customers SET phone = '+21620123456', notify_opt_out = true WHERE id = $1", [cust.id]);
    expect((await http().get(`/api/v1/notifications/whatsapp/${ticket.id}`).set(shop.auth).expect(200)).body.optedOut).toBe(true);
  });

  it('records that WhatsApp was opened (history + audit), refuses unknown events, and is private to the shop', async () => {
    const { shop, ticket } = await setup();
    await http().post(`/api/v1/notifications/whatsapp/${ticket.id}/opened`).set(shop.auth).send({ event: 'ready' }).expect(200);
    const t = (await http().get(`/api/v1/tickets/${ticket.id}`).set(shop.auth).expect(200)).body;
    expect(t.events.find((e: { type: string }) => e.type === 'whatsapp_opened')).toMatchObject({ note: 'ready', actor_name: 'Test Owner' });
    const audit = (await db(app).withTenant(shop.shopId, (c) => c.query("SELECT meta FROM audit_log WHERE action = 'message.whatsapp_opened'"))).rows;
    expect(audit[0].meta).toEqual({ event: 'ready' });

    await http().post(`/api/v1/notifications/whatsapp/${ticket.id}/opened`).set(shop.auth).send({ event: 'bogus' }).expect(400);
    const other = await registerShop(app, 'Other');
    await http().get(`/api/v1/notifications/whatsapp/${ticket.id}`).set(other.auth).expect(404);
    await http().post(`/api/v1/notifications/whatsapp/${ticket.id}/opened`).set(other.auth).send({ event: 'ready' }).expect(404);
  });
});

describe('new shops without a real provider (NOTIFY_DEFAULT_AUTOMATIC=false)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    process.env.NOTIFY_DEFAULT_AUTOMATIC = 'false';
    app = await createApp();
  });
  afterAll(async () => {
    delete process.env.NOTIFY_DEFAULT_AUTOMATIC;
    await app.close();
  });

  it('start with automatic messages OFF: nothing is queued, so nothing pretends to be sent', async () => {
    const shop = await registerShop(app, 'Manual Shop');
    const settings = (await request(app.getHttpServer()).get('/api/v1/notifications/settings').set(shop.auth).expect(200)).body;
    expect(settings.enabled).toBe(false);
    const cust = (await request(app.getHttpServer()).post('/api/v1/customers').set(shop.auth).send({ name: 'Client', phone: uniquePhone() }).expect(201)).body;
    await request(app.getHttpServer()).post('/api/v1/tickets').set(shop.auth).send({ customerId: cust.id, device: { brand: 'A', model: 'B' }, problem: 'Broken screen' }).expect(201);
    const queued = (await db(app).withTenant(shop.shopId, (c) => c.query('SELECT count(*)::int AS n FROM notifications'))).rows[0].n;
    expect(queued).toBe(0);
  });
});
