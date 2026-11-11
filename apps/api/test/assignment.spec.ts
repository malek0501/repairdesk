import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, PASSWORD, registerShop, uniqueEmail, uniquePhone } from './helpers';

describe('technician assignment (automatic by default for technicians)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  type Shop = Awaited<ReturnType<typeof registerShop>>;
  type Who = { id: string; auth: { Authorization: string } };

  async function staff(shop: Shop, role: 'technician' | 'manager' | 'cashier', name: string): Promise<Who> {
    const email = uniqueEmail(role);
    const created = await http().post('/api/v1/users').set(shop.auth).send({ name, email, password: PASSWORD, role }).expect(201);
    const login = await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
    return { id: created.body.id, auth: { Authorization: `Bearer ${login.body.accessToken}` } };
  }
  const customer = async (shop: Shop | Who) => (await http().post('/api/v1/customers').set(shop.auth).send({ name: 'Client', phone: uniquePhone() }).expect(201)).body;
  const ticket = async (by: Shop | Who, customerId: string, extra: Record<string, unknown> = {}) =>
    (await http().post('/api/v1/tickets').set(by.auth).send({ customerId, device: { brand: 'Apple', model: 'iPhone' }, problem: 'Problem', ...extra }).expect(201)).body;
  const events = (t: { events: Array<{ type: string; note: string | null; actor_name: string | null }> }, type: string) => t.events.filter((e) => e.type === type);

  it('a technician who registers a repair is assigned to it, and the history says so', async () => {
    const shop = await registerShop(app, 'Tech Shop');
    const tech = await staff(shop, 'technician', 'Youssef Technicien');
    const t = await ticket(tech, (await customer(tech)).id);
    expect(t.assigned_to).toBe(tech.id);
    expect(t.assigned_name).toBe('Youssef Technicien');
    expect(events(t, 'assigned')).toEqual([expect.objectContaining({ note: 'Youssef Technicien', actor_name: 'Youssef Technicien' })]);
  });

  it('the owner or manager is NOT assigned by default; an explicit choice always wins', async () => {
    const shop = await registerShop(app, 'Owner Shop');
    const tech = await staff(shop, 'technician', 'Sami Technicien');
    const c = await customer(shop);
    const plain = await ticket(shop, c.id);
    expect(plain.assigned_to).toBeNull();
    expect(plain.assigned_name).toBeNull();
    expect(events(plain, 'assigned')).toHaveLength(0);

    const chosen = await ticket(shop, c.id, { assignedTo: tech.id });
    expect(chosen.assigned_to).toBe(tech.id);
    // a technician choosing someone else for a repair they register
    const other = await staff(shop, 'technician', 'Autre Technicien');
    const handed = await ticket(tech, c.id, { assignedTo: other.id });
    expect(handed.assigned_to).toBe(other.id);
    // someone outside the shop (or disabled) cannot be chosen
    await http().post('/api/v1/tickets').set(shop.auth).send({ customerId: c.id, device: { brand: 'A', model: 'B' }, problem: 'P', assignedTo: '018f0000-0000-7000-8000-000000000000' }).expect(400);
  });

  it('shops where the owner repairs too can switch on "assign to whoever registers it"', async () => {
    const shop = await registerShop(app, 'Owner Repairs');
    const manager = await staff(shop, 'manager', 'Maya Manager');
    const tech = await staff(shop, 'technician', 'Tom Tech');
    expect((await http().get('/api/v1/tickets/assignment-settings').set(shop.auth).expect(200)).body).toEqual({ autoCreator: false });

    // only the owner can change it
    await http().put('/api/v1/tickets/assignment-settings').set(manager.auth).send({ autoCreator: true }).expect(403);
    await http().put('/api/v1/tickets/assignment-settings').set(tech.auth).send({ autoCreator: true }).expect(403);
    await http().put('/api/v1/tickets/assignment-settings').set(shop.auth).send({ autoCreator: 'yes' }).expect(400);
    await http().put('/api/v1/tickets/assignment-settings').set(shop.auth).send({ autoCreator: true }).expect(200);
    expect((await http().get('/api/v1/tickets/assignment-settings').set(manager.auth).expect(200)).body).toEqual({ autoCreator: true });

    const c = await customer(shop);
    const mine = await ticket(shop, c.id);
    expect(mine.assigned_name).toBe('Test Owner');
    const hers = await ticket(manager, c.id);
    expect(hers.assigned_name).toBe('Maya Manager');

    await http().put('/api/v1/tickets/assignment-settings').set(shop.auth).send({ autoCreator: false }).expect(200);
    expect((await ticket(shop, c.id)).assigned_to).toBeNull();
  });

  it('a technician who works on an unassigned repair takes it; an assigned one is left alone', async () => {
    const shop = await registerShop(app, 'Take It');
    const tech = await staff(shop, 'technician', 'Takes Tech');
    const other = await staff(shop, 'technician', 'Owner Of It');
    const c = await customer(shop);
    const free = await ticket(shop, c.id);
    const owned = await ticket(shop, c.id, { assignedTo: other.id });

    const afterTake = (await http().post(`/api/v1/tickets/${free.id}/status`).set(tech.auth).send({ status: 'diagnosed' }).expect(200)).body;
    expect(afterTake.assigned_to).toBe(tech.id);
    expect(events(afterTake, 'assigned')).toHaveLength(1);
    // moving it again does not create more assignment events
    const again = (await http().post(`/api/v1/tickets/${free.id}/status`).set(tech.auth).send({ status: 'repairing' }).expect(200)).body;
    expect(events(again, 'assigned')).toHaveLength(1);

    const stays = (await http().post(`/api/v1/tickets/${owned.id}/status`).set(tech.auth).send({ status: 'diagnosed' }).expect(200)).body;
    expect(stays.assigned_to).toBe(other.id);
    expect(events(stays, 'assigned')).toHaveLength(1); // only the one written when the owner assigned it

    // the owner moving a free repair does not assign it to the owner (default setting)
    const free2 = await ticket(shop, c.id);
    expect((await http().post(`/api/v1/tickets/${free2.id}/status`).set(shop.auth).send({ status: 'diagnosed' }).expect(200)).body.assigned_to).toBeNull();
  });

  it('can be reassigned or unassigned by hand, and the history records who and to whom', async () => {
    const shop = await registerShop(app, 'Reassign');
    const a = await staff(shop, 'technician', 'Alice Tech');
    const b = await staff(shop, 'technician', 'Bob Tech');
    const c = await customer(shop);
    const t = await ticket(shop, c.id, { assignedTo: a.id });

    const moved = (await http().patch(`/api/v1/tickets/${t.id}`).set(shop.auth).send({ assignedTo: b.id }).expect(200)).body;
    expect(moved.assigned_name).toBe('Bob Tech');
    expect(events(moved, 'assigned').map((e) => e.note)).toEqual(['Alice Tech', 'Bob Tech']);
    expect(events(moved, 'updated')).toHaveLength(0); // only the assignment changed

    const freed = (await http().patch(`/api/v1/tickets/${t.id}`).set(shop.auth).send({ assignedTo: null }).expect(200)).body;
    expect(freed.assigned_to).toBeNull();
    expect(events(freed, 'assigned').map((e) => e.note)).toEqual(['Alice Tech', 'Bob Tech', '']);

    // a price change next to it still logs an update
    const both = (await http().patch(`/api/v1/tickets/${t.id}`).set(shop.auth).send({ assignedTo: a.id, finalAmount: 1000 }).expect(200)).body;
    expect(events(both, 'updated').map((e) => e.note)).toEqual(['finalAmount']);
  });

  it('lists the people a repair can be assigned to: active owner, managers and technicians only', async () => {
    const shop = await registerShop(app, 'Assignees');
    await staff(shop, 'manager', 'Maya Manager');
    const tech = await staff(shop, 'technician', 'Tom Tech');
    const cashier = await staff(shop, 'cashier', 'Cora Caisse');
    const list = (await http().get('/api/v1/tickets/assignees').set(shop.auth).expect(200)).body as Array<{ name: string; role: string }>;
    expect(list.map((p) => p.name)).toEqual(['Maya Manager', 'Test Owner', 'Tom Tech']);
    await http().get('/api/v1/tickets/assignees').set(tech.auth).expect(200);
    await http().get('/api/v1/tickets/assignees').set(cashier.auth).expect(403);

    const other = await registerShop(app, 'Elsewhere');
    expect((await http().get('/api/v1/tickets/assignees').set(other.auth).expect(200)).body.map((p: { name: string }) => p.name)).toEqual(['Test Owner']);
  });

  it('performance credits the assigned technician, even when the owner presses the buttons', async () => {
    const shop = await registerShop(app, 'Credit');
    const tech = await staff(shop, 'technician', 'Credited Tech');
    const c = await customer(shop);
    const t = await ticket(shop, c.id, { assignedTo: tech.id, estimateAmount: 40000 });
    for (const s of ['diagnosed', 'repairing', 'ready']) await http().post(`/api/v1/tickets/${t.id}/status`).set(shop.auth).send({ status: s }).expect(200);
    const res = (await http().get('/api/v1/reports/technicians').set(shop.auth).expect(200)).body;
    const by = (n: string) => res.people.find((p: { name: string }) => p.name === n);
    expect(by('Credited Tech')).toMatchObject({ completed: 1, diagnosed: 1, revenue: 40000 });
    expect(by('Test Owner')).toMatchObject({ completed: 0, diagnosed: 0, revenue: 0 });
  });
});
