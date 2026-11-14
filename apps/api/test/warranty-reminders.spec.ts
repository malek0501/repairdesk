import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, registerShop, uniquePhone } from './helpers';

describe('warranty and pick-up reminders', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  async function newTicket(shop: Awaited<ReturnType<typeof registerShop>>, extra: Record<string, unknown> = {}) {
    const cust = (await http().post('/api/v1/customers').set(shop.auth).send({ name: 'Sami', phone: uniquePhone() }).expect(201)).body;
    return (await http().post('/api/v1/tickets').set(shop.auth).send({
      customerId: cust.id, device: { brand: 'Samsung', model: 'Galaxy A54' }, problem: 'Screen', ...extra,
    }).expect(201)).body;
  }

  async function moveTo(shop: Awaited<ReturnType<typeof registerShop>>, id: string, ...statuses: string[]) {
    for (const status of statuses) await http().post(`/api/v1/tickets/${id}/status`).set(shop.auth).send({ status }).expect(200);
  }

  it('has defaults (30 days warranty, reminders at day 3 and 7) and lets the owner change them', async () => {
    const shop = await registerShop(app, 'Atelier Garantie');
    const def = await http().get('/api/v1/tickets/repair-settings').set(shop.auth).expect(200);
    expect(def.body).toEqual({ warrantyDays: 30, reminderDays: [3, 7], stuckDays: 3, issues: [], minMarginPct: 0 });

    await http().put('/api/v1/tickets/repair-settings').set(shop.auth).send({ warrantyDays: 90, reminderDays: [2] }).expect(200);
    // Saving some settings keeps the others
    expect((await http().get('/api/v1/tickets/repair-settings').set(shop.auth).expect(200)).body).toEqual({ warrantyDays: 90, reminderDays: [2], stuckDays: 3, issues: [], minMarginPct: 0 });

    // Out of range, or reminder days not increasing
    await http().put('/api/v1/tickets/repair-settings').set(shop.auth).send({ warrantyDays: 1000, reminderDays: [] }).expect(400);
    await http().put('/api/v1/tickets/repair-settings').set(shop.auth).send({ warrantyDays: 30, reminderDays: [7, 3] }).expect(400);
  });

  it('gives new repairs the shop default warranty; it can be set per repair and changed later', async () => {
    const shop = await registerShop(app, 'Atelier Garantie 2');
    await http().put('/api/v1/tickets/repair-settings').set(shop.auth).send({ warrantyDays: 60, reminderDays: [3, 7] }).expect(200);

    expect((await newTicket(shop)).warranty_days).toBe(60);
    const own = await newTicket(shop, { warrantyDays: 0 });
    expect(own.warranty_days).toBe(0);

    const changed = await http().patch(`/api/v1/tickets/${own.id}`).set(shop.auth).send({ warrantyDays: 180 }).expect(200);
    expect(changed.body.warranty_days).toBe(180);
    await http().patch(`/api/v1/tickets/${own.id}`).set(shop.auth).send({ warrantyDays: 731 }).expect(400);
  });

  it('records when the device became ready and was handed back, and shows the warranty end on the tracking page', async () => {
    const shop = await registerShop(app, 'Atelier Garantie 3');
    const t = await newTicket(shop, { warrantyDays: 30 });
    expect(t.ready_at).toBeNull();

    await moveTo(shop, t.id, 'diagnosed', 'repairing', 'ready');
    const ready = (await http().get(`/api/v1/tickets/${t.id}`).set(shop.auth).expect(200)).body;
    expect(ready.ready_at).not.toBeNull();
    expect(ready.picked_up_at).toBeNull();
    expect(ready.reminders_sent).toBe(0);

    // Not handed back yet: no warranty date for the customer
    expect((await http().get(`/api/v1/public/tickets/${t.public_token}`).expect(200)).body.warranty_until).toBeNull();

    await moveTo(shop, t.id, 'picked_up');
    const done = (await http().get(`/api/v1/tickets/${t.id}`).set(shop.auth).expect(200)).body;
    expect(done.picked_up_at).not.toBeNull();

    const pub = (await http().get(`/api/v1/public/tickets/${t.public_token}`).expect(200)).body;
    const days = (Date.parse(pub.warranty_until) - Date.parse(done.picked_up_at)) / 86_400_000;
    expect(Math.round(days)).toBe(30);
  });

  it('counts the pick-up reminders opened in WhatsApp since the device became ready', async () => {
    const shop = await registerShop(app, 'Atelier Rappel');
    const t = await newTicket(shop);
    await moveTo(shop, t.id, 'diagnosed', 'repairing', 'ready');

    const links = (await http().get(`/api/v1/notifications/whatsapp/${t.id}`).set(shop.auth).expect(200)).body.links;
    const reminder = links.find((l: { event: string }) => l.event === 'pickup_reminder');
    expect(reminder.body).toContain('Galaxy A54');

    await http().post(`/api/v1/notifications/whatsapp/${t.id}/opened`).set(shop.auth).send({ event: 'pickup_reminder' }).expect(200);
    await http().post(`/api/v1/notifications/whatsapp/${t.id}/opened`).set(shop.auth).send({ event: 'ready' }).expect(200); // not a reminder
    const after = (await http().get(`/api/v1/tickets/${t.id}`).set(shop.auth).expect(200)).body;
    expect(after.reminders_sent).toBe(1);

    // Back to the bench and ready again: the count starts over
    await moveTo(shop, t.id, 'repairing', 'ready');
    expect((await http().get(`/api/v1/tickets/${t.id}`).set(shop.auth).expect(200)).body.reminders_sent).toBe(0);
  });
});
