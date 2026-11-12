import { INestApplication } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Client } from 'pg';
import request from 'supertest';
import { createInvite } from '../src/cli/invites';
import { createApp, db, PASSWORD, uniqueEmail } from './helpers';

describe('invitation-only registration', () => {
  let app: INestApplication;
  let admin: Client; // the OWNER connection, like the operator's CLI
  const previousMode = process.env.REGISTRATION_MODE;
  const http = () => request(app.getHttpServer());

  const payload = (email: string, inviteCode?: string) => ({
    shopName: 'Pilot Shop', country: 'TN', currency: 'TND', ownerName: 'Pilot Owner', ownerPhone: '+21698123456', email, password: PASSWORD,
    ...(inviteCode === undefined ? {} : { inviteCode }),
  });
  const userExists = async (email: string) => (await admin.query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [email])).rowCount === 1;
  const inviteRow = async (code: string) => {
    const { hashCode } = await import('../src/cli/invites');
    return (await admin.query('SELECT used_at, used_by_shop FROM shop_invites WHERE code_hash = $1', [hashCode(code)])).rows[0];
  };

  beforeAll(async () => {
    process.env.REGISTRATION_MODE = 'invite';
    app = await createApp();
    admin = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
    await admin.connect();
  });
  afterAll(async () => {
    if (previousMode === undefined) delete process.env.REGISTRATION_MODE;
    else process.env.REGISTRATION_MODE = previousMode;
    await admin.end();
    await app.close();
  });

  it('tells the web app that a code is required', async () => {
    const res = await http().get('/api/v1/auth/registration').expect(200);
    expect(res.body).toEqual({ mode: 'invite' });
  });

  it('rejects registration without a code, or with a wrong one, and creates nothing', async () => {
    const a = uniqueEmail('nocode');
    await http().post('/api/v1/auth/register').send(payload(a)).expect(403);
    const b = uniqueEmail('wrong');
    await http().post('/api/v1/auth/register').send(payload(b, 'AAAAA-BBBBB-CCCCC')).expect(403);
    expect(await userExists(a)).toBe(false);
    expect(await userExists(b)).toBe(false); // the half-created shop was rolled back
  });

  it('accepts a valid code once, and refuses reuse', async () => {
    const { code } = await createInvite(admin, 'test: single use', 7);
    const first = uniqueEmail('first');
    const res = await http().post('/api/v1/auth/register').send(payload(first, code)).expect(201);
    expect(res.body.accessToken).toBeTruthy();

    const row = await inviteRow(code);
    expect(row.used_at).not.toBeNull();
    expect(row.used_by_shop).toBe(res.body.shopId);

    const second = uniqueEmail('second');
    await http().post('/api/v1/auth/register').send(payload(second, code)).expect(403);
    expect(await userExists(second)).toBe(false);
  });

  it('ignores case, spaces and dashes when the code is typed or copied', async () => {
    const { code } = await createInvite(admin, 'test: formatting', 7);
    const typed = code.toLowerCase().replace(/-/g, '  '); // "abcde  fghij  klmno"
    await http().post('/api/v1/auth/register').send(payload(uniqueEmail('typed'), typed)).expect(201);
  });

  it('works for codes containing every letter (regression: a bad regex once stripped the letter S)', async () => {
    const { hashCode } = await import('../src/cli/invites');
    // unique per run (the table keeps used codes), but always full of S
    const code = `SSSSS-SSSSS-${randomBytes(3).toString('hex').slice(0, 5).toUpperCase().replace(/[^0-9A-F]/g, '0')}`;
    await admin.query(`INSERT INTO shop_invites (id, code_hash, note, expires_at) VALUES (gen_random_uuid(), $1, 'test: letter S', now() + interval '1 day')`, [hashCode(code)]);
    await http().post('/api/v1/auth/register').send(payload(uniqueEmail('letters'), code)).expect(201);
  });

  it('refuses an expired invitation', async () => {
    const { code } = await createInvite(admin, 'test: expired', 7);
    await admin.query("UPDATE shop_invites SET expires_at = now() - interval '1 minute' WHERE note = 'test: expired'");
    await http().post('/api/v1/auth/register').send(payload(uniqueEmail('late'), code)).expect(403);
  });

  it('a failed registration does not burn a valid code', async () => {
    const taken = uniqueEmail('taken');
    const seed = await createInvite(admin, 'test: seed', 7);
    await http().post('/api/v1/auth/register').send(payload(taken, seed.code)).expect(201);

    const { code } = await createInvite(admin, 'test: not burned', 7);
    await http().post('/api/v1/auth/register').send(payload(taken, code)).expect(409); // email already registered
    expect((await inviteRow(code)).used_at).toBeNull(); // still unused...
    await http().post('/api/v1/auth/register').send(payload(uniqueEmail('retry'), code)).expect(201); // ...and usable
  });

  it('request handlers cannot read or change invitations directly (only the narrow function)', async () => {
    const shop = (await admin.query('SELECT id FROM shops LIMIT 1')).rows[0].id;
    await expect(db(app).withTenant(shop, (c) => c.query('SELECT * FROM shop_invites'))).rejects.toThrow(/permission denied/);
    await expect(db(app).withTenant(shop, (c) => c.query('UPDATE shop_invites SET used_at = NULL'))).rejects.toThrow(/permission denied/);
  });

  it('a shop that uses an invitation gets the trial length and read-only delay chosen on it', async () => {
    const { code } = await createInvite(admin, 'test: custom terms', 7, 10, 0);
    const res = await http().post('/api/v1/auth/register').send(payload(uniqueEmail('terms'), code)).expect(201);
    const sub = (await admin.query("SELECT grace_days, current_period_end > now() + interval '9 days' AND current_period_end < now() + interval '11 days' AS ten FROM shop_subscriptions WHERE shop_id = $1", [res.body.shopId])).rows[0];
    expect(sub).toEqual({ grace_days: 0, ten: true });

    const plain = await createInvite(admin, 'test: default terms', 7);
    const res2 = await http().post('/api/v1/auth/register').send(payload(uniqueEmail('terms2'), plain.code)).expect(201);
    const sub2 = (await admin.query("SELECT grace_days, current_period_end > now() + interval '25 days' AS long FROM shop_subscriptions WHERE shop_id = $1", [res2.body.shopId])).rows[0];
    expect(sub2).toEqual({ grace_days: null, long: true });
  });

  it('stores only a hash, never the code itself', async () => {
    const { code } = await createInvite(admin, 'test: hashed', 7);
    const { rows } = await admin.query("SELECT code_hash FROM shop_invites WHERE note = 'test: hashed'");
    expect(rows[0].code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain(code.replace(/-/g, ''));
  });
});
