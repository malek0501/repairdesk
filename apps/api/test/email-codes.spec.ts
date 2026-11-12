import { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import request from 'supertest';
import { MailService } from '../src/mail/mail.service';
import { createApp, OWNER_PHONE, PASSWORD, registerShop, uniqueEmail, verifyOwner, waitForMail } from './helpers';

describe('owner phone, email verification and forgotten password', () => {
  let app: INestApplication;
  let owner: Client; // table owner connection, to look at what is stored and to move the clock
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

  const register = async (over: Record<string, unknown> = {}) => {
    const email = uniqueEmail('ev');
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ shopName: 'Atelier Code', country: 'TN', currency: 'TND', ownerName: 'Sami Ben Ali', ownerPhone: OWNER_PHONE, email, password: PASSWORD, ...over });
    return { res, email };
  };
  const backdateCodes = (email: string, seconds: number) =>
    owner.query(`UPDATE email_codes SET created_at = created_at - make_interval(secs => $2) WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [email, seconds]);

  beforeAll(async () => {
    app = await createApp();
    owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
    await owner.connect();
  });
  afterAll(async () => {
    await owner.end();
    await app.close();
  });

  describe('phone number at registration', () => {
    it('is required and must be a valid number (Tunisia: +216 and 8 digits)', async () => {
      expect((await register({ ownerPhone: undefined })).res.status).toBe(400);
      expect((await register({ ownerPhone: '+216 12 345' })).res.status).toBe(400);
      expect((await register({ ownerPhone: '+216 12 345 678' })).res.status).toBe(400); // Tunisian numbers never start with 1
      expect((await register({ ownerPhone: 'not a phone' })).res.status).toBe(400);
    });

    it('is stored in international format and shown in /auth/me; a foreign number is accepted', async () => {
      const { res, email } = await register({ ownerPhone: '+216 98.123-456' });
      expect(res.status).toBe(201);
      const me = await http().get('/api/v1/auth/me').set(bearer(res.body.accessToken)).expect(200);
      expect(me.body.shop.phone).toBe('+21698123456');
      expect(me.body.user).toMatchObject({ email, emailVerified: false });
      expect((await register({ ownerPhone: '+33 6 12 34 56 78' })).res.status).toBe(201);
    });

    it('the owner can change it in the settings, not a technician', async () => {
      const s = await registerShop(app);
      await http().put('/api/v1/auth/shop-phone').set(s.auth).send({ phone: '+216 20 111 222' }).expect(200);
      expect((await http().get('/api/v1/auth/me').set(s.auth).expect(200)).body.shop.phone).toBe('+21620111222');
      await http().put('/api/v1/auth/shop-phone').set(s.auth).send({ phone: '123' }).expect(400);

      const tech = uniqueEmail('tech');
      await http().post('/api/v1/users').set(s.auth).send({ name: 'Youssef', email: tech, password: PASSWORD, role: 'technician' }).expect(201);
      const t = (await http().post('/api/v1/auth/login').send({ email: tech, password: PASSWORD }).expect(200)).body.accessToken;
      await http().put('/api/v1/auth/shop-phone').set(bearer(t)).send({ phone: '+21620111333' }).expect(403);
    });
  });

  describe('email verification', () => {
    it('a new owner is locked out of the app until the emailed code is typed', async () => {
      const { res, email } = await register({ locale: 'ar' });
      const token = res.body.accessToken;
      const mail = await waitForMail(email);
      expect(mail.code).toMatch(/^[0-9]{6}$/);
      expect(mail.subject).toContain('رمز'); // in the language the owner registered in
      expect(mail.text).toContain(mail.code);

      const blocked = await http().get('/api/v1/customers').set(bearer(token)).expect(403);
      expect(blocked.body.code).toBe('email_not_verified');
      await http().post('/api/v1/tickets').set(bearer(token)).send({}).expect(403);

      // a refreshed session is still locked
      const refreshed = (await http().post('/api/v1/auth/refresh').send({ refreshToken: res.body.refreshToken }).expect(200)).body;
      await http().get('/api/v1/customers').set(bearer(refreshed.accessToken)).expect(403);

      const unlocked = (await http().post('/api/v1/auth/verify-email').set(bearer(token)).send({ code: mail.code }).expect(200)).body;
      await http().get('/api/v1/customers').set(bearer(unlocked.accessToken)).expect(200);
      expect((await http().get('/api/v1/auth/me').set(bearer(unlocked.accessToken)).expect(200)).body.user.emailVerified).toBe(true);

      // and stays unlocked after signing in again
      const login = (await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200)).body;
      await http().get('/api/v1/customers').set(bearer(login.accessToken)).expect(200);
    });

    it('a wrong code is refused, and 5 wrong tries kill the code even before it expires', async () => {
      const { res, email } = await register();
      const token = res.body.accessToken;
      const { code } = await waitForMail(email);
      const wrong = code === '000000' ? '111111' : '000000';
      const first = await http().post('/api/v1/auth/verify-email').set(bearer(token)).send({ code: wrong }).expect(400);
      expect(first.body.code).toBe('code_invalid');
      for (let i = 0; i < 3; i++) await http().post('/api/v1/auth/verify-email').set(bearer(token)).send({ code: wrong }).expect(400);
      const fifth = await http().post('/api/v1/auth/verify-email').set(bearer(token)).send({ code: wrong }).expect(400);
      expect(fifth.body.code).toBe('code_attempts');
      const right = await http().post('/api/v1/auth/verify-email').set(bearer(token)).send({ code }).expect(400);
      expect(right.body.code).toBe('code_attempts');

      // a new code works (after the 60 s wait)
      await backdateCodes(email, 61);
      const n = MailService.outbox.length;
      await http().post('/api/v1/auth/verify-email/resend').set(bearer(token)).expect(200);
      const fresh = await waitForMail(email, 'verify_email', n);
      expect(fresh.code).toBeTruthy();
      await http().post('/api/v1/auth/verify-email').set(bearer(token)).send({ code: fresh.code }).expect(200);
    });

    it('an expired code is refused; asking again too soon is refused with the waiting time', async () => {
      const { res, email } = await register();
      const token = res.body.accessToken;
      const { code } = await waitForMail(email);
      const tooSoon = await http().post('/api/v1/auth/verify-email/resend').set(bearer(token)).expect(429);
      expect(tooSoon.body.retryAfterSeconds).toBeGreaterThan(0);

      await owner.query(`UPDATE email_codes SET expires_at = now() - interval '1 second' WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [email]);
      const expired = await http().post('/api/v1/auth/verify-email').set(bearer(token)).send({ code }).expect(400);
      expect(expired.body.code).toBe('code_expired');
    });

    it('a new code replaces the previous one', async () => {
      const { res, email } = await register();
      const token = res.body.accessToken;
      const { code: old } = await waitForMail(email);
      await backdateCodes(email, 61);
      const n = MailService.outbox.length;
      await http().post('/api/v1/auth/verify-email/resend').set(bearer(token)).expect(200);
      const { code: fresh } = await waitForMail(email, 'verify_email', n);
      if (old !== fresh) await http().post('/api/v1/auth/verify-email').set(bearer(token)).send({ code: old }).expect(400);
      await http().post('/api/v1/auth/verify-email').set(bearer(token)).send({ code: fresh }).expect(200);
    });

    it('only a keyed hash of the code is stored', async () => {
      const { email } = await register();
      const { code } = await waitForMail(email);
      const rows = (await owner.query(`SELECT code_hash FROM email_codes WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [email])).rows;
      expect(rows).toHaveLength(1);
      expect(rows[0].code_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(rows[0].code_hash).not.toContain(code);
    });

    it('staff created by the owner do not need to verify', async () => {
      const s = await registerShop(app);
      const tech = uniqueEmail('staff');
      await http().post('/api/v1/users').set(s.auth).send({ name: 'Youssef', email: tech, password: PASSWORD, role: 'technician' }).expect(201);
      const t = (await http().post('/api/v1/auth/login').send({ email: tech, password: PASSWORD }).expect(200)).body.accessToken;
      await http().get('/api/v1/customers').set(bearer(t)).expect(200);
    });
  });

  describe('forgotten password', () => {
    it('answers the same for a known and an unknown email, and only emails the real account', async () => {
      const s = await registerShop(app);
      const n = MailService.outbox.length;
      const known = await http().post('/api/v1/auth/forgot-password').send({ email: s.email }).expect(200);
      const unknown = await http().post('/api/v1/auth/forgot-password').send({ email: 'nobody-here@example.com' }).expect(200);
      expect(known.body).toEqual(unknown.body);
      await waitForMail(s.email, 'reset_password', n);
      expect(MailService.outbox.slice(n).some((m) => m.to === 'nobody-here@example.com')).toBe(false);
    });

    it('resets the password with the code, signs out every device, and the code works once', async () => {
      const s = await registerShop(app);
      const n = MailService.outbox.length;
      await http().post('/api/v1/auth/forgot-password').send({ email: s.email, locale: 'en' }).expect(200);
      const mail = await waitForMail(s.email, 'reset_password', n);
      expect(mail.subject).toContain('Your code');
      const wrong = mail.code === '000000' ? '111111' : '000000';
      const NEW = 'brand-new-password-42';

      await http().post('/api/v1/auth/reset-password').send({ email: s.email, code: wrong, password: NEW }).expect(400);
      await http().post('/api/v1/auth/reset-password').send({ email: s.email, code: mail.code, password: 'short' }).expect(400);
      await http().post('/api/v1/auth/reset-password').send({ email: s.email, code: mail.code, password: NEW }).expect(200);

      await http().post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken }).expect(401); // signed out everywhere
      await http().post('/api/v1/auth/login').send({ email: s.email, password: PASSWORD }).expect(401);
      await http().post('/api/v1/auth/login').send({ email: s.email, password: NEW }).expect(200);
      await waitForMail(s.email, 'password_changed', n);

      await http().post('/api/v1/auth/reset-password').send({ email: s.email, code: mail.code, password: 'another-password-99' }).expect(400);
    });

    it('a wrong email or a reset without a request is refused like a wrong code', async () => {
      const s = await registerShop(app);
      const a = await http().post('/api/v1/auth/reset-password').send({ email: 'nobody-here@example.com', code: '123456', password: 'brand-new-password-42' }).expect(400);
      const b = await http().post('/api/v1/auth/reset-password').send({ email: s.email, code: '123456', password: 'brand-new-password-42' }).expect(400);
      expect(a.body).toEqual(b.body);
    });

    it('also unlocks an owner who never confirmed their email (they just proved they read it)', async () => {
      const { email } = await register();
      await waitForMail(email);
      await backdateCodes(email, 61);
      const n = MailService.outbox.length;
      await http().post('/api/v1/auth/forgot-password').send({ email }).expect(200);
      const { code } = await waitForMail(email, 'reset_password', n);
      await http().post('/api/v1/auth/reset-password').send({ email, code, password: 'brand-new-password-42' }).expect(200);
      const t = (await http().post('/api/v1/auth/login').send({ email, password: 'brand-new-password-42' }).expect(200)).body.accessToken;
      await http().get('/api/v1/customers').set(bearer(t)).expect(200);
    });

    it('does not email a disabled account', async () => {
      const s = await registerShop(app);
      const tech = uniqueEmail('off');
      const id = (await http().post('/api/v1/users').set(s.auth).send({ name: 'Ex Employee', email: tech, password: PASSWORD, role: 'technician' }).expect(201)).body.id;
      await http().patch(`/api/v1/users/${id}`).set(s.auth).send({ status: 'disabled' }).expect(200);
      const n = MailService.outbox.length;
      await http().post('/api/v1/auth/forgot-password').send({ email: tech }).expect(200);
      await new Promise((r) => setTimeout(r, 200));
      expect(MailService.outbox.slice(n).some((m) => m.to === tech)).toBe(false);
    });
  });

  it('verifyOwner helper works with the verified tokens (sanity)', async () => {
    const { res, email } = await register();
    const t = await verifyOwner(app, email, res.body.accessToken);
    await http().get('/api/v1/customers').set(bearer(t.accessToken)).expect(200);
  });
});
