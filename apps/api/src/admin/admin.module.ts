import {
  BadRequestException,
  Body,
  CanActivate,
  Controller,
  createParamDecorator,
  ExecutionContext,
  Get,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Throttle } from '@nestjs/throttler';
import {
  accessState,
  adminExtendSchema,
  adminInviteSchema,
  adminLoginSchema,
  adminPaymentSchema,
  adminSuspendSchema,
  adminTermsSchema,
  normalizeInviteCode,
  type AdminLoginInput,
} from '@repairdesk/shared';
import * as argon2 from 'argon2';
import { createHash, createHmac, randomBytes } from 'crypto';
import { Public } from '../auth/decorators';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodValidationPipe } from '../common/zod.pipe';
import { CryptoService } from '../common/crypto.service';
import { AppConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';
import { verifyTotp } from './totp';

// ---------------------------------------------------------------------------------------------------------------
// The operator console API. Completely separate from shop accounts:
//  - its own table of admins (no shop, no role), password + a one-time code from an authenticator app (both required),
//  - its own token, signed with a DIFFERENT key (derived from the server secret), valid 30 minutes, no refresh,
//  - it can only do what the SQL functions in migration 006 allow: shop-level data (names, owner contact, counts,
//    subscription state, invoices). It has no way to read customers, repairs, devices, photos or messages, and there
//    is no "log in as the shop" feature.
// Every change is written to the platform audit log by the database function itself.
// ---------------------------------------------------------------------------------------------------------------

const ADMIN_TOKEN_TTL_SECONDS = 30 * 60;
const strict = { default: { limit: Number(process.env.AUTH_RATE_LIMIT_PER_MIN) || 10, ttl: 60_000 } };
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

interface AdminRequestUser {
  adminId: string;
  name: string;
}

@Injectable()
export class AdminService {
  private dummyHash?: Promise<string>;
  private readonly signingKey: string;

  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
    private readonly crypto: CryptoService,
  ) {
    // Different key from shop tokens: a shop token can never be accepted here, and vice versa.
    this.signingKey = createHmac('sha256', config.env.JWT_ACCESS_SECRET).update('repairdesk-admin-token-v1').digest('hex');
  }

  async login(input: AdminLoginInput) {
    const { rows } = await this.db.pool.query('SELECT * FROM admin_find_by_email($1)', [input.email]);
    const admin = rows[0];
    this.dummyHash ??= argon2.hash('dummy-password-for-timing', { type: argon2.argon2id });
    const passwordOk = await argon2.verify(admin?.password_hash ?? (await this.dummyHash), input.password).catch(() => false);
    // One generic error for every failure (unknown email, wrong password, wrong code, disabled): nothing to learn from it.
    const fail = () => new UnauthorizedException('Invalid credentials');
    if (!admin || !passwordOk || admin.status !== 'active') throw fail();

    const step = verifyTotp(this.crypto.decrypt(admin.totp_secret), input.code);
    if (step === null) throw fail();
    // A code works once: a shoulder-surfed code cannot be replayed.
    const fresh = (await this.db.pool.query('SELECT admin_use_totp_step($1, $2) AS ok', [admin.id, step])).rows[0].ok;
    if (!fresh) throw fail();

    await this.db.pool.query('SELECT admin_log($1, $2, NULL, $3)', [admin.id, 'admin.login', '{}']);
    const accessToken = await this.jwt.signAsync({ sub: admin.id, kind: 'admin' }, { secret: this.signingKey, expiresIn: ADMIN_TOKEN_TTL_SECONDS });
    return { accessToken, expiresIn: ADMIN_TOKEN_TTL_SECONDS, name: admin.name };
  }

  async authenticate(token: string): Promise<AdminRequestUser> {
    const p = await this.jwt.verifyAsync<{ sub: string; kind: string }>(token, { secret: this.signingKey, algorithms: ['HS256'] });
    if (p.kind !== 'admin') throw new Error('not an admin token');
    // Checked on every request: disabling an admin takes effect immediately, not when the token expires.
    const { rows } = await this.db.pool.query('SELECT * FROM admin_find_by_id($1)', [p.sub]);
    if (!rows[0] || rows[0].status !== 'active') throw new Error('disabled');
    return { adminId: rows[0].id, name: rows[0].name };
  }

  private q(sql: string, params: unknown[] = []) {
    return this.db.pool.query(sql, params);
  }

  async overview() {
    const grace = this.config.env.BILLING_GRACE_DAYS;
    const kpis = (await this.q('SELECT admin_kpis($1) AS k', [grace])).rows[0].k;
    const shops = (await this.q('SELECT * FROM admin_list_shops()')).rows.map((r) => ({
      id: r.shop_id,
      name: r.name,
      country: r.country,
      createdAt: r.created_at,
      ownerName: r.owner_name,
      ownerEmail: r.owner_email,
      planCode: r.plan_code,
      suspendedReason: r.suspended_reason,
      users: r.users_count,
      tickets30d: r.tickets_30d,
      lastActivity: r.last_activity,
      graceDays: r.grace_days as number | null,
      phone: r.phone as string | null,
      ownerEmailVerified: r.owner_email_verified as boolean,
      access: accessState({ status: r.status, currentPeriodEnd: r.current_period_end }, r.grace_days ?? grace),
    }));
    const plans = (await this.q('SELECT code, name, months, price_millimes FROM plans WHERE active ORDER BY months')).rows;
    return { kpis, shops, plans, graceDays: grace };
  }

  /** Product usage across all shops: aggregated counts only (see migration 012). */
  async metrics() {
    return (await this.q('SELECT admin_usage_metrics() AS m')).rows[0].m;
  }

  async invoices(shopId: string) {
    return (await this.q('SELECT id, number, plan_code, period_start, period_end, amount_millimes, method, reference, paid_at FROM admin_invoices($1)', [shopId])).rows;
  }

  private async wrap<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      const m = (e as Error).message;
      if (/unknown (shop|plan)|nothing to change/.test(m)) throw new NotFoundException(m);
      if (/out of range|violates/.test(m)) throw new BadRequestException(m);
      throw e;
    }
  }

  extend(admin: AdminRequestUser, shopId: string, days: number, note: string) {
    return this.wrap(async () => ({ periodEnd: (await this.q('SELECT admin_extend($1,$2,$3,$4) AS e', [admin.adminId, shopId, days, note])).rows[0].e }));
  }

  setTerms(admin: AdminRequestUser, shopId: string, trialDays: number | null, graceDays: number | null, note: string) {
    return this.wrap(async () => ({
      periodEnd: (await this.q('SELECT admin_set_terms($1,$2,$3,$4,$5) AS e', [admin.adminId, shopId, trialDays, graceDays, note])).rows[0].e,
    }));
  }

  suspend(admin: AdminRequestUser, shopId: string, suspend: boolean, reason: string) {
    return this.wrap(async () => {
      await this.q('SELECT admin_set_suspended($1,$2,$3,$4)', [admin.adminId, shopId, suspend, reason]);
      return { ok: true };
    });
  }

  recordPayment(admin: AdminRequestUser, shopId: string, p: { plan: string; amountMillimes?: number; method: string; reference: string; paidAt?: string }) {
    return this.wrap(async () => ({
      invoiceId: (await this.q('SELECT admin_record_payment($1,$2,$3,$4,$5,$6,$7) AS id', [admin.adminId, shopId, p.plan, p.amountMillimes ?? null, p.method, p.reference, p.paidAt ?? null])).rows[0].id,
    }));
  }

  audit() {
    return this.q('SELECT * FROM admin_audit(200)').then((r) =>
      r.rows.map((x) => ({ id: x.id, admin: x.admin_name, action: x.action, shopId: x.shop_id, shop: x.shop_name, meta: x.meta, at: x.created_at })),
    );
  }

  async invites() {
    return (await this.q('SELECT * FROM admin_list_invites()')).rows.map((i) => ({ id: i.id, note: i.note, status: i.status, expiresAt: i.expires_at, shop: i.shop_name, createdAt: i.created_at, trialDays: i.trial_days as number | null, graceDays: i.grace_days as number | null }));
  }

  async createInvite(admin: AdminRequestUser, note: string, days: number, trialDays: number | null, graceDays: number | null) {
    const bytes = randomBytes(15);
    const chars = Array.from(bytes, (b) => ALPHABET[b % 32]);
    const code = [0, 5, 10].map((i) => chars.slice(i, i + 5).join('')).join('-');
    const id = (await this.q('SELECT admin_create_invite($1,$2,$3,$4,$5,$6) AS id', [admin.adminId, sha256(normalizeInviteCode(code)), note, days, trialDays, graceDays])).rows[0].id;
    // Shown once, here: only its hash is stored.
    return { id, code, registerPath: `/register?invite=${code}` };
  }

  async revokeInvite(admin: AdminRequestUser, id: string) {
    const ok = (await this.q('SELECT admin_revoke_invite($1,$2) AS ok', [admin.adminId, id])).rows[0].ok;
    if (!ok) throw new NotFoundException('Nothing to revoke');
    return { ok: true };
  }
}

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly admins: AdminService) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const [scheme, token] = (req.headers.authorization as string | undefined)?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException();
    try {
      req.admin = await this.admins.authenticate(token);
      return true;
    } catch {
      throw new UnauthorizedException();
    }
  }
}

const CurrentAdmin = createParamDecorator((_d: unknown, ctx: ExecutionContext): AdminRequestUser => ctx.switchToHttp().getRequest().admin);

// @Public() only switches OFF the shop-user guard; AdminGuard protects everything here except login.
@Public()
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Throttle(strict)
  @HttpCode(200)
  @Post('login')
  login(@Body(new ZodValidationPipe(adminLoginSchema)) body: AdminLoginInput) {
    return this.admin.login(body);
  }

  @UseGuards(AdminGuard)
  @Get('overview')
  overview() {
    return this.admin.overview();
  }

  @UseGuards(AdminGuard)
  @Get('metrics')
  metrics() {
    return this.admin.metrics();
  }

  @UseGuards(AdminGuard)
  @Get('shops/:id/invoices')
  invoices(@Param('id', new ParseUuidPipe()) id: string) {
    return this.admin.invoices(id);
  }

  @UseGuards(AdminGuard)
  @HttpCode(200)
  @Post('shops/:id/extend')
  extend(@CurrentAdmin() a: AdminRequestUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(adminExtendSchema)) b: { days: number; note: string }) {
    return this.admin.extend(a, id, b.days, b.note);
  }

  @UseGuards(AdminGuard)
  @HttpCode(200)
  @Post('shops/:id/terms')
  terms(@CurrentAdmin() a: AdminRequestUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(adminTermsSchema)) b: { trialDays?: number | null; graceDays?: number | null; note: string }) {
    return this.admin.setTerms(a, id, b.trialDays ?? null, b.graceDays ?? null, b.note);
  }

  @UseGuards(AdminGuard)
  @HttpCode(200)
  @Post('shops/:id/suspend')
  suspend(@CurrentAdmin() a: AdminRequestUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(adminSuspendSchema)) b: { suspend: boolean; reason: string }) {
    return this.admin.suspend(a, id, b.suspend, b.reason);
  }

  @UseGuards(AdminGuard)
  @Post('shops/:id/payments')
  payment(@CurrentAdmin() a: AdminRequestUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(adminPaymentSchema)) b: Parameters<AdminService['recordPayment']>[2]) {
    return this.admin.recordPayment(a, id, b);
  }

  @UseGuards(AdminGuard)
  @Get('audit')
  audit() {
    return this.admin.audit();
  }

  @UseGuards(AdminGuard)
  @Get('invites')
  invites() {
    return this.admin.invites();
  }

  @UseGuards(AdminGuard)
  @Post('invites')
  createInvite(@CurrentAdmin() a: AdminRequestUser, @Body(new ZodValidationPipe(adminInviteSchema)) b: { note: string; days: number; trialDays?: number | null; graceDays?: number | null }) {
    return this.admin.createInvite(a, b.note, b.days, b.trialDays ?? null, b.graceDays ?? null);
  }

  @UseGuards(AdminGuard)
  @HttpCode(200)
  @Post('invites/:id/revoke')
  revokeInvite(@CurrentAdmin() a: AdminRequestUser, @Param('id', new ParseUuidPipe()) id: string) {
    return this.admin.revokeInvite(a, id);
  }
}

@Module({ imports: [JwtModule.register({})], controllers: [AdminController], providers: [AdminService, AdminGuard, CryptoService] })
export class AdminModule {}
