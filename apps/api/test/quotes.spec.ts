import { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import request from 'supertest';
import { createApp, db, PASSWORD, registerShop, uniqueEmail, uniquePhone } from './helpers';

describe('quote approval', () => {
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

  /** A shop with one repair, already diagnosed, estimated at 70.000 TND. */
  async function setup(status = 'diagnosed') {
    const shop = await registerShop(app, 'Quote Shop');
    const phone = uniquePhone();
    const cust = (await http().post('/api/v1/customers').set(shop.auth).send({ name: 'Karim Trabelsi', phone }).expect(201)).body;
    const ticket = (await http().post('/api/v1/tickets').set(shop.auth).send({
      customerId: cust.id, device: { brand: 'Apple', model: 'iPhone 13' }, problem: 'Screen broken', estimateAmount: 70000,
    }).expect(201)).body;
    for (const step of status === 'repairing' ? ['diagnosed', 'repairing'] : status === 'received' ? [] : [status]) {
      await http().post(`/api/v1/tickets/${ticket.id}/status`).set(shop.auth).send({ status: step }).expect(200);
    }
    const token = (await db(app).withTenant(shop.shopId, (c) => c.query('SELECT public_token FROM tickets WHERE id = $1', [ticket.id]))).rows[0].public_token as string;
    return { shop, ticket, token, code: phone.slice(-4) };
  }
  const propose = (s: Awaited<ReturnType<typeof setup>>, amount = 100000, reason = 'Battery also damaged') =>
    http().post(`/api/v1/tickets/${s.ticket.id}/quote`).set(s.shop.auth).send({ amount, reason });
  const decide = (s: Awaited<ReturnType<typeof setup>>, code: string, accept: boolean) =>
    http().post(`/api/v1/public/tickets/${s.token}/quote`).send({ code, accept });
  const detail = async (s: Awaited<ReturnType<typeof setup>>) => (await http().get(`/api/v1/tickets/${s.ticket.id}`).set(s.shop.auth).expect(200)).body;

  it('proposing a price moves the repair to awaiting approval, keeps the old price, and messages the customer a link', async () => {
    const s = await setup();
    const res = await propose(s).expect(201);
    expect(res.body.status).toBe('awaiting_approval');
    expect(res.body.estimate_amount).toBe(70000); // unchanged until the customer agrees
    expect(res.body.quotes[0]).toMatchObject({ amount: 100000, previous_amount: 70000, status: 'pending', reason: 'Battery also damaged' });
    expect(res.body.quote_status).toBe('pending');

    const msgs = (await db(app).withTenant(s.shop.shopId, (c) => c.query("SELECT body FROM notifications WHERE event = 'awaiting_approval' ORDER BY created_at DESC"))).rows;
    expect(msgs[0].body).toContain('/t/' + s.token); // the link to accept or decline
    expect(msgs[0].body).toMatch(/100[\s,.]?000/); // the NEW price, not the old one
  });

  it('only a repair that was looked at can get a proposal; staff roles are enforced', async () => {
    const s = await setup('received');
    await propose(s).expect(409);
    const d = await setup();
    const cashier = await http().post('/api/v1/users').set(d.shop.auth).send({ name: 'Cash Ier', email: uniqueEmail('c'), password: PASSWORD, role: 'cashier' }).expect(201);
    const login = await http().post('/api/v1/auth/login').send({ email: cashier.body.email, password: PASSWORD }).expect(200);
    await http().post(`/api/v1/tickets/${d.ticket.id}/quote`).set({ Authorization: `Bearer ${login.body.accessToken}` }).send({ amount: 5000 }).expect(403);
    await http().post(`/api/v1/tickets/${d.ticket.id}/quote`).set(d.shop.auth).send({ amount: -5 }).expect(400);
  });

  it('the tracking page shows the proposal (and no personal data)', async () => {
    const s = await setup();
    await propose(s).expect(201);
    const pub = (await http().get(`/api/v1/public/tickets/${s.token}`).expect(200)).body;
    expect(pub.quote).toMatchObject({ amount: 100000, previousAmount: 70000, status: 'pending', locked: false, currency: 'TND', reason: 'Battery also damaged' });
    expect(JSON.stringify(pub)).not.toContain('Karim');
    expect(JSON.stringify(pub)).not.toContain(s.code + '"');
  });

  it('the customer accepts with the last 4 digits: price updated, repair resumes, history and audit written', async () => {
    const s = await setup();
    await propose(s).expect(201);
    expect((await decide(s, s.code, true).expect(200)).body).toEqual({ result: 'accepted' });

    const t = await detail(s);
    expect(t).toMatchObject({ status: 'repairing', estimate_amount: 100000, quote_status: 'accepted' });
    expect(t.quotes[0]).toMatchObject({ status: 'accepted', decided_via: 'link' });
    expect(t.events.map((e: { type: string }) => e.type)).toEqual(expect.arrayContaining(['quote_proposed', 'quote_accepted']));
    const audit = (await db(app).withTenant(s.shop.shopId, (c) => c.query("SELECT action, meta FROM audit_log WHERE action = 'quote.accepted'"))).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0].meta).toMatchObject({ via: 'link', amount: 100000 });
    // Cannot be answered twice
    expect((await decide(s, s.code, false).expect(200)).body).toEqual({ result: 'none' });
  });

  it('declining keeps the repair waiting, keeps the old price, and lets the shop propose again', async () => {
    const s = await setup();
    await propose(s).expect(201);
    expect((await decide(s, s.code, false).expect(200)).body).toEqual({ result: 'declined' });
    const t = await detail(s);
    expect(t).toMatchObject({ status: 'awaiting_approval', estimate_amount: 70000, quote_status: 'declined' });

    const again = (await propose(s, 85000, 'Without the battery').expect(201)).body;
    expect(again.quotes.map((q: { status: string }) => q.status)).toEqual(['pending', 'declined']); // history kept
  });

  it('a wrong code is refused, and five wrong tries lock the link', async () => {
    const s = await setup();
    await propose(s).expect(201);
    const wrong = s.code === '0000' ? '1111' : '0000';
    for (let i = 0; i < 4; i++) expect((await decide(s, wrong, true).expect(200)).body).toEqual({ result: 'invalid_code' });
    expect((await decide(s, wrong, true).expect(200)).body).toEqual({ result: 'locked' });
    expect((await decide(s, s.code, true).expect(200)).body).toEqual({ result: 'locked' }); // even the right code now
    expect((await http().get(`/api/v1/public/tickets/${s.token}`)).body.quote.locked).toBe(true);
    expect((await detail(s)).status).toBe('awaiting_approval');

    // The shop can still record the customer's answer from a phone call.
    const res = await http().post(`/api/v1/tickets/${s.ticket.id}/quote/decision`).set(s.shop.auth).send({ accept: true, note: 'Said yes on the phone' }).expect(200);
    expect(res.body).toMatchObject({ status: 'repairing', estimate_amount: 100000 });
    expect(res.body.quotes[0]).toMatchObject({ status: 'accepted', decided_via: 'staff', decision_note: 'Said yes on the phone' });
    expect(res.body.quotes[0].decided_by_name).toBe('Test Owner');
  });

  it('rejects malformed codes and unknown links', async () => {
    const s = await setup();
    await propose(s).expect(201);
    await decide(s, '12', true).expect(400);
    await decide(s, 'abcd', true).expect(400);
    await http().post(`/api/v1/public/tickets/${'A'.repeat(43)}/quote`).send({ code: '1234', accept: true }).expect(200).then((r) => expect(r.body.result).toBe('none'));
    await http().post('/api/v1/public/tickets/short/quote').send({ code: '1234', accept: true }).expect(404);
  });

  it('a newer proposal withdraws the open one; an expired one cannot be accepted; closing the repair withdraws it', async () => {
    const s = await setup();
    await propose(s, 90000).expect(201);
    const second = (await propose(s, 95000).expect(201)).body;
    expect(second.quotes.map((q: { status: string; amount: number }) => `${q.status}:${q.amount}`)).toEqual(['pending:95000', 'withdrawn:90000']);

    await owner.query("UPDATE ticket_quotes SET expires_at = now() - interval '1 minute' WHERE ticket_id = $1 AND status = 'pending'", [s.ticket.id]);
    expect((await http().get(`/api/v1/public/tickets/${s.token}`)).body.quote.status).toBe('expired');
    expect((await decide(s, s.code, true).expect(200)).body).toEqual({ result: 'expired' });
    expect((await detail(s)).quote_status).toBe('expired');

    const c = await setup();
    await propose(c).expect(201);
    await http().post(`/api/v1/tickets/${c.ticket.id}/status`).set(c.shop.auth).send({ status: 'cancelled' }).expect(200);
    expect((await detail(c)).quote_status).toBe('withdrawn');
    expect((await decide(c, c.code, true).expect(200)).body).toEqual({ result: 'none' });
  });

  it('works mid-repair (price change during repairing) and shows on the board', async () => {
    const s = await setup('repairing');
    await propose(s, 100000, 'Motherboard issue found').expect(201);
    const board = (await http().get('/api/v1/tickets/board').set(s.shop.auth).expect(200)).body;
    expect(board.columns.awaiting_approval.items[0]).toMatchObject({ id: s.ticket.id, quote_status: 'pending' });
  });

  it("another shop cannot propose or decide on someone else's repair", async () => {
    const s = await setup();
    const other = await registerShop(app, 'Other');
    await http().post(`/api/v1/tickets/${s.ticket.id}/quote`).set(other.auth).send({ amount: 1 }).expect(404);
    await http().post(`/api/v1/tickets/${s.ticket.id}/quote/decision`).set(other.auth).send({ accept: true }).expect(404);
  });
});
