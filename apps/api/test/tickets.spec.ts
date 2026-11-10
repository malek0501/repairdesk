import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, db, PASSWORD, registerShop, uniqueEmail, uniquePhone } from './helpers';

describe('tickets', () => {
  let app: INestApplication;
  let owner: Awaited<ReturnType<typeof registerShop>>;
  let customerId: string;
  const http = () => request(app.getHttpServer());

  const newTicket = async (auth = owner.auth, extra: object = {}) =>
    (
      await http()
        .post('/api/v1/tickets')
        .set(auth)
        .send({ customerId, device: { brand: 'Apple', model: 'iPhone 13', imei: '356938035643809' }, problem: 'Cracked screen', estimateAmount: 120000, ...extra })
        .expect(201)
    ).body;

  const setStatus = (id: string, status: string, auth = owner.auth) =>
    http().post(`/api/v1/tickets/${id}/status`).set(auth).send({ status });

  async function staff(role: 'technician' | 'cashier') {
    const email = uniqueEmail(role);
    const created = await http().post('/api/v1/users').set(owner.auth).send({ name: `A ${role}`, email, password: PASSWORD, role }).expect(201);
    const login = await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
    return { id: created.body.id as string, auth: { Authorization: `Bearer ${login.body.accessToken}` } };
  }

  beforeAll(async () => {
    app = await createApp();
    owner = await registerShop(app);
    customerId = (await http().post('/api/v1/customers').set(owner.auth).send({ name: 'Sami', phone: uniquePhone() }).expect(201)).body.id;
  });
  afterAll(() => app.close());

  it('creates a ticket with sequential per-shop numbers and a creation event', async () => {
    const t1 = await newTicket();
    const t2 = await newTicket();
    expect(t1.status).toBe('received');
    expect(t2.number).toBe(t1.number + 1);
    expect(t1.estimate_amount).toBe(120000);
    expect(t1.public_token).toHaveLength(43);
    expect(t1.events).toHaveLength(1);
    expect(t1).not.toHaveProperty('passcode_enc');
  });

  it('numbers stay unique under concurrent creation', async () => {
    const s = await registerShop(app);
    const c = (await http().post('/api/v1/customers').set(s.auth).send({ name: 'C', phone: uniquePhone() }).expect(201)).body.id;
    const made = await Promise.all(
      Array.from({ length: 8 }, () =>
        http().post('/api/v1/tickets').set(s.auth).send({ customerId: c, device: { brand: 'X', model: 'Y' }, problem: 'Broken' }).expect(201),
      ),
    );
    const numbers = made.map((r) => r.body.number).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('rejects unknown customers and invalid IMEI', async () => {
    await http().post('/api/v1/tickets').set(owner.auth)
      .send({ customerId: '019a0000-0000-7000-8000-000000000000', device: { brand: 'A', model: 'B' }, problem: 'Broken' }).expect(404);
    await http().post('/api/v1/tickets').set(owner.auth)
      .send({ customerId, device: { brand: 'A', model: 'B', imei: '123' }, problem: 'Broken' }).expect(400);
  });

  describe('status flow', () => {
    it('follows the allowed state machine and records history', async () => {
      const t = await newTicket();
      await setStatus(t.id, 'diagnosed').expect(200);
      await setStatus(t.id, 'repairing').expect(200);
      const done = await setStatus(t.id, 'ready').expect(200);
      expect(done.body.status).toBe('ready');
      expect(done.body.events.map((e: { to_status: string }) => e.to_status)).toEqual(['received', 'diagnosed', 'repairing', 'ready']);
    });

    it('rejects illegal transitions with 409', async () => {
      const t = await newTicket();
      await setStatus(t.id, 'ready').expect(409);
      await setStatus(t.id, 'picked_up').expect(409);
    });

    it('closed tickets cannot be reopened', async () => {
      const t = await newTicket();
      await setStatus(t.id, 'cancelled').expect(200);
      await setStatus(t.id, 'received').expect(409);
    });
  });

  describe('device passcode', () => {
    it('is encrypted at rest, never returned in responses, and only flagged', async () => {
      const t = await newTicket(owner.auth, { passcode: '482913' });
      expect(t.has_passcode).toBe(true);
      expect(JSON.stringify(t)).not.toContain('482913');
      const raw = await db(app).withTenant(owner.shopId, async (c) => (await c.query('SELECT passcode_enc FROM tickets WHERE id=$1', [t.id])).rows[0]);
      expect(raw.passcode_enc).toMatch(/^v1\./);
      expect(raw.passcode_enc).not.toContain('482913');
    });

    it('is revealed only to the assignee or a manager/owner, and the reveal is audited', async () => {
      const tech = await staff('technician');
      const other = await staff('technician');
      const t = await newTicket(owner.auth, { passcode: '2468', assignedTo: tech.id });

      await http().get(`/api/v1/tickets/${t.id}/passcode`).set(other.auth).expect(403);
      expect((await http().get(`/api/v1/tickets/${t.id}/passcode`).set(tech.auth).expect(200)).body.passcode).toBe('2468');
      expect((await http().get(`/api/v1/tickets/${t.id}/passcode`).set(owner.auth).expect(200)).body.passcode).toBe('2468');

      const audits = await db(app).withTenant(owner.shopId, async (c) =>
        (await c.query("SELECT count(*)::int n FROM audit_log WHERE action='ticket.passcode_revealed' AND entity_id=$1", [t.id])).rows[0].n);
      expect(audits).toBe(2);
    });

    it('is wiped when the ticket is closed', async () => {
      const t = await newTicket(owner.auth, { passcode: '1111' });
      const closed = await setStatus(t.id, 'cancelled').expect(200);
      expect(closed.body.has_passcode).toBe(false);
      await http().get(`/api/v1/tickets/${t.id}/passcode`).set(owner.auth).expect(404);
    });
  });

  describe('permissions', () => {
    it('cashiers can read tickets but not create or change them', async () => {
      const cashier = await staff('cashier');
      const t = await newTicket();
      await http().get(`/api/v1/tickets/${t.id}`).set(cashier.auth).expect(200);
      await setStatus(t.id, 'diagnosed', cashier.auth).expect(403);
      await http().post('/api/v1/tickets').set(cashier.auth).send({ customerId, device: { brand: 'A', model: 'B' }, problem: 'Broken' }).expect(403);
    });

    it('cannot assign a ticket to a user from another shop', async () => {
      const other = await registerShop(app);
      await http().post('/api/v1/tickets').set(owner.auth)
        .send({ customerId, device: { brand: 'A', model: 'B' }, problem: 'Broken', assignedTo: other.userId }).expect(400);
    });
  });

  describe('board and listing', () => {
    it('groups active tickets by status with true counts', async () => {
      const s = await registerShop(app);
      const c = (await http().post('/api/v1/customers').set(s.auth).send({ name: 'C', phone: uniquePhone() }).expect(201)).body.id;
      const mk = async () => (await http().post('/api/v1/tickets').set(s.auth).send({ customerId: c, device: { brand: 'A', model: 'B' }, problem: 'Broken' }).expect(201)).body;
      const [a, b] = [await mk(), await mk(), await mk()];
      await setStatus(a.id, 'diagnosed', s.auth).expect(200);
      await setStatus(b.id, 'cancelled', s.auth).expect(200);

      const { body } = await http().get('/api/v1/tickets/board').set(s.auth).expect(200);
      expect(body.columns.received.count).toBe(1);
      expect(body.columns.diagnosed.count).toBe(1);
      expect(body.columns.received.items).toHaveLength(1);
      expect(body.columns).not.toHaveProperty('cancelled');
    });

    it('filters by status and paginates', async () => {
      const s = await registerShop(app);
      const c = (await http().post('/api/v1/customers').set(s.auth).send({ name: 'C', phone: uniquePhone() }).expect(201)).body.id;
      for (let i = 0; i < 3; i++) await http().post('/api/v1/tickets').set(s.auth).send({ customerId: c, device: { brand: 'A', model: 'B' }, problem: 'Broken' }).expect(201);
      const p1 = await http().get('/api/v1/tickets?status=received&limit=2').set(s.auth).expect(200);
      expect(p1.body.items).toHaveLength(2);
      const p2 = await http().get(`/api/v1/tickets?status=received&limit=2&cursor=${p1.body.nextCursor}`).set(s.auth).expect(200);
      expect(p2.body.items).toHaveLength(1);
      expect(p2.body.nextCursor).toBeNull();
    });

    it('updates amounts and promised date', async () => {
      const t = await newTicket();
      const res = await http().patch(`/api/v1/tickets/${t.id}`).set(owner.auth).send({ finalAmount: 95000, promisedAt: '2030-01-01T10:00:00.000Z' }).expect(200);
      expect(res.body.final_amount).toBe(95000);
    });
  });

  describe('public status page', () => {
    it('shows only non-personal status fields to anyone with the token', async () => {
      const t = await newTicket(owner.auth, { passcode: '9999' });
      const res = await http().get(`/api/v1/public/tickets/${t.public_token}`).expect(200);
      expect(res.body).toMatchObject({ number: t.number, status: 'received', brand: 'Apple', model: 'iPhone 13' });
      const text = JSON.stringify(res.body);
      for (const secret of ['Sami', '9999', '120000', t.customer_phone, '356938035643809']) expect(text).not.toContain(secret);
    });

    it('returns 404 for unknown or malformed tokens', async () => {
      await http().get(`/api/v1/public/tickets/${'a'.repeat(43)}`).expect(404);
      await http().get('/api/v1/public/tickets/short').expect(404);
    });
  });

  describe('tenant isolation', () => {
    it("another shop cannot see, change or advance this shop's tickets", async () => {
      const t = await newTicket();
      const other = await registerShop(app);
      await http().get(`/api/v1/tickets/${t.id}`).set(other.auth).expect(404);
      await http().patch(`/api/v1/tickets/${t.id}`).set(other.auth).send({ problem: 'hacked' }).expect(404);
      await setStatus(t.id, 'diagnosed', other.auth).expect(404);
      await http().get(`/api/v1/tickets/${t.id}/passcode`).set(other.auth).expect(404);
      const list = await http().get('/api/v1/tickets').set(other.auth).expect(200);
      expect(list.body.items).toHaveLength(0);
    });

    it("cannot create a ticket for another shop's customer", async () => {
      const other = await registerShop(app);
      await http().post('/api/v1/tickets').set(other.auth).send({ customerId, device: { brand: 'A', model: 'B' }, problem: 'Broken' }).expect(404);
    });
  });
});
