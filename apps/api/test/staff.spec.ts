import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, db, PASSWORD, registerShop, uniqueEmail } from './helpers';

describe('staff management', () => {
  let app: INestApplication;
  let owner: Awaited<ReturnType<typeof registerShop>>;
  const http = () => request(app.getHttpServer());

  async function member(role: 'manager' | 'technician' | 'cashier' = 'technician') {
    const email = uniqueEmail(role);
    const created = await http().post('/api/v1/users').set(owner.auth).send({ name: `A ${role}`, email, password: PASSWORD, role }).expect(201);
    const login = await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
    return { id: created.body.id as string, email, tokens: login.body, auth: { Authorization: `Bearer ${login.body.accessToken}` } };
  }

  beforeAll(async () => {
    app = await createApp();
    owner = await registerShop(app);
  });
  afterAll(() => app.close());

  describe('role and status', () => {
    it('owner changes a role, and the member gets it on their next token refresh', async () => {
      const m = await member('technician');
      const res = await http().patch(`/api/v1/users/${m.id}`).set(owner.auth).send({ role: 'manager' }).expect(200);
      expect(res.body.role).toBe('manager');
      const refreshed = await http().post('/api/v1/auth/refresh').send({ refreshToken: m.tokens.refreshToken }).expect(200);
      const me = await http().get('/api/v1/auth/me').set({ Authorization: `Bearer ${refreshed.body.accessToken}` }).expect(200);
      expect(me.body.user.role).toBe('manager');
    });

    it('a disabled member cannot log in or refresh; re-enabling restores access', async () => {
      const m = await member();
      await http().patch(`/api/v1/users/${m.id}`).set(owner.auth).send({ status: 'disabled' }).expect(200);
      await http().post('/api/v1/auth/login').send({ email: m.email, password: PASSWORD }).expect(401);
      await http().post('/api/v1/auth/refresh').send({ refreshToken: m.tokens.refreshToken }).expect(401);

      await http().patch(`/api/v1/users/${m.id}`).set(owner.auth).send({ status: 'active' }).expect(200);
      await http().post('/api/v1/auth/login').send({ email: m.email, password: PASSWORD }).expect(200);
    });

    it('the owner account can never be modified, not even by the owner themselves', async () => {
      await http().patch(`/api/v1/users/${owner.userId}`).set(owner.auth).send({ status: 'disabled' }).expect(403);
      await http().patch(`/api/v1/users/${owner.userId}`).set(owner.auth).send({ role: 'technician' }).expect(403);
      await http().post(`/api/v1/users/${owner.userId}/password`).set(owner.auth).send({ password: 'another-long-password' }).expect(403);
      await http().post('/api/v1/auth/login').send({ email: owner.email, password: PASSWORD }).expect(200);
    });

    it('rejects making anyone an owner, and empty updates', async () => {
      const m = await member();
      await http().patch(`/api/v1/users/${m.id}`).set(owner.auth).send({ role: 'owner' }).expect(400);
      await http().patch(`/api/v1/users/${m.id}`).set(owner.auth).send({}).expect(400);
      await http().patch(`/api/v1/users/${m.id}`).set(owner.auth).send({ status: 'banana' }).expect(400);
    });

    it('only the owner can manage members', async () => {
      const mgr = await member('manager');
      const tech = await member('technician');
      await http().patch(`/api/v1/users/${tech.id}`).set(mgr.auth).send({ status: 'disabled' }).expect(403);
      await http().post(`/api/v1/users/${tech.id}/password`).set(mgr.auth).send({ password: 'another-long-password' }).expect(403);
      await http().patch(`/api/v1/users/${mgr.id}`).set(tech.auth).send({ role: 'cashier' }).expect(403);
    });

    it("another shop's owner cannot see or change this shop's members", async () => {
      const m = await member();
      const other = await registerShop(app);
      await http().patch(`/api/v1/users/${m.id}`).set(other.auth).send({ status: 'disabled' }).expect(404);
      await http().post(`/api/v1/users/${m.id}/password`).set(other.auth).send({ password: 'another-long-password' }).expect(404);
      await http().post('/api/v1/auth/login').send({ email: m.email, password: PASSWORD }).expect(200); // untouched
    });

    it('rejects malformed ids', async () => {
      await http().patch('/api/v1/users/not-a-uuid').set(owner.auth).send({ status: 'disabled' }).expect(400);
    });

    it('records changes in the audit log', async () => {
      const m = await member();
      await http().patch(`/api/v1/users/${m.id}`).set(owner.auth).send({ status: 'disabled' }).expect(200);
      await http().post(`/api/v1/users/${m.id}/password`).set(owner.auth).send({ password: 'another-long-password' }).expect(201);
      const actions = await db(app).withTenant(owner.shopId, async (c) =>
        (await c.query("SELECT action FROM audit_log WHERE entity_id = $1 AND action LIKE 'user.%' ORDER BY id", [m.id])).rows.map((r) => r.action));
      expect(actions).toEqual(['user.created', 'user.updated', 'user.password_reset']);
    });
  });

  describe('owner resets a member password', () => {
    it('the old password stops working, the new one works, and existing sessions are revoked', async () => {
      const m = await member();
      await http().post(`/api/v1/users/${m.id}/password`).set(owner.auth).send({ password: 'brand-new-password-1' }).expect(201);
      await http().post('/api/v1/auth/login').send({ email: m.email, password: PASSWORD }).expect(401);
      await http().post('/api/v1/auth/login').send({ email: m.email, password: 'brand-new-password-1' }).expect(200);
      await http().post('/api/v1/auth/refresh').send({ refreshToken: m.tokens.refreshToken }).expect(401);
    });

    it('rejects a weak password', async () => {
      const m = await member();
      await http().post(`/api/v1/users/${m.id}/password`).set(owner.auth).send({ password: 'short' }).expect(400);
    });
  });

  describe('changing your own password', () => {
    it('requires the right current password, and a wrong one is a 400 (never a 401 that looks like an expired session)', async () => {
      const m = await member();
      const res = await http().post('/api/v1/auth/change-password').set(m.auth).send({ currentPassword: 'wrong-password-123', newPassword: 'brand-new-password-1' }).expect(400);
      expect(JSON.stringify(res.body)).toMatch(/incorrect/i);
      await http().post('/api/v1/auth/login').send({ email: m.email, password: PASSWORD }).expect(200); // unchanged
    });

    it('works: old password fails, new works, other devices are signed out, this device gets fresh tokens', async () => {
      const m = await member();
      const res = await http().post('/api/v1/auth/change-password').set(m.auth).send({ currentPassword: PASSWORD, newPassword: 'brand-new-password-1' }).expect(200);
      expect(res.body.accessToken).toBeTruthy();
      expect(res.body.refreshToken).toBeTruthy();

      await http().post('/api/v1/auth/login').send({ email: m.email, password: PASSWORD }).expect(401);
      await http().post('/api/v1/auth/login').send({ email: m.email, password: 'brand-new-password-1' }).expect(200);
      await http().post('/api/v1/auth/refresh').send({ refreshToken: m.tokens.refreshToken }).expect(401); // old device
      await http().post('/api/v1/auth/refresh').send({ refreshToken: res.body.refreshToken }).expect(200); // this device
    });

    it('rejects an unchanged or weak new password, and unauthenticated calls', async () => {
      const m = await member();
      await http().post('/api/v1/auth/change-password').set(m.auth).send({ currentPassword: PASSWORD, newPassword: PASSWORD }).expect(400);
      await http().post('/api/v1/auth/change-password').set(m.auth).send({ currentPassword: PASSWORD, newPassword: 'short' }).expect(400);
      await http().post('/api/v1/auth/change-password').send({ currentPassword: PASSWORD, newPassword: 'brand-new-password-1' }).expect(401);
    });

    it('works for the owner too', async () => {
      const s = await registerShop(app);
      await http().post('/api/v1/auth/change-password').set(s.auth).send({ currentPassword: PASSWORD, newPassword: 'owner-new-password-1' }).expect(200);
      await http().post('/api/v1/auth/login').send({ email: s.email, password: 'owner-new-password-1' }).expect(200);
    });
  });
});
