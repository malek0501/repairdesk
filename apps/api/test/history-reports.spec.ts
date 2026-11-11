import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, PASSWORD, registerShop, uniqueEmail, uniquePhone } from './helpers';

describe('repair history (search, dates, closed repairs) and technician performance', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  type Shop = Awaited<ReturnType<typeof registerShop>>;
  const customer = async (shop: Shop, name: string) =>
    (await http().post('/api/v1/customers').set(shop.auth).send({ name, phone: uniquePhone() }).expect(201)).body;
  const ticket = async (shop: Shop, customerId: string, brand: string, model: string, extra: Record<string, unknown> = {}) =>
    (await http().post('/api/v1/tickets').set(shop.auth).send({ customerId, device: { brand, model }, problem: 'Problem', ...extra }).expect(201)).body;
  const move = (shop: Shop | { auth: { Authorization: string } }, id: string, status: string) => http().post(`/api/v1/tickets/${id}/status`).set(shop.auth).send({ status });
  const toReady = async (who: { auth: { Authorization: string } }, id: string) => {
    for (const s of ['diagnosed', 'repairing', 'ready']) await move(who, id, s).expect(200);
  };
  const list = async (shop: Shop, qs: string) => (await http().get(`/api/v1/tickets?${qs}`).set(shop.auth).expect(200)).body as { items: Array<{ number: number; brand: string }>; nextCursor: string | null };
  const numbers = (r: { items: Array<{ number: number }> }) => r.items.map((i) => i.number).sort((a, b) => a - b);

  async function staff(shop: Shop, role: 'technician' | 'manager' | 'cashier', name: string) {
    const email = uniqueEmail(role);
    await http().post('/api/v1/users').set(shop.auth).send({ name, email, password: PASSWORD, role }).expect(201);
    const login = await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
    return { auth: { Authorization: `Bearer ${login.body.accessToken}` } };
  }

  describe('history', () => {
    it('finds closed repairs by scope, number, brand, customer, phone and keeps text safe', async () => {
      const shop = await registerShop(app, 'Historique');
      const karim = await customer(shop, 'Karim Trabelsi');
      const leila = await customer(shop, 'Leïla Mansour');
      const t1 = await ticket(shop, karim.id, 'Apple', 'iPhone 13');
      const t2 = await ticket(shop, leila.id, 'Samsung', 'Galaxy S22');
      const t3 = await ticket(shop, leila.id, 'Xiaomi', 'Redmi Note 12');
      await toReady(shop, t1.id);
      await move(shop, t1.id, 'picked_up').expect(200);
      await move(shop, t2.id, 'cancelled').expect(200);

      expect(numbers(await list(shop, 'scope=closed'))).toEqual([t1.number, t2.number]);
      expect(numbers(await list(shop, 'scope=open'))).toEqual([t3.number]);
      expect(numbers(await list(shop, ''))).toEqual([t1.number, t2.number, t3.number]);

      // number, with or without the "#"
      expect(numbers(await list(shop, `q=${t2.number}`))).toEqual([t2.number]);
      expect(numbers(await list(shop, `q=${encodeURIComponent('#' + t3.number)}`))).toEqual([t3.number]);
      // brand / model / customer / phone, partial and case-insensitive
      expect(numbers(await list(shop, 'q=samsu'))).toEqual([t2.number]);
      expect(numbers(await list(shop, 'q=iphone'))).toEqual([t1.number]);
      expect(numbers(await list(shop, 'q=apple%20iphone'))).toEqual([t1.number]);
      expect(numbers(await list(shop, 'q=trabelsi'))).toEqual([t1.number]);
      expect(numbers(await list(shop, `q=${encodeURIComponent(karim.phone.slice(-6))}`))).toEqual([t1.number]);
      // combined with a scope
      expect(numbers(await list(shop, 'scope=closed&q=galaxy'))).toEqual([t2.number]);
      expect(numbers(await list(shop, 'scope=open&q=galaxy'))).toEqual([]);
      // "%" and "_" are plain characters, not wildcards
      expect(numbers(await list(shop, 'q=%25'))).toEqual([]);
      expect(numbers(await list(shop, 'q=_'))).toEqual([]);
    });

    it('filters by drop-off date (inclusive), and rejects malformed dates', async () => {
      const shop = await registerShop(app, 'Dates');
      const c = await customer(shop, 'Client');
      const t = await ticket(shop, c.id, 'Apple', 'iPhone 11');
      const today = new Date().toISOString().slice(0, 10);
      const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

      expect(numbers(await list(shop, `from=${day(-1)}&to=${day(1)}`))).toEqual([t.number]);
      expect(numbers(await list(shop, `from=${today}&to=${today}`)).length).toBeLessThanOrEqual(1); // timezone: today or yesterday locally
      expect(numbers(await list(shop, `to=${day(-30)}`))).toEqual([]);
      expect(numbers(await list(shop, `from=${day(30)}`))).toEqual([]);
      await http().get('/api/v1/tickets?from=yesterday').set(shop.auth).expect(400);
    });

    it('pages through the history with a cursor, and each shop only sees its own repairs', async () => {
      const shop = await registerShop(app, 'Pages');
      const other = await registerShop(app, 'Other');
      const c = await customer(shop, 'Client');
      for (let i = 0; i < 5; i++) await ticket(shop, c.id, 'Apple', `iPhone ${i}`);
      const oc = await customer(other, 'Autre');
      await ticket(other, oc.id, 'Apple', 'iPhone secret');

      const seen: number[] = [];
      let cursor: string | null = null;
      for (let guard = 0; guard < 10; guard++) {
        const page: { items: Array<{ number: number }>; nextCursor: string | null } = await list(shop, `limit=2${cursor ? `&cursor=${cursor}` : ''}`);
        seen.push(...page.items.map((i) => i.number));
        cursor = page.nextCursor;
        if (!cursor) break;
      }
      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5);
      expect(numbers(await list(shop, 'q=secret'))).toEqual([]);
    });
  });

  describe('technician performance', () => {
    it('credits each repair to the person who finished it, with revenue and time', async () => {
      const shop = await registerShop(app, 'Rendement');
      const tech = await staff(shop, 'technician', 'Youssef Technicien');
      const c = await customer(shop, 'Client');
      const a = await ticket(shop, c.id, 'Apple', 'iPhone A', { estimateAmount: 50000 });
      const b = await ticket(shop, c.id, 'Apple', 'iPhone B', { estimateAmount: 30000 });
      const d = await ticket(shop, c.id, 'Apple', 'iPhone C', { estimateAmount: 20000 });
      await toReady(tech, a.id);
      await toReady(tech, b.id);
      await toReady(shop, d.id); // finished by the owner
      await http().patch(`/api/v1/tickets/${b.id}`).set(shop.auth).send({ finalAmount: 35000 }).expect(200); // final price wins over the estimate

      const res = (await http().get('/api/v1/reports/technicians').set(shop.auth).expect(200)).body;
      const by = (name: string) => res.people.find((p: { name: string }) => p.name === name);
      expect(by('Youssef Technicien')).toMatchObject({ role: 'technician', completed: 2, diagnosed: 2, revenue: 85000, active: true });
      expect(by('Test Owner')).toMatchObject({ completed: 1, diagnosed: 1, revenue: 20000 });
      expect(by('Youssef Technicien').avgHours).toBeGreaterThanOrEqual(0);
      expect(res.totals).toMatchObject({ completed: 3, diagnosed: 3, revenue: 105000 });
      expect(res.people[0].name).toBe('Youssef Technicien'); // most repairs first
      expect(res.to >= res.from).toBe(true);
    });

    it('a repair that goes back to the bench is credited once, to who finished it last', async () => {
      const shop = await registerShop(app, 'Retour');
      const tech = await staff(shop, 'technician', 'Sami Technicien');
      const c = await customer(shop, 'Client');
      const t = await ticket(shop, c.id, 'Apple', 'iPhone R');
      await toReady(shop, t.id);
      await move(shop, t.id, 'repairing').expect(200); // customer came back
      await move(tech, t.id, 'ready').expect(200);
      const res = (await http().get('/api/v1/reports/technicians').set(shop.auth).expect(200)).body;
      expect(res.totals.completed).toBe(1);
      expect(res.people.find((p: { name: string }) => p.name === 'Sami Technicien').completed).toBe(1);
      expect(res.people.find((p: { name: string }) => p.name === 'Test Owner').completed).toBe(0);
    });

    it('respects the period', async () => {
      const shop = await registerShop(app, 'Periode');
      const c = await customer(shop, 'Client');
      const t = await ticket(shop, c.id, 'Apple', 'iPhone P');
      await toReady(shop, t.id);
      const past = (await http().get('/api/v1/reports/technicians?from=2020-01-01&to=2020-01-31').set(shop.auth).expect(200)).body;
      expect(past.totals.completed).toBe(0);
      const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
      const now = (await http().get(`/api/v1/reports/technicians?from=${day(-1)}&to=${day(1)}`).set(shop.auth).expect(200)).body;
      expect(now.totals.completed).toBe(1);
      await http().get('/api/v1/reports/technicians?from=2026-05-02&to=2026-05-01').set(shop.auth).expect(400);
      await http().get('/api/v1/reports/technicians?from=2020-01-01&to=2023-01-01').set(shop.auth).expect(400);
    });

    it('is for the owner and managers only, and never crosses shops', async () => {
      const shop = await registerShop(app, 'Droits');
      const manager = await staff(shop, 'manager', 'Maya Manager');
      const tech = await staff(shop, 'technician', 'Tom Tech');
      const cashier = await staff(shop, 'cashier', 'Cora Caisse');
      await http().get('/api/v1/reports/technicians').set(manager.auth).expect(200);
      await http().get('/api/v1/reports/technicians').set(tech.auth).expect(403);
      await http().get('/api/v1/reports/technicians').set(cashier.auth).expect(403);
      await http().get('/api/v1/reports/technicians').expect(401);

      const other = await registerShop(app, 'Autre');
      const names = (await http().get('/api/v1/reports/technicians').set(other.auth).expect(200)).body.people.map((p: { name: string }) => p.name);
      expect(names).toEqual(['Test Owner']);
    });
  });
});
