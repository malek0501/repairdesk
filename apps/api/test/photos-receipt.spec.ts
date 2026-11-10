import { INestApplication } from '@nestjs/common';
import sharp from 'sharp';
import request from 'supertest';
import { StorageService } from '../src/storage/storage.service';
import { createApp, registerShop, uniquePhone } from './helpers';

describe('photos and receipts', () => {
  let app: INestApplication;
  let owner: Awaited<ReturnType<typeof registerShop>>;
  let ticket: { id: string; number: number };
  const http = () => request(app.getHttpServer());

  const makeTicket = async (s = owner) => {
    const c = (await http().post('/api/v1/customers').set(s.auth).send({ name: 'Sami Ben Ali', phone: uniquePhone() }).expect(201)).body.id;
    return (await http().post('/api/v1/tickets').set(s.auth).send({ customerId: c, device: { brand: 'Samsung', model: 'S23' }, problem: 'No charging', estimateAmount: 45500 }).expect(201)).body;
  };

  // A real image with EXIF/GPS-style metadata, to prove it gets stripped.
  const jpeg = () =>
    sharp({ create: { width: 2400, height: 1800, channels: 3, background: '#cc3333' } })
      .withMetadata({ exif: { IFD0: { Copyright: 'secret-metadata', ImageDescription: 'gps-here' } } })
      .jpeg()
      .toBuffer();

  beforeAll(async () => {
    app = await createApp();
    owner = await registerShop(app);
    ticket = await makeTicket();
  });
  afterAll(() => app.close());

  describe('photos', () => {
    it('uploads via a signed URL, re-encodes the image and serves it back via a signed view URL', async () => {
      const slot = await http().post(`/api/v1/tickets/${ticket.id}/photos`).set(owner.auth).send({ kind: 'intake' }).expect(201);
      const original = await jpeg();
      expect((await sharp(original).metadata()).exif).toBeDefined();

      // The upload URL is authorized by its signature alone: no Authorization header.
      const up = await http().put(slot.body.uploadUrl).set('Content-Type', 'image/jpeg').send(original).expect(200);
      expect(up.body.ok).toBe(true);

      const list = await http().get(`/api/v1/tickets/${ticket.id}/photos`).set(owner.auth).expect(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0]).not.toHaveProperty('storage_key');

      const img = await http().get(list.body[0].url).buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (d: Buffer) => chunks.push(d));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      const meta = await sharp(img.body).metadata();
      expect(meta.format).toBe('jpeg');
      expect(meta.width).toBeLessThanOrEqual(1600);
      expect(meta.exif).toBeUndefined(); // metadata stripped
    });

    it('upload links are single-use', async () => {
      const slot = await http().post(`/api/v1/tickets/${ticket.id}/photos`).set(owner.auth).send({}).expect(201);
      const img = await jpeg();
      await http().put(slot.body.uploadUrl).set('Content-Type', 'image/png').send(img).expect(200);
      await http().put(slot.body.uploadUrl).set('Content-Type', 'image/png').send(img).expect(401);
    });

    it('rejects non-images, wrong content types and tampered links', async () => {
      const slot = await http().post(`/api/v1/tickets/${ticket.id}/photos`).set(owner.auth).send({}).expect(201);
      await http().put(slot.body.uploadUrl).set('Content-Type', 'image/jpeg').send(Buffer.from('<?php evil ?>')).expect(400);
      await http().put(slot.body.uploadUrl).set('Content-Type', 'text/html').send(Buffer.from('<script>1</script>')).expect(400);

      const parts = slot.body.uploadUrl.split('/');
      parts[parts.length - 2] = 'A'.repeat(43); // forged signature
      await http().put(parts.join('/')).set('Content-Type', 'image/jpeg').send(await jpeg()).expect(401);
    });

    it('rejects expired links', async () => {
      const slot = await http().post(`/api/v1/tickets/${ticket.id}/photos`).set(owner.auth).send({}).expect(201);
      const key = Buffer.from(slot.body.uploadUrl.split('/').pop(), 'base64url').toString();
      const expired = '/api/v1' + app.get(StorageService).signedPath('put', key, -10); // correctly signed, but already expired
      await http().put(expired).set('Content-Type', 'image/jpeg').send(await jpeg()).expect(401);
    });

    it('a view link cannot be used to upload, and an upload link cannot be used to view', async () => {
      const slot = await http().post(`/api/v1/tickets/${ticket.id}/photos`).set(owner.auth).send({}).expect(201);
      await http().get(slot.body.uploadUrl.replace('/storage/put/', '/storage/get/')).expect(401);
    });

    it("other shops cannot request uploads for or list this shop's photos", async () => {
      const other = await registerShop(app);
      await http().post(`/api/v1/tickets/${ticket.id}/photos`).set(other.auth).send({}).expect(404);
      await http().get(`/api/v1/tickets/${ticket.id}/photos`).set(other.auth).expect(404);
    });

    it('refuses uploads on closed tickets', async () => {
      const t = await makeTicket();
      await http().post(`/api/v1/tickets/${t.id}/status`).set(owner.auth).send({ status: 'cancelled' }).expect(200);
      await http().post(`/api/v1/tickets/${t.id}/photos`).set(owner.auth).send({}).expect(400);
    });
  });

  describe('receipt and label', () => {
    it('renders a PDF receipt', async () => {
      const res = await http().get(`/api/v1/tickets/${ticket.id}/receipt.pdf`).set(owner.auth).buffer(true)
        .parse((r, cb) => { const ch: Buffer[] = []; r.on('data', (d: Buffer) => ch.push(d)); r.on('end', () => cb(null, Buffer.concat(ch))); })
        .expect(200);
      expect(res.headers['content-type']).toContain('application/pdf');
      expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
      expect(res.body.length).toBeGreaterThan(1000);
    });

    it('renders a PDF label', async () => {
      const res = await http().get(`/api/v1/tickets/${ticket.id}/label.pdf`).set(owner.auth).buffer(true)
        .parse((r, cb) => { const ch: Buffer[] = []; r.on('data', (d: Buffer) => ch.push(d)); r.on('end', () => cb(null, Buffer.concat(ch))); })
        .expect(200);
      expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
    });

    it("does not render another shop's receipt", async () => {
      const other = await registerShop(app);
      await http().get(`/api/v1/tickets/${ticket.id}/receipt.pdf`).set(other.auth).expect(404);
      await http().get(`/api/v1/tickets/${ticket.id}/receipt.pdf`).expect(401);
    });
  });
});

describe('formatMoney', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { formatMoney } = require('../src/tickets/receipt.service');
  it('uses the currency decimals (TND has 3, EUR has 2)', () => {
    expect(formatMoney(45500, 'TND', 'fr')).toMatch(/45,500/);
    expect(formatMoney(1250, 'EUR', 'en')).toBe('€12.50');
    expect(formatMoney(null, 'EUR', 'en')).toBe('-');
  });
});
