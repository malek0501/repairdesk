import { INestApplication } from '@nestjs/common';
import { accessState } from '@repairdesk/shared';
import * as argon2 from 'argon2';
import { Client } from 'pg';
import request from 'supertest';
import { v7 as uuidv7 } from 'uuid';
import { newTotpSecret, totpAt, totpStep } from '../src/admin/totp';
import { CryptoService } from '../src/common/crypto.service';
import { createApp, db, PASSWORD, registerShop, uniqueEmail, uniquePhone } from './helpers';

const DAY = 86_400_000;

describe('access state (pure rules)', () => {
  const now = new Date('2026-06-15T12:00:00Z');
  const at = (days: number) => new Date(now.getTime() + days * DAY);
  it('trial and active are normal until the period ends', () => {
    expect(accessState({ status: 'trial', currentPeriodEnd: at(5) }, 14, now)).toMatchObject({ state: 'trial', readOnly: false, daysLeft: 5 });
    expect(accessState({ status: 'active', currentPeriodEnd: at(0.5) }, 14, now)).toMatchObject({ state: 'active', readOnly: false });
  });
  it('past the end there is a grace period with FULL access, then read-only', () => {
    expect(accessState({ status: 'trial', currentPeriodEnd: at(-3) }, 14, now)).toMatchObject({ state: 'past_due', readOnly: false });
    expect(accessState({ status: 'active', currentPeriodEnd: at(-14.5) }, 14, now)).toMatchObject({ state: 'read_only', readOnly: true });
  });
  it('suspended is read-only whatever the dates say; cancelled has no grace', () => {
    expect(accessState({ status: 'suspended', currentPeriodEnd: at(100) }, 14, now)).toMatchObject({ state: 'suspended', readOnly: true });
    expect(accessState({ status: 'cancelled', currentPeriodEnd: at(-1) }, 14, now)).toMatchObject({ state: 'read_only', readOnly: true });
    expect(accessState({ status: 'cancelled', currentPeriodEnd: at(3) }, 14, now)).toMatchObject({ state: 'active', readOnly: false });
  });
});

describe('billing and operator console', () => {
  let app: INestApplication;
  let owner: Client; // OWNER connection: plays the role of the operator's CLI / DBA
  const http = () => request(app.getHttpServer());

  const adminEmail = `op-${Date.now()}@example.com`;
  const adminPassword = 'Operator-Password-2026';
  const secret = newTotpSecret();
  let adminId: string;

  const setEnd = (shopId: string, days: number) =>
    owner.query(`UPDATE shop_subscriptions SET current_period_end = now() + make_interval(days => $2) WHERE shop_id = $1`, [shopId, days]);
  const loginAdmin = (code: string, password = adminPassword) => http().post('/api/v1/admin/login').send({ email: adminEmail, password, code });
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

  let adminAuth: { Authorization: string };

  beforeAll(async () => {
    app = await createApp();
    owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
    await owner.connect();
    adminId = uuidv7();
    const crypto = app.get(CryptoService, { strict: false });
    await owner.query(`INSERT INTO platform_admins (id, email, name, password_hash, totp_secret) VALUES ($1,$2,'Test Operator',$3,$4)`, [
      adminId, adminEmail, await argon2.hash(adminPassword, { type: argon2.argon2id }), crypto.encrypt(secret),
    ]);
    const res = await loginAdmin(totpAt(secret, totpStep())).expect(200);
    adminAuth = bearer(res.body.accessToken);
  });
  afterAll(async () => {
    await owner.end();
    await app.close();
  });

  describe('shop side', () => {
    it('a new shop starts a trial and sees it in /auth/me and /billing', async () => {
      const shop = await registerShop(app, 'Trial Shop');
      const me = await http().get('/api/v1/auth/me').set(shop.auth).expect(200);
      expect(me.body.subscription).toMatchObject({ status: 'trial', state: 'trial', readOnly: false });
      expect(me.body.subscription.daysLeft).toBeGreaterThan(25);
      const billing = await http().get('/api/v1/billing').set(shop.auth).expect(200);
      expect(billing.body.plans.map((p: { code: string }) => p.code)).toEqual(['monthly', 'annual']);
      expect(billing.body.invoices).toEqual([]);
    });

    it('only the owner can open the billing page', async () => {
      const shop = await registerShop(app);
      const tech = await http().post('/api/v1/users').set(shop.auth).send({ name: 'Tech Nician', email: uniqueEmail('t'), password: PASSWORD, role: 'technician' }).expect(201);
      expect(tech.body.id).toBeDefined();
      const login = await http().post('/api/v1/auth/login').send({ email: tech.body.email, password: PASSWORD }).expect(200);
      await http().get('/api/v1/billing').set({ Authorization: `Bearer ${login.body.accessToken}` }).expect(403);
      await http().get('/api/v1/billing').set(shop.auth).expect(200);
    });

    it('grace period keeps full access; read-only blocks changes but not reading, billing, or signing in/out', async () => {
      const shop = await registerShop(app, 'Late Shop');
      const create = () => http().post('/api/v1/customers').set(shop.auth).send({ name: 'Client Un', phone: uniquePhone() });

      await setEnd(shop.shopId, -3); // ended 3 days ago: inside the 14-day grace
      await create().expect(201);
      expect((await http().get('/api/v1/auth/me').set(shop.auth)).body.subscription.state).toBe('past_due');

      await setEnd(shop.shopId, -20); // grace over
      const blocked = await create().expect(402);
      expect(blocked.body).toMatchObject({ code: 'subscription_inactive', state: 'read_only' });
      await http().get('/api/v1/customers').set(shop.auth).expect(200); // viewing still works
      await http().get('/api/v1/billing').set(shop.auth).expect(200); // the owner can always reach the payment page
      await http().post('/api/v1/auth/change-password').set(shop.auth).send({ currentPassword: PASSWORD, newPassword: 'another-long-password' }).expect(200);
      await http().post('/api/v1/auth/login').send({ email: shop.email, password: 'another-long-password' }).expect(200);
    });

    it('the public tracking page keeps working for a read-only shop', async () => {
      const shop = await registerShop(app, 'Read Only Public');
      const cust = await http().post('/api/v1/customers').set(shop.auth).send({ name: 'Client Deux', phone: uniquePhone() }).expect(201);
      const t = await http().post('/api/v1/tickets').set(shop.auth).send({
        customerId: cust.body.id, device: { brand: 'Apple', model: 'iPhone 12' }, problem: 'Screen cracked badly',
      }).expect(201);
      const token = (await db(app).withTenant(shop.shopId, (c) => c.query('SELECT public_token FROM tickets WHERE id = $1', [t.body.id]))).rows[0].public_token;
      await setEnd(shop.shopId, -60);
      await http().get(`/api/v1/public/tickets/${token}`).expect(200);
    });

    it('a shop can never change its own subscription or invoices, even with a valid session', async () => {
      const shop = await registerShop(app);
      await expect(db(app).withTenant(shop.shopId, (c) => c.query(`UPDATE shop_subscriptions SET current_period_end = now() + interval '10 years'`))).rejects.toThrow(/permission denied/);
      await expect(db(app).withTenant(shop.shopId, (c) => c.query(`INSERT INTO invoices (id, shop_id, number, plan_code, period_start, period_end, amount_millimes, method, paid_at) VALUES (gen_random_uuid(), $1, 'X', 'monthly', now(), now(), 0, 'cash', now())`, [shop.shopId]))).rejects.toThrow(/permission denied/);
      await expect(db(app).pool.query('SELECT * FROM platform_admins')).rejects.toThrow(/permission denied/);
    });
  });

  describe('operator login', () => {
    it('refuses a wrong password, a wrong code, and a replayed code', async () => {
      const code = totpAt(secret, totpStep() + 1); // valid (clock-drift window) and newer than the one used in beforeAll
      await loginAdmin(code, 'wrong-password-123').expect(401);
      await loginAdmin('000000').expect(401);
      await loginAdmin(code).expect(200);
      await loginAdmin(code).expect(401); // the same code cannot be used twice
    });

    it('keeps shop tokens and operator tokens apart', async () => {
      const shop = await registerShop(app);
      await http().get('/api/v1/admin/overview').set(shop.auth).expect(401);
      await http().get('/api/v1/admin/overview').expect(401);
      await http().get('/api/v1/customers').set(adminAuth).expect(401);
    });

    it('a disabled operator is locked out immediately, even with a live token', async () => {
      const id = uuidv7();
      const crypto = app.get(CryptoService, { strict: false });
      const sec = newTotpSecret();
      const email = `op2-${Date.now()}@example.com`;
      await owner.query(`INSERT INTO platform_admins (id, email, name, password_hash, totp_secret) VALUES ($1,$2,'Second',$3,$4)`, [id, email, await argon2.hash(adminPassword, { type: argon2.argon2id }), crypto.encrypt(sec)]);
      const res = await http().post('/api/v1/admin/login').send({ email, password: adminPassword, code: totpAt(sec, totpStep()) }).expect(200);
      await http().get('/api/v1/admin/overview').set(bearer(res.body.accessToken)).expect(200);
      await owner.query(`UPDATE platform_admins SET status = 'disabled' WHERE id = $1`, [id]);
      await http().get('/api/v1/admin/overview').set(bearer(res.body.accessToken)).expect(401);
    });
  });

  describe('operator actions', () => {
    it('lists shops and KPIs, and exposes NO customer or repair data', async () => {
      const shop = await registerShop(app, 'Visible Shop');
      const cust = await http().post('/api/v1/customers').set(shop.auth).send({ name: 'Secret Customer', phone: '+21699887766' }).expect(201);
      expect(cust.body.id).toBeDefined();
      const res = await http().get('/api/v1/admin/overview').set(adminAuth).expect(200);
      const mine = res.body.shops.find((s: { id: string }) => s.id === shop.shopId);
      expect(mine).toMatchObject({ name: 'Visible Shop', ownerEmail: shop.email, tickets30d: 0 });
      expect(mine.access.state).toBe('trial');
      expect(res.body.kpis.shops).toBeGreaterThan(0);
      const dump = JSON.stringify(res.body);
      expect(dump).not.toContain('Secret Customer');
      expect(dump).not.toContain('+21699887766');
    });

    it('gives usage metrics as aggregated counts only, operator-only', async () => {
      const shop = await registerShop(app, 'Metrics Shop');
      const cust = (await http().post('/api/v1/customers').set(shop.auth).send({ name: 'Hidden Person', phone: '+21698765432' }).expect(201)).body;
      await http().post('/api/v1/tickets').set(shop.auth).send({ customerId: cust.id, device: { brand: 'Oppo', model: 'A78' }, problem: 'Secret problem text' }).expect(201);

      await http().get('/api/v1/admin/metrics').set(shop.auth).expect(401);
      const res = await http().get('/api/v1/admin/metrics').set(adminAuth).expect(200);
      expect(res.body.weeks).toHaveLength(8);
      expect(res.body.weeks[7].tickets).toBeGreaterThan(0);
      expect(res.body.activated).toBeGreaterThan(0);
      expect(res.body.tickets_30d).toBeGreaterThan(0);
      const dump = JSON.stringify(res.body);
      for (const secret of ['Hidden Person', '+21698765432', 'Secret problem text', 'A78']) expect(dump).not.toContain(secret);
    });

    it('extends a trial, suspends and reactivates a shop', async () => {
      const shop = await registerShop(app, 'Suspend Me');
      const before = (await http().get('/api/v1/auth/me').set(shop.auth)).body.subscription.daysLeft;
      await http().post(`/api/v1/admin/shops/${shop.shopId}/extend`).set(adminAuth).send({ days: 10, note: 'pilot goodwill' }).expect(200);
      expect((await http().get('/api/v1/auth/me').set(shop.auth)).body.subscription.daysLeft).toBe(before + 10);

      await http().post(`/api/v1/admin/shops/${shop.shopId}/suspend`).set(adminAuth).send({ suspend: true, reason: 'abuse report' }).expect(200);
      expect((await http().get('/api/v1/auth/me').set(shop.auth)).body.subscription).toMatchObject({ state: 'suspended', readOnly: true });
      await http().post('/api/v1/customers').set(shop.auth).send({ name: 'Client', phone: uniquePhone() }).expect(402);

      await http().post(`/api/v1/admin/shops/${shop.shopId}/suspend`).set(adminAuth).send({ suspend: false }).expect(200);
      await http().post('/api/v1/customers').set(shop.auth).send({ name: 'Client', phone: uniquePhone() }).expect(201);
    });

    it('records a payment: invoice created, shop active again, period stacked, PDF downloadable, isolated per shop', async () => {
      const shop = await registerShop(app, 'Paying Shop');
      const other = await registerShop(app, 'Other Shop');
      await setEnd(shop.shopId, -30); // fully expired, read-only
      await http().post('/api/v1/customers').set(shop.auth).send({ name: 'Client', phone: uniquePhone() }).expect(402);

      const pay = await http().post(`/api/v1/admin/shops/${shop.shopId}/payments`).set(adminAuth).send({ plan: 'monthly', method: 'cash', reference: 'receipt 42' }).expect(201);
      expect(pay.body.invoiceId).toBeDefined();
      const me = (await http().get('/api/v1/auth/me').set(shop.auth)).body.subscription;
      expect(me).toMatchObject({ status: 'active', state: 'active', readOnly: false, planCode: 'monthly' });
      expect(me.daysLeft).toBeGreaterThanOrEqual(29); // a late renewal starts today: no lost time, no free time
      await http().post('/api/v1/customers').set(shop.auth).send({ name: 'Client', phone: uniquePhone() }).expect(201);

      // Paying again early stacks on top of the remaining time.
      await http().post(`/api/v1/admin/shops/${shop.shopId}/payments`).set(adminAuth).send({ plan: 'annual', method: 'transfer', amountMillimes: 450000 }).expect(201);
      expect((await http().get('/api/v1/auth/me').set(shop.auth)).body.subscription.daysLeft).toBeGreaterThanOrEqual(29 + 364);

      const billing = (await http().get('/api/v1/billing').set(shop.auth).expect(200)).body;
      expect(billing.invoices).toHaveLength(2);
      const inv = billing.invoices.find((i: { plan_code: string }) => i.plan_code === 'annual');
      expect(inv).toMatchObject({ amount_millimes: 450000, method: 'transfer' });
      expect(inv.number).toMatch(/^RD-\d{4}-\d{6}$/);

      const pdf = await http().get(`/api/v1/billing/invoices/${inv.id}/pdf`).set(shop.auth).buffer().parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (d: Buffer) => chunks.push(d));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');

      // Another shop can neither list nor download it.
      expect((await http().get('/api/v1/billing').set(other.auth)).body.invoices).toEqual([]);
      await http().get(`/api/v1/billing/invoices/${inv.id}/pdf`).set(other.auth).expect(404);
    });

    it('a payment never lifts a suspension by itself', async () => {
      const shop = await registerShop(app);
      await http().post(`/api/v1/admin/shops/${shop.shopId}/suspend`).set(adminAuth).send({ suspend: true, reason: 'dispute' }).expect(200);
      await http().post(`/api/v1/admin/shops/${shop.shopId}/payments`).set(adminAuth).send({ plan: 'monthly', method: 'cash' }).expect(201);
      expect((await http().get('/api/v1/auth/me').set(shop.auth)).body.subscription.state).toBe('suspended');
    });

    it('validates input and reports unknown shops/plans', async () => {
      const shop = await registerShop(app);
      await http().post(`/api/v1/admin/shops/${shop.shopId}/extend`).set(adminAuth).send({ days: 0 }).expect(400);
      await http().post(`/api/v1/admin/shops/${shop.shopId}/payments`).set(adminAuth).send({ plan: 'nope', method: 'cash' }).expect(404);
      await http().post(`/api/v1/admin/shops/${uuidv7()}/extend`).set(adminAuth).send({ days: 5 }).expect(404);
    });

    it('the operator chooses the trial length and the read-only delay per shop, and can change them later', async () => {
      // Per invitation: 10 days of trial, read-only the moment it ends
      const inv = await http().post('/api/v1/admin/invites').set(adminAuth).send({ note: 'Essai court', days: 7, trialDays: 10, graceDays: 0 }).expect(201);
      const list = (await http().get('/api/v1/admin/invites').set(adminAuth).expect(200)).body;
      expect(list.find((i: { id: string }) => i.id === inv.body.id)).toMatchObject({ trialDays: 10, graceDays: 0 });
      await http().post('/api/v1/admin/invites').set(adminAuth).send({ note: 'x', trialDays: 0 }).expect(400);
      await http().post('/api/v1/admin/invites').set(adminAuth).send({ note: 'x', graceDays: 91 }).expect(400);

      const shop = await registerShop(app, 'Terms Shop');
      // The shop is in open registration here: defaults apply (30 days, server grace)
      expect((await http().get('/api/v1/auth/me').set(shop.auth).expect(200)).body.subscription.daysLeft).toBeGreaterThan(25);

      // Modify: trial ends in 5 days, read-only immediately after
      await http().post(`/api/v1/admin/shops/${shop.shopId}/terms`).set(adminAuth).send({ trialDays: 5, graceDays: 0, note: 'accord' }).expect(200);
      let sub = (await http().get('/api/v1/auth/me').set(shop.auth).expect(200)).body.subscription;
      expect(sub.daysLeft).toBe(5);
      expect(sub.readOnly).toBe(false);

      // Trial over with grace 0: read-only right away (default grace would have kept full access for 14 days)
      await setEnd(shop.shopId, -1);
      sub = (await http().get('/api/v1/auth/me').set(shop.auth).expect(200)).body.subscription;
      expect(sub).toMatchObject({ state: 'read_only', readOnly: true });
      await http().post('/api/v1/customers').set(shop.auth).send({ name: 'Client', phone: uniquePhone() }).expect(402);

      // Back to the server default (empty): full access again during the grace period
      await http().post(`/api/v1/admin/shops/${shop.shopId}/terms`).set(adminAuth).send({ graceDays: null }).expect(200);
      expect((await http().get('/api/v1/auth/me').set(shop.auth).expect(200)).body.subscription.state).toBe('past_due');
      await http().post('/api/v1/customers').set(shop.auth).send({ name: 'Client', phone: uniquePhone() }).expect(201);

      // The end of the period only moves while the shop is on its trial; after a payment only the delay can change
      await http().post(`/api/v1/admin/shops/${shop.shopId}/payments`).set(adminAuth).send({ plan: 'monthly', method: 'cash' }).expect(201);
      await http().post(`/api/v1/admin/shops/${shop.shopId}/terms`).set(adminAuth).send({ trialDays: 3 }).expect(404);
      await http().post(`/api/v1/admin/shops/${shop.shopId}/terms`).set(adminAuth).send({ graceDays: 3 }).expect(200);
      const overview = (await http().get('/api/v1/admin/overview').set(adminAuth).expect(200)).body;
      expect(overview.shops.find((s: { id: string }) => s.id === shop.shopId).graceDays).toBe(3);

      // The shop itself cannot change it
      await http().post(`/api/v1/admin/shops/${shop.shopId}/terms`).set(shop.auth).send({ graceDays: 90 }).expect(401);
      await http().post(`/api/v1/admin/shops/${uuidv7()}/terms`).set(adminAuth).send({ graceDays: 1 }).expect(404);
    });

    it('creates and revokes invitations, and writes everything to the operator audit log', async () => {
      const inv = await http().post('/api/v1/admin/invites').set(adminAuth).send({ note: 'Atelier Test', days: 7 }).expect(201);
      expect(inv.body.code).toMatch(/^[0-9A-Z]{5}-[0-9A-Z]{5}-[0-9A-Z]{5}$/);
      const list = (await http().get('/api/v1/admin/invites').set(adminAuth).expect(200)).body;
      expect(list.find((i: { id: string }) => i.id === inv.body.id)).toMatchObject({ note: 'Atelier Test', status: 'unused' });
      expect(JSON.stringify(list)).not.toContain(inv.body.code); // only the hash is stored
      await http().post(`/api/v1/admin/invites/${inv.body.id}/revoke`).set(adminAuth).expect(200);
      await http().post(`/api/v1/admin/invites/${inv.body.id}/revoke`).set(adminAuth).expect(404);

      const audit = (await http().get('/api/v1/admin/audit').set(adminAuth).expect(200)).body as Array<{ action: string; admin: string }>;
      const actions = new Set(audit.map((a) => a.action));
      for (const a of ['admin.login', 'subscription.extended', 'subscription.suspended', 'payment.recorded', 'invite.created', 'invite.revoked']) expect(actions).toContain(a);
      expect(audit[0].admin).toBe('Test Operator');
    });
  });
});
