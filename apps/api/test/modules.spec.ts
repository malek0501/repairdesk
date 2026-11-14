import { INestApplication } from '@nestjs/common';
import sharp from 'sharp';
import request from 'supertest';
import { createApp, PASSWORD, registerShop, uniqueEmail, uniquePhone } from './helpers';

/** Optional modules: stock & parts, margins, work timer, public page & reviews, AI assistant (off without a key). */
describe('optional modules', () => {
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

  async function staff(shop: Shop, role: 'technician' | 'manager'): Promise<Who> {
    const email = uniqueEmail(role);
    const created = await http().post('/api/v1/users').set(shop.auth).send({ name: `${role} test`, email, password: PASSWORD, role }).expect(201);
    const login = await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
    return { id: created.body.id, auth: { Authorization: `Bearer ${login.body.accessToken}` } };
  }
  async function ticket(by: { auth: { Authorization: string } }, extra: Record<string, unknown> = {}) {
    const cust = (await http().post('/api/v1/customers').set(by.auth).send({ name: 'Client', phone: uniquePhone() }).expect(201)).body;
    return (await http().post('/api/v1/tickets').set(by.auth).send({ customerId: cust.id, device: { brand: 'Apple', model: 'iPhone 11' }, problem: 'Écran cassé', ...extra }).expect(201)).body;
  }
  const moveTo = async (by: { auth: { Authorization: string } }, id: string, ...statuses: string[]) => {
    for (const status of statuses) await http().post(`/api/v1/tickets/${id}/status`).set(by.auth).send({ status }).expect(200);
  };
  const part = (shop: Shop, body: Record<string, unknown>) => http().post('/api/v1/parts').set(shop.auth).send({ name: 'Écran iPhone 11', costPrice: 65000, minStock: 1, ...body });

  describe('modules switch', () => {
    it('everything is off by default; only the owner switches; one module at a time keeps the others', async () => {
      const shop = await registerShop(app, 'Modules Shop');
      expect((await http().get('/api/v1/tickets/modules').set(shop.auth).expect(200)).body).toEqual({ stock: false, timer: false, publicPage: false, ai: false, orders: false });
      await http().get('/api/v1/parts').set(shop.auth).expect(403);

      const tech = await staff(shop, 'technician');
      await http().put('/api/v1/tickets/modules').set(tech.auth).send({ stock: true }).expect(403);
      await http().put('/api/v1/tickets/modules').set(shop.auth).send({ stock: true }).expect(200);
      await http().put('/api/v1/tickets/modules').set(shop.auth).send({ timer: true }).expect(200);
      expect((await http().get('/api/v1/tickets/modules').set(tech.auth).expect(200)).body).toEqual({ stock: true, timer: true, publicPage: false, ai: false, orders: false });
    });
  });

  describe('stock', () => {
    it('takes parts from stock on a repair, waits when out of stock, gives back when removed; history explains every change', async () => {
      const shop = await registerShop(app, 'Stock Shop');
      await http().put('/api/v1/tickets/modules').set(shop.auth).send({ stock: true }).expect(200);
      const p = (await part(shop, { stock: 1 }).expect(201)).body;
      expect(p).toMatchObject({ stock: 1, cost_price: 65000, low: true, waiting: 0 });

      const t1 = await ticket(shop);
      const afterUse = (await http().post(`/api/v1/tickets/${t1.id}/parts`).set(shop.auth).send({ partId: p.id }).expect(201)).body;
      expect(afterUse).toEqual([expect.objectContaining({ status: 'used', quantity: 1, unit_cost: 65000 })]);
      expect((await http().get(`/api/v1/parts/${p.id}`).set(shop.auth).expect(200)).body.stock).toBe(0);

      // Out of stock: the second repair waits for the part
      const t2 = await ticket(shop);
      const waiting = (await http().post(`/api/v1/tickets/${t2.id}/parts`).set(shop.auth).send({ partId: p.id }).expect(201)).body;
      expect(waiting[0].status).toBe('waiting');
      expect((await http().get(`/api/v1/parts/${p.id}`).set(shop.auth).expect(200)).body.waiting).toBe(1);
      await http().post(`/api/v1/tickets/${t2.id}/parts/${waiting[0].id}/use`).set(shop.auth).expect(409); // still none in stock

      // Stock received, then the awaited part is taken
      await http().post(`/api/v1/parts/${p.id}/moves`).set(shop.auth).send({ delta: 3, reason: 'purchase' }).expect(201);
      const used = (await http().post(`/api/v1/tickets/${t2.id}/parts/${waiting[0].id}/use`).set(shop.auth).expect(200)).body;
      expect(used[0].status).toBe('used');
      expect((await http().get(`/api/v1/parts/${p.id}`).set(shop.auth).expect(200)).body.stock).toBe(2);

      // Removing a used part puts it back
      await http().delete(`/api/v1/tickets/${t1.id}/parts/${afterUse[0].id}`).set(shop.auth).expect(200);
      expect((await http().get(`/api/v1/parts/${p.id}`).set(shop.auth).expect(200)).body.stock).toBe(3);

      const moves = (await http().get(`/api/v1/parts/${p.id}/moves`).set(shop.auth).expect(200)).body;
      expect(moves.map((m: { reason: string }) => m.reason).sort()).toEqual(['initial', 'purchase', 'unused', 'used', 'used'].sort());
      await http().post(`/api/v1/parts/${p.id}/moves`).set(shop.auth).send({ delta: -10, reason: 'adjust' }).expect(409); // never below zero

      // The repair page shows it in the history
      const detail = (await http().get(`/api/v1/tickets/${t2.id}`).set(shop.auth).expect(200)).body;
      expect(detail.events.map((e: { type: string }) => e.type)).toEqual(expect.arrayContaining(['part_waiting', 'part_used']));
    });

    it('technicians use parts but never see purchase prices; they cannot edit the catalog', async () => {
      const shop = await registerShop(app, 'Stock Roles');
      await http().put('/api/v1/tickets/modules').set(shop.auth).send({ stock: true }).expect(200);
      const p = (await part(shop, { stock: 5, supplierPhone: '+21620000000' }).expect(201)).body;
      const tech = await staff(shop, 'technician');

      const list = (await http().get('/api/v1/parts').set(tech.auth).expect(200)).body;
      expect(list[0]).toMatchObject({ id: p.id, cost_price: null, supplier_phone: null });
      await part(shop, {}).set(tech.auth).expect(403);
      await http().get('/api/v1/parts/shopping-list').set(tech.auth).expect(403);

      const t = await ticket(tech);
      const added = (await http().post(`/api/v1/tickets/${t.id}/parts`).set(tech.auth).send({ partId: p.id, quantity: 2 }).expect(201)).body;
      expect(added[0].unit_cost).toBeNull();
      expect((await http().get(`/api/v1/tickets/${t.id}`).set(tech.auth).expect(200)).body.parts_cost).toBeNull();
      expect((await http().get(`/api/v1/tickets/${t.id}`).set(shop.auth).expect(200)).body.parts_cost).toBe(130000);
    });

    it('imports a starting stock and builds a shopping list grouped by supplier', async () => {
      const shop = await registerShop(app, 'Stock Import');
      await http().put('/api/v1/tickets/modules').set(shop.auth).send({ stock: true }).expect(200);
      const parts = Array.from({ length: 20 }, (_, i) => ({ name: `Pièce ${i}`, costPrice: 1000 * i, minStock: 2, stock: i % 4, supplier: i % 2 ? 'Fournisseur A' : 'Fournisseur B' }));
      expect((await http().post('/api/v1/parts/import').set(shop.auth).send({ parts }).expect(201)).body).toEqual({ imported: 20 });
      expect((await http().get('/api/v1/parts').set(shop.auth).expect(200)).body).toHaveLength(20);
      expect((await http().get('/api/v1/parts?low=1').set(shop.auth).expect(200)).body.every((p: { low: boolean }) => p.low)).toBe(true);

      const list = (await http().get('/api/v1/parts/shopping-list').set(shop.auth).expect(200)).body;
      expect(list.map((g: { supplier: string }) => g.supplier).sort()).toEqual(['Fournisseur A', 'Fournisseur B']);
      for (const g of list) for (const item of g.items) expect(item.toOrder).toBeGreaterThan(0);
    });

    it('changing one field of a part keeps the others (archiving does not wipe prices)', async () => {
      const shop = await registerShop(app, 'Stock Edit');
      await http().put('/api/v1/tickets/modules').set(shop.auth).send({ stock: true }).expect(200);
      const p = (await part(shop, { stock: 3, sellPrice: 120000, supplier: 'Fournisseur A', minStock: 2 }).expect(201)).body;
      const renamed = (await http().patch(`/api/v1/parts/${p.id}`).set(shop.auth).send({ name: 'Écran iPhone 11 (OLED)' }).expect(200)).body;
      expect(renamed).toMatchObject({ name: 'Écran iPhone 11 (OLED)', cost_price: 65000, sell_price: 120000, supplier: 'Fournisseur A', min_stock: 2 });
      const archived = (await http().patch(`/api/v1/parts/${p.id}`).set(shop.auth).send({ archived: true }).expect(200)).body;
      expect(archived).toMatchObject({ archived: true, cost_price: 65000, sell_price: 120000, supplier: 'Fournisseur A', min_stock: 2, stock: 3 });
    });

    it('keeps each shop’s parts to itself', async () => {
      const a = await registerShop(app, 'Stock A');
      const b = await registerShop(app, 'Stock B');
      for (const s of [a, b]) await http().put('/api/v1/tickets/modules').set(s.auth).send({ stock: true }).expect(200);
      const p = (await part(a, { name: 'Secret part A', stock: 2 }).expect(201)).body;
      expect((await http().get('/api/v1/parts').set(b.auth).expect(200)).body).toEqual([]);
      await http().get(`/api/v1/parts/${p.id}`).set(b.auth).expect(404);
      await http().post(`/api/v1/parts/${p.id}/moves`).set(b.auth).send({ delta: 1, reason: 'purchase' }).expect(404);
      const tb = await ticket(b);
      await http().post(`/api/v1/tickets/${tb.id}/parts`).set(b.auth).send({ partId: p.id }).expect(404);
    });
  });

  describe('margins and assisted quote', () => {
    it('reports price minus parts cost, by kind of repair, and flags repairs under the minimum margin', async () => {
      const shop = await registerShop(app, 'Margins Shop');
      await http().put('/api/v1/tickets/modules').set(shop.auth).send({ stock: true }).expect(200);
      await http().put('/api/v1/tickets/repair-settings').set(shop.auth).send({ minMarginPct: 50 }).expect(200);
      const p = (await part(shop, { stock: 5, costPrice: 80000 }).expect(201)).body;
      const t = await ticket(shop, { estimateAmount: 120000 });
      await http().post(`/api/v1/tickets/${t.id}/parts`).set(shop.auth).send({ partId: p.id }).expect(201);
      await moveTo(shop, t.id, 'diagnosed', 'repairing', 'ready');

      const m = (await http().get('/api/v1/reports/margins?days=7').set(shop.auth).expect(200)).body;
      expect(m.totals).toEqual({ repairs: 1, revenue: 120000, partsCost: 80000, margin: 40000 });
      expect(m.byType[0]).toMatchObject({ kind: expect.stringMatching(/cran cass/i), repairs: 1, margin: 40000 });
      expect(m.lowMargin).toEqual([expect.objectContaining({ id: t.id, price: 120000, partsCost: 80000 })]);

      const tech = await staff(shop, 'technician');
      await http().get('/api/v1/reports/margins').set(tech.auth).expect(403);

      // The usual price for this model and issue comes from the finished repairs
      const hint = (await http().get('/api/v1/tickets/price-hint?model=iphone%2011&issue=%C3%89cran').set(shop.auth).expect(200)).body;
      expect(hint).toMatchObject({ count: 1, median: 120000, min: 120000, max: 120000 });
      expect((await http().get('/api/v1/tickets/price-hint?model=Galaxy').set(shop.auth).expect(200)).body.count).toBe(0);
    });
  });

  describe('work timer', () => {
    it('one running timer per person, stopped when the repair is ready, counted in the team report', async () => {
      const shop = await registerShop(app, 'Timer Shop');
      const t1 = await ticket(shop);
      await http().post(`/api/v1/tickets/${t1.id}/timer/start`).set(shop.auth).expect(403); // module off
      await http().put('/api/v1/tickets/modules').set(shop.auth).send({ timer: true }).expect(200);

      const started = (await http().post(`/api/v1/tickets/${t1.id}/timer/start`).set(shop.auth).expect(200)).body;
      expect(started.mySince).not.toBeNull();
      // Starting on another repair stops the first one
      const t2 = await ticket(shop);
      await http().post(`/api/v1/tickets/${t2.id}/timer/start`).set(shop.auth).expect(200);
      expect((await http().get(`/api/v1/tickets/${t1.id}/timer`).set(shop.auth).expect(200)).body.mySince).toBeNull();

      await moveTo(shop, t2.id, 'diagnosed', 'repairing', 'ready');
      expect((await http().get(`/api/v1/tickets/${t2.id}/timer`).set(shop.auth).expect(200)).body.running).toEqual([]);

      const report = (await http().get('/api/v1/reports/technicians?days=7').set(shop.auth).expect(200)).body;
      const me = report.people.find((p: { role: string }) => p.role === 'owner');
      expect(me).toHaveProperty('workedMinutes');
      expect(me).toHaveProperty('openNow');
    });
  });

  describe('public page and reviews', () => {
    it('shows the page only when switched on, takes one review per finished repair, shows it once approved', async () => {
      const shop = await registerShop(app, 'Public Shop');
      const slug = `atelier-${Date.now()}`;
      await http().get(`/api/v1/public/shops/${slug}`).expect(404);
      await http().put('/api/v1/shop/profile').set(shop.auth).send({ slug, hours: 'Lun-Sam 9h-19h', prices: [{ label: 'Écran iPhone 11', price: 120000 }] }).expect(200);
      await http().get(`/api/v1/public/shops/${slug}`).expect(404); // module still off
      await http().put('/api/v1/tickets/modules').set(shop.auth).send({ publicPage: true }).expect(200);

      const page = (await http().get(`/api/v1/public/shops/${slug}`).expect(200)).body;
      expect(page).toMatchObject({ name: 'Public Shop', reviewsCount: 0, profile: { hours: 'Lun-Sam 9h-19h' } });

      // Another shop cannot take the same address
      const other = await registerShop(app, 'Other Shop');
      await http().put('/api/v1/shop/profile').set(other.auth).send({ slug }).expect(409);

      const t = await ticket(shop);
      await http().post(`/api/v1/public/tickets/${t.public_token}/review`).send({ rating: 5, comment: 'Top' }).expect(409); // not finished
      await moveTo(shop, t.id, 'diagnosed', 'repairing', 'ready', 'picked_up');
      const status = (await http().get(`/api/v1/public/tickets/${t.public_token}`).expect(200)).body;
      expect(status).toMatchObject({ shop_slug: slug, can_review: true });

      await http().post(`/api/v1/public/tickets/${t.public_token}/review`).send({ rating: 5, comment: 'Rapide et pro' }).expect(201);
      await http().post(`/api/v1/public/tickets/${t.public_token}/review`).send({ rating: 1 }).expect(409); // only once
      expect((await http().get(`/api/v1/public/shops/${slug}`).expect(200)).body.reviews).toEqual([]); // not approved yet

      const reviews = (await http().get('/api/v1/shop/reviews').set(shop.auth).expect(200)).body;
      await http().patch(`/api/v1/shop/reviews/${reviews[0].id}`).set(shop.auth).send({ status: 'approved' }).expect(200);
      const after = (await http().get(`/api/v1/public/shops/${slug}`).expect(200)).body;
      expect(after).toMatchObject({ reviewsCount: 1, rating: 5, warrantyDays: 30, repairsDone: 1 });
      expect(after.reviews[0]).toEqual({ rating: 5, comment: 'Rapide et pro', month: expect.stringMatching(/^\d{4}-\d{2}$/) });
      expect(JSON.stringify(after)).not.toContain('Client'); // no customer data on the public page
    });
  });

  describe('shop page pictures', () => {
    it('keeps ONE photo per place: upload, show publicly, replace, delete; non-images refused', async () => {
      const shop = await registerShop(app, 'Photo Shop');
      const slug = `photos-${Date.now()}`;
      await http().put('/api/v1/tickets/modules').set(shop.auth).send({ publicPage: true }).expect(200);
      await http().put('/api/v1/shop/profile').set(shop.auth).send({ slug, template: 'vitrine', accent: 'emerald' }).expect(200);
      const jpeg = (color: string) => sharp({ create: { width: 2400, height: 1600, channels: 3, background: color } }).jpeg().toBuffer();

      await http().get(`/api/v1/public/shops/${slug}/images/hero`).expect(404); // nothing uploaded yet
      await http().put('/api/v1/shop/images/hero').set(shop.auth).set('Content-Type', 'text/plain').send('not an image').expect(400);
      await http().put('/api/v1/shop/images/nope').set(shop.auth).set('Content-Type', 'image/jpeg').send(await jpeg('#336699')).expect(404);

      const after = (await http().put('/api/v1/shop/images/hero').set(shop.auth).set('Content-Type', 'image/jpeg').send(await jpeg('#336699')).expect(200)).body;
      expect(after).toMatchObject({ template: 'vitrine', accent: 'emerald', heroImage: 'upload' });
      expect(after.uploads.hero).toEqual(expect.any(Number));
      const served = await http().get(`/api/v1/public/shops/${slug}/images/hero`).expect(200).buffer(true);
      expect(served.headers['content-type']).toBe('image/jpeg');
      const meta = await sharp(served.body).metadata();
      expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(1600); // resized by the server

      // Saving the page keeps the photo; uploading again replaces it (still one file)
      await http().put('/api/v1/shop/profile').set(shop.auth).send({ slug, heroImage: 'upload', template: 'lumiere' }).expect(200);
      const replaced = (await http().put('/api/v1/shop/images/hero').set(shop.auth).set('Content-Type', 'image/jpeg').send(await jpeg('#993333')).expect(200)).body;
      expect(replaced.uploads.hero).toBeGreaterThanOrEqual(after.uploads.hero);
      expect(replaced.template).toBe('lumiere');

      // Only the owner manages the pictures
      const email = uniqueEmail('manager');
      await http().post('/api/v1/users').set(shop.auth).send({ name: 'Manager', email, password: PASSWORD, role: 'manager' }).expect(201);
      const mgr = (await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200)).body;
      await http().delete('/api/v1/shop/images/hero').set({ Authorization: `Bearer ${mgr.accessToken}` }).expect(403);

      const removed = (await http().delete('/api/v1/shop/images/hero').set(shop.auth).expect(200)).body;
      expect(removed.heroImage).toBe('lamp');
      expect(removed.uploads.hero).toBeUndefined();
      await http().get(`/api/v1/public/shops/${slug}/images/hero`).expect(404);
    });
  });

  describe('AI assistant', () => {
    it('is off without a server key and never calls out; the module switch alone does not enable it', async () => {
      const shop = await registerShop(app, 'AI Shop');
      const t = await ticket(shop);
      expect((await http().get('/api/v1/ai/status').set(shop.auth).expect(200)).body).toMatchObject({ serverReady: false, enabled: false });
      await http().put('/api/v1/tickets/modules').set(shop.auth).send({ ai: true }).expect(200);
      await http().post(`/api/v1/ai/tickets/${t.id}/diagnose`).set(shop.auth).expect(503);
      await http().post(`/api/v1/ai/tickets/${t.id}/reply`).set(shop.auth).send({ message: 'Mon téléphone est prêt ?' }).expect(503);
    });
  });
});
