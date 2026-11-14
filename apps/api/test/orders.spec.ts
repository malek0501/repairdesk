import { INestApplication } from '@nestjs/common';
import sharp from 'sharp';
import request from 'supertest';
import { MailService } from '../src/mail/mail.service';
import { createApp, PASSWORD, registerShop, uniqueEmail } from './helpers';

/** Online orders from the shop's page: cash on delivery, stock taken on accept, given back on cancel / return. */
describe('online orders', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  type Shop = Awaited<ReturnType<typeof registerShop>>;
  let n = 0;
  /** A shop selling online: modules on, page address, delivery 7 TND (free from 200 TND), one product (120 TND, 3 in stock). */
  async function seller(name = 'Boutique En Ligne') {
    const shop = await registerShop(app, name);
    await http().put('/api/v1/tickets/modules').set(shop.auth).send({ stock: true, publicPage: true, orders: true }).expect(200);
    const slug = `vente-${Date.now()}-${n++}`;
    await http().put('/api/v1/shop/profile').set(shop.auth).send({ slug, whatsapp: '+21620000001' }).expect(200);
    await http().put('/api/v1/orders/settings').set(shop.auth).send({ deliveryFee: 7000, freeDeliveryFrom: 200000 }).expect(200);
    const product = (await http().post('/api/v1/parts').set(shop.auth).send({ name: 'Coque iPhone 13', costPrice: 20000, sellPrice: 120000, stock: 3 }).expect(201)).body;
    await http().patch(`/api/v1/parts/${product.id}/online`).set(shop.auth).send({ online: true, description: 'Silicone, plusieurs couleurs' }).expect(200);
    return { shop, slug, product };
  }
  const order = (slug: string, body: Record<string, unknown>) =>
    http().post(`/api/v1/public/shops/${slug}/orders`).send({ name: 'Sami Ben Ali', phone: '98 765 432', region: 'Tunis', address: '12 rue de Marseille', ...body });
  const move = (shop: Shop, id: string, body: Record<string, unknown>) => http().post(`/api/v1/orders/${id}/status`).set(shop.auth).send(body);
  const stockOf = async (shop: Shop, partId: string) => (await http().get(`/api/v1/parts/${partId}`).set(shop.auth).expect(200)).body.stock;

  it('shows the products on the public page and takes an order with prices computed by the server', async () => {
    const { shop, slug, product } = await seller();
    const page = (await http().get(`/api/v1/public/shops/${slug}`).expect(200)).body;
    expect(page.orders).toBe(true);
    expect(page.products).toEqual([expect.objectContaining({ id: product.id, name: 'Coque iPhone 13', price: 120000, inStock: true, description: 'Silicone, plusieurs couleurs' })]);
    expect(page.orderSettings).toEqual({ deliveryFee: 7000, freeDeliveryFrom: 200000 });

    const before = MailService.outbox.length;
    const placed = (await order(slug, { items: [{ productId: product.id, quantity: 1 }], price: 1 }).expect(201)).body;
    expect(placed).toMatchObject({ number: 1, total: 127000 }); // 120 + 7 delivery; a "price" sent by the browser is ignored
    // The owner's email is sent in the background: wait for it (up to 3 s) instead of racing it.
    const findMail = () => MailService.outbox.slice(before).find((m) => m.kind === 'new_order');
    for (let i = 0; i < 30 && !findMail(); i++) await new Promise((r) => setTimeout(r, 100));
    const mail = findMail();
    expect(mail?.subject).toContain('1');

    const pub = (await http().get(`/api/v1/public/orders/${placed.token}`).expect(200)).body;
    expect(pub).toMatchObject({ number: 1, status: 'new', subtotal: 120000, deliveryFee: 7000, total: 127000, shopSlug: slug, items: [{ name: 'Coque iPhone 13', unitPrice: 120000, quantity: 1 }] });
    expect(JSON.stringify(pub)).not.toContain('98'); // the buyer's phone is not on the public status

    // Free delivery from 200 TND
    const big = (await order(slug, { phone: '22 111 333', items: [{ productId: product.id, quantity: 2 }] }).expect(201)).body;
    expect(big.total).toBe(240000);

    const list = (await http().get('/api/v1/orders?status=new').set(shop.auth).expect(200)).body.items;
    expect(list.map((o: { number: number }) => o.number).sort()).toEqual([1, 2]);
    expect(list.find((o: { number: number }) => o.number === 1).customer_phone).toBe('+21698765432'); // normalized
    expect((await http().get('/api/v1/orders/summary').set(shop.auth).expect(200)).body).toEqual({ new: 2, accepted: 0, shipped: 0 });
  });

  it('refuses unavailable or out-of-stock products, bots, and too many waiting orders from one number', async () => {
    const { shop, slug, product } = await seller('Boutique Refus');
    const hidden = (await http().post('/api/v1/parts').set(shop.auth).send({ name: 'Pas en ligne', sellPrice: 5000, stock: 9 }).expect(201)).body;
    await order(slug, { items: [{ productId: hidden.id, quantity: 1 }] }).expect(409);
    await order(slug, { items: [{ productId: product.id, quantity: 4 }] }).expect(409); // only 3 in stock
    await order(slug, { items: [{ productId: product.id, quantity: 1 }], website: 'http://spam' }).expect(400);
    await order(slug, { phone: '12', items: [{ productId: product.id, quantity: 1 }] }).expect(400);
    for (let i = 0; i < 3; i++) await order(slug, { phone: '55 000 111', items: [{ productId: product.id, quantity: 1 }] }).expect(201);
    await order(slug, { phone: '+216 55 000 111', items: [{ productId: product.id, quantity: 1 }] }).expect(429);
  });

  it('takes the stock on accept, records the carrier on shipping, gives the stock back on cancel or return', async () => {
    const { shop, slug, product } = await seller('Boutique Cycle');
    const a = (await order(slug, { items: [{ productId: product.id, quantity: 2 }] }).expect(201)).body;
    const list = (await http().get('/api/v1/orders').set(shop.auth).expect(200)).body.items;
    const id = list.find((o: { number: number }) => o.number === a.number).id;

    await move(shop, id, { status: 'shipped', carrier: 'X' }).expect(409); // must be accepted first
    await move(shop, id, { status: 'accepted' }).expect(200);
    expect(await stockOf(shop, product.id)).toBe(1);
    await move(shop, id, { status: 'shipped' }).expect(400); // carrier required
    const shipped = (await move(shop, id, { status: 'shipped', carrier: 'Livreur Test', tracking: 'TN123' }).expect(200)).body;
    expect(shipped).toMatchObject({ status: 'shipped', carrier: 'Livreur Test', tracking: 'TN123' });
    expect((await http().get(`/api/v1/public/orders/${a.token}`).expect(200)).body).toMatchObject({ status: 'shipped', tracking: 'TN123' });
    await move(shop, id, { status: 'returned', note: 'Client absent' }).expect(200);
    expect(await stockOf(shop, product.id)).toBe(3); // back on the shelf

    const moves = (await http().get(`/api/v1/parts/${product.id}/moves`).set(shop.auth).expect(200)).body;
    expect(moves.filter((m: { reason: string }) => m.reason === 'sold' || m.reason === 'unsold').map((m: { order_number: number }) => m.order_number)).toEqual([a.number, a.number]);

    // Accept then cancel: stock back too; a second order from the same number shows the returned one in its history
    const b = (await order(slug, { items: [{ productId: product.id, quantity: 1 }] }).expect(201)).body;
    const bId = (await http().get(`/api/v1/orders?q=%23${b.number}`).set(shop.auth).expect(200)).body.items[0].id;
    expect((await http().get(`/api/v1/orders/${bId}`).set(shop.auth).expect(200)).body.history).toMatchObject({ returned: 1, total: 1 });
    await move(shop, bId, { status: 'accepted' }).expect(200);
    expect(await stockOf(shop, product.id)).toBe(2);
    await move(shop, bId, { status: 'cancelled' }).expect(200);
    expect(await stockOf(shop, product.id)).toBe(3);
    const detail = (await http().get(`/api/v1/orders/${bId}`).set(shop.auth).expect(200)).body;
    expect(detail.events.map((e: { to_status: string }) => e.to_status)).toEqual(['new', 'accepted', 'cancelled']);
  });

  it('refuses to accept when the stock ran out meanwhile (nothing taken)', async () => {
    const { shop, slug, product } = await seller('Boutique Rupture');
    const a = (await order(slug, { phone: '50 100 200', items: [{ productId: product.id, quantity: 2 }] }).expect(201)).body;
    const b = (await order(slug, { phone: '50 100 300', items: [{ productId: product.id, quantity: 2 }] }).expect(201)).body;
    const items = (await http().get('/api/v1/orders').set(shop.auth).expect(200)).body.items;
    const idOf = (num: number) => items.find((o: { number: number }) => o.number === num).id;
    await move(shop, idOf(a.number), { status: 'accepted' }).expect(200);
    await move(shop, idOf(b.number), { status: 'accepted' }).expect(409);
    expect(await stockOf(shop, product.id)).toBe(1);
  });

  it('a product has one photo, served on the public page; roles and modules are enforced; shops are isolated', async () => {
    const { shop, slug, product } = await seller('Boutique Droits');
    const jpeg = await sharp({ create: { width: 2000, height: 2000, channels: 3, background: '#224466' } }).jpeg().toBuffer();
    await http().put(`/api/v1/parts/${product.id}/photo`).set(shop.auth).set('Content-Type', 'image/jpeg').send(jpeg).expect(200);
    const photo = await http().get(`/api/v1/public/shops/${slug}/products/${product.id}/photo`).expect(200).buffer(true);
    expect((await sharp(photo.body).metadata()).width).toBe(1200);
    expect((await http().get(`/api/v1/public/shops/${slug}`).expect(200)).body.products[0].photo).toEqual(expect.any(Number));
    await http().delete(`/api/v1/parts/${product.id}/photo`).set(shop.auth).expect(200);
    await http().get(`/api/v1/public/shops/${slug}/products/${product.id}/photo`).expect(404);

    // A part needs a selling price to go online
    const noPrice = (await http().post('/api/v1/parts').set(shop.auth).send({ name: 'Sans prix', stock: 1 }).expect(201)).body;
    await http().patch(`/api/v1/parts/${noPrice.id}/online`).set(shop.auth).send({ online: true }).expect(400);

    // A technician sees orders but cannot accept them
    const email = uniqueEmail('tech');
    await http().post('/api/v1/users').set(shop.auth).send({ name: 'Tech', email, password: PASSWORD, role: 'technician' }).expect(201);
    const tech = { Authorization: `Bearer ${(await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200)).body.accessToken}` };
    const placed = (await order(slug, { items: [{ productId: product.id, quantity: 1 }] }).expect(201)).body;
    const id = (await http().get('/api/v1/orders').set(tech).expect(200)).body.items[0].id;
    await http().post(`/api/v1/orders/${id}/status`).set(tech).send({ status: 'accepted' }).expect(403);

    // Another shop cannot see it
    const other = await registerShop(app, 'Autre Boutique');
    await http().get(`/api/v1/orders/${id}`).set(other.auth).expect(404);

    // Orders switched off: the page stops taking orders, the staff list is closed
    await http().put('/api/v1/tickets/modules').set(shop.auth).send({ orders: false }).expect(200);
    await order(slug, { items: [{ productId: product.id, quantity: 1 }] }).expect(404);
    expect((await http().get(`/api/v1/public/shops/${slug}`).expect(200)).body.products).toEqual([]);
    await http().get('/api/v1/orders').set(shop.auth).expect(403);
    // …but the buyer's own link still works
    await http().get(`/api/v1/public/orders/${placed.token}`).expect(200);
  });

  it('keeps a stock per colour: the buyer must pick a colour, accepting takes the stock of that colour only', async () => {
    const { shop, slug, product } = await seller('Boutique Couleurs');
    const color = (body: Record<string, unknown>) => http().post(`/api/v1/parts/${product.id}/colors`).set(shop.auth).send(body);
    // the article still has 3 of its own: they must be counted down first
    expect((await color({ label: 'Noir', color: '#111111', stock: 2 }).expect(409)).body.code).toBe('article_stock');
    await http().post(`/api/v1/parts/${product.id}/moves`).set(shop.auth).send({ delta: -3, reason: 'adjust' }).expect(201);
    const noir = (await color({ label: 'Noir', color: '#111111', stock: 2 }).expect(201)).body;
    const bleu = (await color({ label: 'Bleu', color: '#1E88E5', stock: 0, sellPrice: 130000 }).expect(201)).body;
    expect(noir).toMatchObject({ variant_of: product.id, variant_label: 'Noir', name: 'Coque iPhone 13', stock: 2, cost_price: 20000 });
    expect((await color({ label: 'noir', color: '#000000' }).expect(409)).body.code).toBe('duplicate');
    await http().post(`/api/v1/parts/${noir.id}/colors`).set(shop.auth).send({ label: 'X', color: '#000000' }).expect(400); // a colour has no colours
    // no stock move on the article itself any more; the article is not "low", its colours are
    expect((await http().post(`/api/v1/parts/${product.id}/moves`).set(shop.auth).send({ delta: 1, reason: 'purchase' }).expect(400)).body.code).toBe('has_colors');
    const parts = (await http().get('/api/v1/parts').set(shop.auth).expect(200)).body;
    expect(parts.find((p: { id: string }) => p.id === product.id)).toMatchObject({ has_variants: true, low: false });
    expect(parts.find((p: { id: string }) => p.id === bleu.id)).toMatchObject({ low: true });

    // the page shows the article once, with its colours (price and stock of each)
    const page = (await http().get(`/api/v1/public/shops/${slug}`).expect(200)).body;
    expect(page.products).toHaveLength(1);
    expect(page.products[0]).toMatchObject({ id: product.id, inStock: true });
    expect(page.products[0].colors).toEqual([
      expect.objectContaining({ id: bleu.id, label: 'Bleu', color: '#1e88e5', price: 130000, inStock: false }),
      expect.objectContaining({ id: noir.id, label: 'Noir', color: '#111111', price: 120000, inStock: true }),
    ]);

    // the article itself cannot be ordered any more, nor a colour out of stock
    await order(slug, { items: [{ productId: product.id, quantity: 1 }] }).expect(409);
    await order(slug, { items: [{ productId: bleu.id, quantity: 1 }] }).expect(409);
    const placed = (await order(slug, { items: [{ productId: noir.id, quantity: 2 }] }).expect(201)).body;
    expect(placed.total).toBe(240000); // 2 × 120, free delivery from 200
    expect((await http().get(`/api/v1/public/orders/${placed.token}`).expect(200)).body.items).toEqual([{ name: 'Coque iPhone 13', variant: 'Noir', unitPrice: 120000, quantity: 2 }]);

    const id = (await http().get('/api/v1/orders').set(shop.auth).expect(200)).body.items[0].id;
    expect((await http().get(`/api/v1/orders/${id}`).set(shop.auth).expect(200)).body.items[0]).toMatchObject({ variant_label: 'Noir', stock: 2 });
    await move(shop, id, { status: 'accepted' }).expect(200);
    expect(await stockOf(shop, noir.id)).toBe(0);
    expect(await stockOf(shop, bleu.id)).toBe(0);

    // renaming the article renames its colours; a colour keeps its own name and swatch
    await http().patch(`/api/v1/parts/${product.id}`).set(shop.auth).send({ name: 'Coque iPhone 13 silicone' }).expect(200);
    await http().patch(`/api/v1/parts/${bleu.id}`).set(shop.auth).send({ variantLabel: 'Bleu nuit', variantColor: '#0D47A1' }).expect(200);
    expect((await http().get(`/api/v1/parts/${bleu.id}`).set(shop.auth).expect(200)).body).toMatchObject({ name: 'Coque iPhone 13 silicone', variant_label: 'Bleu nuit', variant_color: '#0d47a1' });
    await http().patch(`/api/v1/parts/${product.id}`).set(shop.auth).send({ variantLabel: 'Rouge' }).expect(400);
  });
});
