import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { v7 as uuidv7 } from 'uuid';
import { createApp, db, registerShop, uniquePhone } from './helpers';

describe('tenant isolation', () => {
  let app: INestApplication;
  let a: Awaited<ReturnType<typeof registerShop>>;
  let b: Awaited<ReturnType<typeof registerShop>>;
  let customerA: { id: string; phone: string };
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
    a = await registerShop(app, 'Shop A');
    b = await registerShop(app, 'Shop B');
    customerA = (await http().post('/api/v1/customers').set(a.auth).send({ name: 'Alice', phone: uniquePhone() }).expect(201)).body;
  });
  afterAll(() => app.close());

  describe('over HTTP', () => {
    it("shop B cannot read shop A's customer", async () => {
      await http().get(`/api/v1/customers/${customerA.id}`).set(b.auth).expect(404);
    });

    it("shop B's list does not include shop A's customers", async () => {
      const res = await http().get('/api/v1/customers').set(b.auth).expect(200);
      expect(res.body.items.find((c: { id: string }) => c.id === customerA.id)).toBeUndefined();
    });

    it("shop B cannot update or delete shop A's customer", async () => {
      await http().patch(`/api/v1/customers/${customerA.id}`).set(b.auth).send({ name: 'Hacked' }).expect(404);
      await http().delete(`/api/v1/customers/${customerA.id}`).set(b.auth).expect(404);
      const still = await http().get(`/api/v1/customers/${customerA.id}`).set(a.auth).expect(200);
      expect(still.body.name).toBe('Alice');
    });

    it('two shops may use the same customer phone number', async () => {
      const phone = uniquePhone();
      await http().post('/api/v1/customers').set(a.auth).send({ name: 'X', phone }).expect(201);
      await http().post('/api/v1/customers').set(b.auth).send({ name: 'X', phone }).expect(201);
      await http().post('/api/v1/customers').set(a.auth).send({ name: 'X again', phone }).expect(409);
    });

    it("shop B cannot list shop A's staff", async () => {
      const res = await http().get('/api/v1/users').set(b.auth).expect(200);
      expect(res.body.every((u: { id: string }) => u.id !== a.userId)).toBe(true);
    });
  });

  // These bypass the application layer completely to prove the DATABASE enforces isolation,
  // i.e. even a buggy query with no WHERE shop_id clause cannot leak rows.
  describe('at the database level (RLS)', () => {
    it('a tenant sees only its own rows even with an unfiltered SELECT', async () => {
      const rows = await db(app).withTenant(b.shopId, async (c) => (await c.query('SELECT shop_id FROM customers')).rows);
      expect(rows.every((r) => r.shop_id === b.shopId)).toBe(true);
      expect(rows.length).toBeGreaterThan(0);
    });

    it('fails closed: with no tenant set, nothing is visible', async () => {
      const { rows } = await db(app).pool.query('SELECT * FROM customers');
      expect(rows).toHaveLength(0);
      const shops = await db(app).pool.query('SELECT * FROM shops');
      expect(shops.rows).toHaveLength(0);
    });

    it("cannot insert a row into another tenant's shop_id", async () => {
      await expect(
        db(app).withTenant(b.shopId, (c) =>
          c.query('INSERT INTO customers (id, shop_id, name, phone) VALUES ($1,$2,$3,$4)', [uuidv7(), a.shopId, 'Evil', uniquePhone()]),
        ),
      ).rejects.toThrow(/row-level security/);
    });

    it("cannot update another tenant's rows (silently affects 0 rows)", async () => {
      const res = await db(app).withTenant(b.shopId, (c) => c.query("UPDATE customers SET name = 'Hacked' WHERE id = $1", [customerA.id]));
      expect(res.rowCount).toBe(0);
    });

    it('the app role cannot delete audit rows or hard-delete customers', async () => {
      await expect(db(app).withTenant(a.shopId, (c) => c.query('DELETE FROM audit_log'))).rejects.toThrow(/permission denied/);
      await expect(db(app).withTenant(a.shopId, (c) => c.query('DELETE FROM customers'))).rejects.toThrow(/permission denied/);
    });

    it('tenant context does not leak between pooled connections', async () => {
      await db(app).withTenant(a.shopId, async (c) => c.query('SELECT 1'));
      const { rows } = await db(app).pool.query("SELECT current_setting('app.shop_id', true) AS v");
      expect(rows[0].v ?? '').toBe('');
    });
  });
});
