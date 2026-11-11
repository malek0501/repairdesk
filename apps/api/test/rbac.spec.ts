import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, PASSWORD, registerShop, uniqueEmail, uniquePhone } from './helpers';

describe('role-based access control', () => {
  let app: INestApplication;
  let owner: Awaited<ReturnType<typeof registerShop>>;
  const http = () => request(app.getHttpServer());

  async function staff(role: 'manager' | 'technician' | 'cashier') {
    const email = uniqueEmail(role);
    await http().post('/api/v1/users').set(owner.auth).send({ name: `A ${role}`, email, password: PASSWORD, role }).expect(201);
    const login = await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
    return { Authorization: `Bearer ${login.body.accessToken}` };
  }

  beforeAll(async () => {
    app = await createApp();
    owner = await registerShop(app);
  });
  afterAll(() => app.close());

  it('technicians can read and register customers (they take orders at the counter) but not edit or delete them', async () => {
    const tech = await staff('technician');
    await http().get('/api/v1/customers').set(tech).expect(200);
    const created = await http().post('/api/v1/customers').set(tech).send({ name: 'N', phone: uniquePhone() }).expect(201);
    await http().patch(`/api/v1/customers/${created.body.id}`).set(tech).send({ name: 'Changed' }).expect(403);
    await http().delete(`/api/v1/customers/${created.body.id}`).set(tech).expect(403);
  });

  it('cashiers can write customers but cannot manage users', async () => {
    const cashier = await staff('cashier');
    await http().post('/api/v1/customers').set(cashier).send({ name: 'N', phone: uniquePhone() }).expect(201);
    await http().get('/api/v1/users').set(cashier).expect(403);
  });

  it('only owners manage users, and nobody can mint a second owner', async () => {
    const manager = await staff('manager');
    await http().get('/api/v1/users').set(manager).expect(403);
    await http()
      .post('/api/v1/users')
      .set(owner.auth)
      .send({ name: 'Boss 2', email: uniqueEmail(), password: PASSWORD, role: 'owner' })
      .expect(400);
  });

  it('paginates with a cursor', async () => {
    const s = await registerShop(app);
    for (let i = 0; i < 5; i++) {
      await http().post('/api/v1/customers').set(s.auth).send({ name: `C${i}`, phone: uniquePhone() }).expect(201);
    }
    const p1 = await http().get('/api/v1/customers?limit=2').set(s.auth).expect(200);
    expect(p1.body.items).toHaveLength(2);
    const p2 = await http().get(`/api/v1/customers?limit=2&cursor=${p1.body.nextCursor}`).set(s.auth).expect(200);
    expect(p2.body.items).toHaveLength(2);
    expect(p2.body.items[0].id).not.toBe(p1.body.items[0].id);
    const p3 = await http().get(`/api/v1/customers?limit=2&cursor=${p2.body.nextCursor}`).set(s.auth).expect(200);
    expect(p3.body.items).toHaveLength(1);
    expect(p3.body.nextCursor).toBeNull();
  });
});
