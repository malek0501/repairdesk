import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, OWNER_PHONE, PASSWORD, uniqueEmail, uniquePhone, verifyOwner } from './helpers';

/** Reads the page size out of the PDF: "/MediaBox [0 0 W H]". */
const mediaBox = (pdf: Buffer) => {
  const m = pdf.toString('latin1').match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
  return { w: Number(m![1]), h: Number(m![2]) };
};
const binary = (res: request.Response) => res.body as Buffer;
const asBuffer = (r: request.Test) => r.buffer(true).parse((res, cb) => {
  const chunks: Buffer[] = [];
  res.on('data', (d: Buffer) => chunks.push(d));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
});

describe('receipts and labels in the shop language', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => (app = await createApp()));
  afterAll(() => app.close());

  async function shop(locale: 'fr' | 'ar' | 'en') {
    const email = uniqueEmail('rc');
    const reg = await http().post('/api/v1/auth/register').send({
      shopName: locale === 'ar' ? 'ورشة الأمل للهواتف' : 'Atelier Test', country: 'TN', currency: 'TND', locale,
      timezone: 'Africa/Tunis', ownerName: 'Test Owner', ownerPhone: OWNER_PHONE, email, password: PASSWORD,
    }).expect(201);
    const tokens = await verifyOwner(app, email, reg.body.accessToken);
    return { Authorization: `Bearer ${tokens.accessToken}` };
  }
  async function ticket(auth: { Authorization: string }, customerName: string, problem: string) {
    const c = (await http().post('/api/v1/customers').set(auth).send({ name: customerName, phone: uniquePhone() }).expect(201)).body.id;
    return (await http().post('/api/v1/tickets').set(auth).send({ customerId: c, device: { brand: 'Apple', model: 'iPhone 13', imei: '356938035643809' }, problem, estimateAmount: 120000 }).expect(201)).body.id as string;
  }
  const pdf = async (auth: object, id: string, kind: 'receipt' | 'label') =>
    binary(await asBuffer(http().get(`/api/v1/tickets/${id}/${kind}.pdf`).set(auth as Record<string, string>)).expect(200));

  it.each(['fr', 'ar', 'en'] as const)('renders a valid receipt and label for a %s shop with an Arabic customer name', async (locale) => {
    const auth = await shop(locale);
    const id = await ticket(auth, 'كريم بن علي', 'الشاشة مكسورة. Écran cassé (iPhone 13).');
    const receipt = await pdf(auth, id, 'receipt');
    const label = await pdf(auth, id, 'label');
    for (const doc of [receipt, label]) {
      expect(doc.subarray(0, 5).toString()).toBe('%PDF-');
      expect(doc.toString('latin1')).toContain('Tajawal'); // the Arabic-capable font is embedded
    }
    expect(mediaBox(label).w).toBeCloseTo(50 * (72 / 25.4), 0); // 50 mm wide sticker
  });

  it('grows the receipt page with the content instead of cutting long text off', async () => {
    const auth = await shop('ar');
    const short = await ticket(auth, 'كريم', 'شاشة مكسورة');
    const long = await ticket(auth, 'كريم', 'الشاشة مكسورة بعد سقوط الهاتف ويوجد مشكلة في الشحن. '.repeat(12));
    const a = mediaBox(await pdf(auth, short, 'receipt'));
    const b = mediaBox(await pdf(auth, long, 'receipt'));
    expect(b.w).toBeCloseTo(80 * (72 / 25.4), 0); // always 80 mm wide
    expect(b.h).toBeGreaterThan(a.h + 100);
  });
});
