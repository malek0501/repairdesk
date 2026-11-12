import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { normalizeInviteCode, RegisterShopInput, Role } from '@repairdesk/shared';
import * as argon2 from 'argon2';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { PoolClient } from 'pg';
import { v7 as uuidv7 } from 'uuid';
import { AuditService } from '../audit/audit.service';
import { BillingService } from '../billing/billing.service';
import { AppConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';
import { MailService } from '../mail/mail.service';
import type { MailLocale } from '../mail/mail-templates';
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
  email_verified: boolean;
}

type CodePurpose = 'verify_email' | 'reset_password';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const LOCALES: MailLocale[] = ['fr', 'ar', 'en'];
const asLocale = (l: unknown, fallback: MailLocale = 'fr'): MailLocale => (LOCALES.includes(l as MailLocale) ? (l as MailLocale) : fallback);

/** Email codes: 6 digits, valid 15 minutes, 5 wrong tries, a new one at most every 60 s and 6 per hour. */
export const CODE_TTL_MINUTES = 15;
export const CODE_MAX_ATTEMPTS = 5;
export const CODE_RESEND_SECONDS = 60;
export const CODE_MAX_PER_HOUR = 6;

const tooMany = (retryAfterSeconds?: number) =>
  new HttpException({ statusCode: 429, code: 'code_rate_limited', retryAfterSeconds, message: 'Please wait before asking for another code' }, HttpStatus.TOO_MANY_REQUESTS);
const badCode = (code: 'code_invalid' | 'code_expired' | 'code_attempts') =>
  new BadRequestException({ statusCode: 400, code, message: code === 'code_attempts' ? 'Too many wrong codes: ask for a new one' : 'Invalid or expired code' });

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
    private readonly mail: MailService,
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

    let result: { shopId: string; userId: string; code: string } & TokenPair;
    try {
      result = await this.db.withTenant(shopId, async (c) => {
        await c.query(
          `INSERT INTO shops (id, name, country, currency, locale, timezone, settings, phone) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [shopId, input.shopName, input.country, input.currency, input.locale, input.timezone, JSON.stringify({ notifications: { enabled: this.config.env.NOTIFY_DEFAULT_AUTOMATIC } }), input.ownerPhone],
        );
        // The owner starts with an UNCONFIRMED email: the app stays locked until they type the code we email them.
        await c.query(
          `INSERT INTO users (id, shop_id, name, email, password_hash, role, email_verified_at) VALUES ($1,$2,$3,$4,$5,'owner',NULL)`,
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
        const code = await this.createCode(c, shopId, userId, 'verify_email');
        const tokens = await this.issueTokens(c, { userId, shopId, role: 'owner', emailVerified: false }, uuidv7());
        return { shopId, userId, code, ...tokens };
      });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new ConflictException('Email already registered');
      throw err;
    }
    // After the commit: a mail failure must not undo the registration (the owner can ask for a new code).
    this.mail.sendInBackground(input.email, 'verify_email', asLocale(input.locale), { name: input.ownerName, code: result.code });
    const { code: _code, ...out } = result;
    return out;
  }

  async login(email: string, password: string): Promise<TokenPair> {
    const user = await this.findByEmail(email);

    this.dummyHash ??= this.hashPassword('dummy-password-for-timing');
    const valid = await argon2.verify(user?.password_hash ?? (await this.dummyHash), password).catch(() => false);
    if (!user || !valid || user.status !== 'active') throw new UnauthorizedException('Invalid credentials');

    return this.db.withTenant(user.shop_id, async (c) => {
      await this.audit.record(c, { shopId: user.shop_id, actorId: user.id, action: 'auth.login', entity: 'user', entityId: user.id });
      return this.issueTokens(c, { userId: user.id, shopId: user.shop_id, role: user.role, emailVerified: user.email_verified }, uuidv7());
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
        `SELECT t.*, u.role, u.status, u.email_verified_at IS NOT NULL AS email_verified FROM refresh_tokens t JOIN users u ON u.id = t.user_id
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
      const tokens = await this.issueTokens(c, { userId: row.user_id, shopId, role: row.role, emailVerified: row.email_verified }, row.family_id);
      return { tokens };
    });

    if ('error' in outcome) throw new UnauthorizedException();
    return outcome.tokens;
  }

  /** Current user plus their shop's display settings (used by the web app shell). */
  async me(shopId: string, userId: string) {
    return this.db.withTenant(shopId, async (c) => {
      const { rows } = await c.query(
        `SELECT u.id AS user_id, u.name AS user_name, u.email, u.role, u.email_verified_at IS NOT NULL AS email_verified,
                s.id AS shop_id, s.name AS shop_name, s.country, s.currency, s.locale, s.timezone, s.phone
         FROM users u JOIN shops s ON s.id = u.shop_id WHERE u.id = $1`,
        [userId],
      );
      if (!rows[0]) throw new UnauthorizedException();
      const r = rows[0];
      const subscription = await this.billing.current(c);
      return {
        subscription,
        user: { id: r.user_id, name: r.user_name, email: r.email, role: r.role, emailVerified: r.email_verified },
        shop: { id: r.shop_id, name: r.shop_name, country: r.country.trim(), currency: r.currency.trim(), locale: r.locale, timezone: r.timezone, phone: r.phone as string | null },
      };
    });
  }

  /** The owner updates the phone number the operator uses to reach them. */
  async setShopPhone(user: { userId: string; shopId: string }, phone: string) {
    await this.db.withTenant(user.shopId, async (c) => {
      await c.query('UPDATE shops SET phone = $2 WHERE id = $1', [user.shopId, phone]);
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'shop.phone_changed', entity: 'shop', entityId: user.shopId });
    });
    return { phone };
  }

  // ------------------------------------------------------------------ email verification

  /** The signed-in owner types the code from the email. Returns fresh tokens that unlock the app. */
  async verifyEmail(user: { userId: string; shopId: string; role: Role }, code: string): Promise<TokenPair> {
    const outcome = await this.db.withTenant(user.shopId, async (c) => {
      const already = (await c.query('SELECT email_verified_at FROM users WHERE id = $1', [user.userId])).rows[0];
      if (!already) return { error: badCode('code_invalid') };
      if (!already.email_verified_at) {
        const check = await this.consumeCode(c, user.userId, 'verify_email', code);
        if (check) return { error: check };
        await c.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [user.userId]);
        await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'auth.email_verified', entity: 'user', entityId: user.userId });
      }
      return { tokens: await this.issueTokens(c, { ...user, emailVerified: true }, uuidv7()) };
    });
    if ('error' in outcome) throw outcome.error;
    return outcome.tokens;
  }

  /** "Send me a new code". Rate limited per account. */
  async resendVerification(user: { userId: string; shopId: string }): Promise<{ sent: boolean }> {
    const out = await this.db.withTenant(user.shopId, async (c) => {
      const u = (await c.query(`SELECT u.name, u.email, u.email_verified_at, s.locale FROM users u JOIN shops s ON s.id = u.shop_id WHERE u.id = $1`, [user.userId])).rows[0];
      if (!u || u.email_verified_at) return null;
      const wait = await this.cooldown(c, user.userId, 'verify_email');
      if (wait) throw tooMany(wait);
      return { ...u, code: await this.createCode(c, user.shopId, user.userId, 'verify_email') };
    });
    if (!out) return { sent: false };
    await this.mail.send(out.email, 'verify_email', asLocale(out.locale), { name: out.name, code: out.code });
    return { sent: true };
  }

  // ------------------------------------------------------------------ forgotten password

  /**
   * Always answers the same way, whether the email exists or not, and sends in the background so the response time
   * does not reveal it either. A code is sent only to an active account, at most once a minute.
   */
  async forgotPassword(email: string, locale?: string): Promise<{ ok: true }> {
    const user = await this.findByEmail(email);
    if (!user || user.status !== 'active') return { ok: true };
    const out = await this.db.withTenant(user.shop_id, async (c) => {
      if (await this.cooldown(c, user.id, 'reset_password')) return null;
      const shopLocale = (await c.query('SELECT locale FROM shops WHERE id = $1', [user.shop_id])).rows[0]?.locale;
      return { code: await this.createCode(c, user.shop_id, user.id, 'reset_password'), locale: asLocale(locale, asLocale(shopLocale)) };
    });
    if (out) this.mail.sendInBackground(user.email, 'reset_password', out.locale, { name: user.name, code: out.code });
    return { ok: true };
  }

  /**
   * Sets a new password with the emailed code. Signs out every device (all refresh tokens revoked) and confirms the
   * email address (the person just proved they read it). The person then signs in with the new password.
   */
  async resetPassword(email: string, code: string, newPassword: string, locale?: string): Promise<{ ok: true }> {
    const user = await this.findByEmail(email);
    if (!user || user.status !== 'active') throw badCode('code_invalid');
    const hash = await this.hashPassword(newPassword);
    const outcome = await this.db.withTenant(user.shop_id, async (c) => {
      const check = await this.consumeCode(c, user.id, 'reset_password', code);
      if (check) return { error: check };
      await c.query('UPDATE users SET password_hash = $2, email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1', [user.id, hash]);
      await c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [user.id]);
      await c.query(`UPDATE email_codes SET used_at = now() WHERE user_id = $1 AND purpose = 'reset_password' AND used_at IS NULL`, [user.id]);
      await this.audit.record(c, { shopId: user.shop_id, actorId: user.id, action: 'auth.password_reset', entity: 'user', entityId: user.id });
      return { locale: asLocale(locale, asLocale((await c.query('SELECT locale FROM shops WHERE id = $1', [user.shop_id])).rows[0]?.locale)) };
    });
    if ('error' in outcome) throw outcome.error;
    this.mail.sendInBackground(user.email, 'password_changed', outcome.locale, { name: user.name });
    return { ok: true };
  }

  /**
   * A signed-in user changes their own password. Requires the current one (so a stolen session cannot lock the
   * owner out), signs out every other device by revoking all refresh tokens, and returns a fresh token pair so
   * the current device stays signed in.
   */
  async changePassword(user: { userId: string; shopId: string }, currentPassword: string, newPassword: string): Promise<TokenPair> {
    const row = await this.db.withTenant(user.shopId, async (c) => (await c.query('SELECT password_hash, role, status, email_verified_at IS NOT NULL AS email_verified FROM users WHERE id = $1', [user.userId])).rows[0]);
    if (!row || row.status !== 'active') throw new UnauthorizedException();
    // 400, not 401: a wrong current password must not look like an expired session to the web app.
    if (!(await argon2.verify(row.password_hash, currentPassword).catch(() => false))) throw new BadRequestException('Current password is incorrect');
    const hash = await this.hashPassword(newPassword);

    return this.db.withTenant(user.shopId, async (c) => {
      await c.query('UPDATE users SET password_hash = $2 WHERE id = $1', [user.userId, hash]);
      await c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [user.userId]);
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'auth.password_changed', entity: 'user', entityId: user.userId });
      return this.issueTokens(c, { userId: user.userId, shopId: user.shopId, role: row.role as Role, emailVerified: row.email_verified }, uuidv7());
    });
  }

  async logout(shopId: string, userId: string) {
    await this.db.withTenant(shopId, (c) =>
      c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]),
    );
  }

  // ------------------------------------------------------------------ internals

  private async findByEmail(email: string): Promise<LoginRow | undefined> {
    return (await this.db.pool.query<LoginRow>('SELECT * FROM auth_find_user_by_email($1)', [email])).rows[0];
  }

  /** Only an HMAC (keyed with a server secret) is stored: a leaked database does not reveal live codes. */
  private hashCode(userId: string, purpose: CodePurpose, code: string) {
    return createHmac('sha256', this.config.env.DATA_ENCRYPTION_KEY).update(`${userId}:${purpose}:${code}`).digest('hex');
  }

  /** Seconds to wait before another code may be sent, or 0. */
  private async cooldown(c: PoolClient, userId: string, purpose: CodePurpose): Promise<number> {
    const { rows } = await c.query(
      `SELECT count(*)::int AS n, max(created_at) AS last FROM email_codes
       WHERE user_id = $1 AND purpose = $2 AND created_at > now() - interval '1 hour'`,
      [userId, purpose],
    );
    const { n, last } = rows[0];
    if (!last) return 0;
    const since = (Date.now() - new Date(last).getTime()) / 1000;
    if (since < CODE_RESEND_SECONDS) return Math.ceil(CODE_RESEND_SECONDS - since);
    if (n >= CODE_MAX_PER_HOUR) return Math.max(1, Math.ceil(3600 - since));
    return 0;
  }

  /** Creates a new code (older unused ones of the same purpose stop working) and returns it in clear, once. */
  private async createCode(c: PoolClient, shopId: string, userId: string, purpose: CodePurpose): Promise<string> {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await c.query(`UPDATE email_codes SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`, [userId, purpose]);
    await c.query(
      `INSERT INTO email_codes (id, shop_id, user_id, purpose, code_hash, expires_at) VALUES ($1,$2,$3,$4,$5, now() + make_interval(mins => $6))`,
      [uuidv7(), shopId, userId, purpose, this.hashCode(userId, purpose, code), CODE_TTL_MINUTES],
    );
    return code;
  }

  /**
   * Checks a typed code against the latest one. Returns undefined when it matches (and spends it), otherwise the error
   * to throw. Callers RETURN that error out of the transaction (and throw it afterwards) so the counted wrong try is
   * committed, not rolled back.
   */
  private async consumeCode(c: PoolClient, userId: string, purpose: CodePurpose, code: string): Promise<HttpException | undefined> {
    const row = (
      await c.query(
        `SELECT id, code_hash, attempts, expires_at < now() AS expired FROM email_codes
         WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [userId, purpose],
      )
    ).rows[0];
    if (!row) return badCode('code_invalid');
    if (row.expired) return badCode('code_expired');
    if (row.attempts >= CODE_MAX_ATTEMPTS) return badCode('code_attempts');
    const a = Buffer.from(this.hashCode(userId, purpose, code));
    const b = Buffer.from(row.code_hash);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      await c.query('UPDATE email_codes SET attempts = attempts + 1 WHERE id = $1', [row.id]);
      return badCode(row.attempts + 1 >= CODE_MAX_ATTEMPTS ? 'code_attempts' : 'code_invalid');
    }
    await c.query('UPDATE email_codes SET used_at = now() WHERE id = $1', [row.id]);
    return undefined;
  }

  private async issueTokens(
    c: PoolClient,
    u: { userId: string; shopId: string; role: Role; emailVerified: boolean },
    familyId: string,
  ): Promise<TokenPair> {
    const payload: AccessTokenPayload = { sub: u.userId, shop: u.shopId, role: u.role, ...(u.emailVerified ? {} : { ev: false as const }) };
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
