import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, PASSWORD, registerShop } from './helpers';

describe('auth', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => (app = await createApp()));
  afterAll(() => app.close());

  it('registers a shop and returns tokens', async () => {
    const s = await registerShop(app);
    expect(s.accessToken).toBeTruthy();
    expect(s.refreshToken.split('.')).toHaveLength(3);
  });

  it('rejects duplicate emails with 409', async () => {
    const s = await registerShop(app);
    await http()
      .post('/api/v1/auth/register')
      .send({ shopName: 'Dup', country: 'TN', currency: 'TND', ownerName: 'Dup Owner', ownerPhone: '+21698123456', email: s.email, password: PASSWORD })
      .expect(409);
  });

  it('validates input', async () => {
    await http().post('/api/v1/auth/register').send({ email: 'nope', password: 'short' }).expect(400);
  });

  it('logs in with correct credentials, rejects wrong password and unknown email identically', async () => {
    const s = await registerShop(app);
    await http().post('/api/v1/auth/login').send({ email: s.email, password: PASSWORD }).expect(200);
    const wrong = await http().post('/api/v1/auth/login').send({ email: s.email, password: 'wrong-password-123' }).expect(401);
    const unknown = await http().post('/api/v1/auth/login').send({ email: 'nobody@example.com', password: PASSWORD }).expect(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('requires a token on private routes and rejects garbage tokens', async () => {
    await http().get('/api/v1/customers').expect(401);
    await http().get('/api/v1/customers').set('Authorization', 'Bearer not.a.jwt').expect(401);
  });

  it('returns the current user and shop settings from /auth/me', async () => {
    const s = await registerShop(app, 'My Shop');
    const res = await http().get('/api/v1/auth/me').set(s.auth).expect(200);
    expect(res.body.user).toMatchObject({ email: s.email, role: 'owner' });
    expect(res.body.shop).toMatchObject({ name: 'My Shop', country: 'TN', currency: 'TND', locale: 'fr' });
    await http().get('/api/v1/auth/me').expect(401);
  });

  it('keeps health public', async () => {
    await http().get('/api/v1/health').expect(200);
  });

  it('rotates refresh tokens and revokes the family when an old one is reused', async () => {
    const s = await registerShop(app);
    const first = await http().post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken }).expect(200);
    expect(first.body.refreshToken).not.toBe(s.refreshToken);

    // Replaying the already-used token is treated as theft...
    await http().post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken }).expect(401);
    // ...and kills the legitimately rotated token too.
    await http().post('/api/v1/auth/refresh').send({ refreshToken: first.body.refreshToken }).expect(401);
  });

  it('rejects a tampered refresh token', async () => {
    const s = await registerShop(app);
    const [shop, id] = s.refreshToken.split('.');
    await http().post('/api/v1/auth/refresh').send({ refreshToken: `${shop}.${id}.wrongsecretwrongsecret` }).expect(401);
  });
});
