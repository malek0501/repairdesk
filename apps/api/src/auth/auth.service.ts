import { BadRequestException, ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { normalizeInviteCode, RegisterShopInput, Role } from '@repairdesk/shared';
import * as argon2 from 'argon2';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { PoolClient } from 'pg';
import { v7 as uuidv7 } from 'uuid';
import { AuditService } from '../audit/audit.service';
import { BillingService } from '../billing/billing.service';
import { AppConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';
import { AccessTokenPayload } from './auth.types';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

interface LoginRow {
  id: string;
  shop_id: string;
  name: string;
  email: string;
  password_hash: string;
  role: Role;
  status: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

@Injectable()
export class AuthService {
  // Verified against when the email is unknown, so response time doesn't reveal which emails exist.
  private dummyHash?: Promise<string>;

  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
    private readonly audit: AuditService,
    private readonly billing: BillingService,
  ) {}

  hashPassword(password: string) {
    return argon2.hash(password, { type: argon2.argon2id });
  }

  get registrationMode() {
    return this.config.env.REGISTRATION_MODE;
  }

  async registerShop(input: RegisterShopInput) {
    const inviteRequired = this.config.env.REGISTRATION_MODE === 'invite';
    // Cheap early rejection (no password hashing for obvious junk); the real check is atomic, further below.
    if (inviteRequired && !input.inviteCode) throw new ForbiddenException('An invitation code is required');
    const shopId = uuidv7();
    const userId = uuidv7();
    const passwordHash = await this.hashPassword(input.password);

    try {
      return await this.db.withTenant(shopId, async (c) => {
        await c.query(
          `INSERT INTO shops (id, name, country, currency, locale, timezone, settings) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [shopId, input.shopName, input.country, input.currency, input.locale, input.timezone, JSON.stringify({ notifications: { enabled: this.config.env.NOTIFY_DEFAULT_AUTOMATIC } })],
        );
        await c.query(
          `INSERT INTO users (id, shop_id, name, email, password_hash, role) VALUES ($1,$2,$3,$4,$5,'owner')`,
          [userId, shopId, input.ownerName, input.email, passwordHash],
        );
        if (inviteRequired) {
          // Spent in the SAME transaction: an invalid code rolls the whole registration back, a valid one cannot be reused.
          const code = createHash('sha256').update(normalizeInviteCode(input.inviteCode!)).digest('hex');
          const ok = (await c.query('SELECT consume_shop_invite($1, $2) AS ok', [code, shopId])).rows[0].ok;
          if (!ok) throw new ForbiddenException('Invalid or expired invitation code');
        }
        await this.billing.startTrial(c, shopId);
        await this.audit.record(c, { shopId, actorId: userId, action: 'shop.registered', entity: 'shop', entityId: shopId });
        const tokens = await this.issueTokens(c, { userId, shopId, role: 'owner' }, uuidv7());
        return { shopId, userId, ...tokens };
      });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new ConflictException('Email already registered');
      throw err;
    }
  }

  async login(email: string, password: string): Promise<TokenPair> {
    const { rows } = await this.db.pool.query<LoginRow>('SELECT * FROM auth_find_user_by_email($1)', [email]);
    const user = rows[0];

    this.dummyHash ??= this.hashPassword('dummy-password-for-timing');
    const valid = await argon2.verify(user?.password_hash ?? (await this.dummyHash), password).catch(() => false);
    if (!user || !valid || user.status !== 'active') throw new UnauthorizedException('Invalid credentials');

    return this.db.withTenant(user.shop_id, async (c) => {
      await this.audit.record(c, { shopId: user.shop_id, actorId: user.id, action: 'auth.login', entity: 'user', entityId: user.id });
      return this.issueTokens(c, { userId: user.id, shopId: user.shop_id, role: user.role }, uuidv7());
    });
  }

  /**
   * Refresh token format: `<shopId>.<tokenId>.<secret>`. The shop id lets us set the tenant
   * context before looking the token up. Only a SHA-256 of the secret is stored.
   * Each token is single-use; presenting a used one revokes the entire family (theft detection).
   */
  async refresh(refreshToken: string): Promise<TokenPair> {
    const [shopId, tokenId, secret] = refreshToken.split('.');
    if (!secret || !UUID_RE.test(shopId) || !UUID_RE.test(tokenId)) throw new UnauthorizedException();

    const outcome = await this.db.withTenant(shopId, async (c) => {
      const { rows } = await c.query(
        `SELECT t.*, u.role, u.status FROM refresh_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.id = $1 FOR UPDATE OF t`,
        [tokenId],
      );
      const row = rows[0];
      const a = Buffer.from(sha256(secret));
      const b = Buffer.from(row?.token_hash ?? '0'.repeat(64));
      if (!row || a.length !== b.length || !timingSafeEqual(a, b)) return { error: true as const };

      if (row.revoked_at) {
        // Reuse of an already-rotated token: assume theft and kill the whole family.
        await c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL', [row.family_id]);
        return { error: true as const };
      }
      if (row.expires_at < new Date() || row.status !== 'active') return { error: true as const };

      await c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [tokenId]);
      const tokens = await this.issueTokens(c, { userId: row.user_id, shopId, role: row.role }, row.family_id);
      return { tokens };
    });

    if ('error' in outcome) throw new UnauthorizedException();
    return outcome.tokens;
  }

  /** Current user plus their shop's display settings (used by the web app shell). */
  async me(shopId: string, userId: string) {
    return this.db.withTenant(shopId, async (c) => {
      const { rows } = await c.query(
        `SELECT u.id AS user_id, u.name AS user_name, u.email, u.role,
                s.id AS shop_id, s.name AS shop_name, s.country, s.currency, s.locale, s.timezone
         FROM users u JOIN shops s ON s.id = u.shop_id WHERE u.id = $1`,
        [userId],
      );
      if (!rows[0]) throw new UnauthorizedException();
      const r = rows[0];
      const subscription = await this.billing.current(c);
      return {
        subscription,
        user: { id: r.user_id, name: r.user_name, email: r.email, role: r.role },
        shop: { id: r.shop_id, name: r.shop_name, country: r.country.trim(), currency: r.currency.trim(), locale: r.locale, timezone: r.timezone },
      };
    });
  }

  /**
   * A signed-in user changes their own password. Requires the current one (so a stolen session cannot lock the
   * owner out), signs out every other device by revoking all refresh tokens, and returns a fresh token pair so
   * the current device stays signed in.
   */
  async changePassword(user: { userId: string; shopId: string }, currentPassword: string, newPassword: string): Promise<TokenPair> {
    const row = await this.db.withTenant(user.shopId, async (c) => (await c.query('SELECT password_hash, role, status FROM users WHERE id = $1', [user.userId])).rows[0]);
    if (!row || row.status !== 'active') throw new UnauthorizedException();
    // 400, not 401: a wrong current password must not look like an expired session to the web app.
    if (!(await argon2.verify(row.password_hash, currentPassword).catch(() => false))) throw new BadRequestException('Current password is incorrect');
    const hash = await this.hashPassword(newPassword);

    return this.db.withTenant(user.shopId, async (c) => {
      await c.query('UPDATE users SET password_hash = $2 WHERE id = $1', [user.userId, hash]);
      await c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [user.userId]);
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'auth.password_changed', entity: 'user', entityId: user.userId });
      return this.issueTokens(c, { userId: user.userId, shopId: user.shopId, role: row.role as Role }, uuidv7());
    });
  }

  async logout(shopId: string, userId: string) {
    await this.db.withTenant(shopId, (c) =>
      c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]),
    );
  }

  private async issueTokens(
    c: PoolClient,
    u: { userId: string; shopId: string; role: Role },
    familyId: string,
  ): Promise<TokenPair> {
    const payload: AccessTokenPayload = { sub: u.userId, shop: u.shopId, role: u.role };
    const accessToken = await this.jwt.signAsync(payload);

    const tokenId = uuidv7();
    const secret = randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + this.config.env.REFRESH_TTL_DAYS * 86_400_000);
    await c.query(
      `INSERT INTO refresh_tokens (id, shop_id, user_id, family_id, token_hash, expires_at) VALUES ($1,$2,$3,$4,$5,$6)`,
      [tokenId, u.shopId, u.userId, familyId, sha256(secret), expires],
    );
    return { accessToken, refreshToken: `${u.shopId}.${tokenId}.${secret}`, expiresIn: this.config.env.ACCESS_TTL_SECONDS };
  }
}
