import { Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import {
  createUserSchema,
  resetPasswordSchema,
  updateUserSchema,
  type CreateUserInput,
  type ResetPasswordInput,
  type UpdateUserInput,
} from '@repairdesk/shared';
import { v7 as uuidv7 } from 'uuid';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodValidationPipe } from '../common/zod.pipe';
import { DatabaseService } from '../database/database.service';

const COLUMNS = 'id, name, email, role, status, created_at';

@Injectable()
export class UsersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  list(user: AuthUser) {
    return this.db.withTenant(user.shopId, async (c) => (await c.query(`SELECT ${COLUMNS} FROM users ORDER BY created_at`)).rows);
  }

  async create(actor: AuthUser, input: CreateUserInput) {
    const id = uuidv7();
    const hash = await this.auth.hashPassword(input.password);
    try {
      return await this.db.withTenant(actor.shopId, async (c) => {
        const { rows } = await c.query(
          `INSERT INTO users (id, shop_id, name, email, password_hash, role) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${COLUMNS}`,
          [id, actor.shopId, input.name, input.email, hash, input.role],
        );
        await this.audit.record(c, { shopId: actor.shopId, actorId: actor.userId, action: 'user.created', entity: 'user', entityId: id, meta: { role: input.role } });
        return rows[0];
      });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new ConflictException('Email already registered');
      throw err;
    }
  }

  /**
   * Change a member's role or enable/disable them. The owner account (and the caller's own account) can never be
   * modified here, so a shop can never end up without a working owner. Disabling also revokes every refresh token,
   * so the person cannot get a new access token; an already-issued access token expires within its short TTL.
   */
  async update(actor: AuthUser, id: string, input: UpdateUserInput) {
    return this.db.withTenant(actor.shopId, async (c) => {
      const t = await this.lockTarget(c, actor, id);
      const sets: string[] = [];
      const params: unknown[] = [];
      for (const [col, val] of [['role', input.role], ['status', input.status]] as const) {
        if (val === undefined) continue;
        params.push(val);
        sets.push(`${col} = $${params.length}`);
      }
      params.push(id);
      const { rows } = await c.query(`UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING ${COLUMNS}`, params);
      if (input.status === 'disabled') {
        await c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
      }
      await this.audit.record(c, {
        shopId: actor.shopId, actorId: actor.userId, action: 'user.updated', entity: 'user', entityId: id,
        meta: { from: { role: t.role, status: t.status }, to: input },
      });
      return rows[0];
    });
  }

  /** Owner sets a new password for a member (e.g. they forgot it). Signs the member out everywhere. */
  async resetPassword(actor: AuthUser, id: string, input: ResetPasswordInput) {
    const hash = await this.auth.hashPassword(input.password);
    await this.db.withTenant(actor.shopId, async (c) => {
      await this.lockTarget(c, actor, id);
      await c.query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, hash]);
      await c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
      await this.audit.record(c, { shopId: actor.shopId, actorId: actor.userId, action: 'user.password_reset', entity: 'user', entityId: id });
    });
  }

  private async lockTarget(c: import('pg').PoolClient, actor: AuthUser, id: string) {
    const { rows } = await c.query('SELECT id, role, status FROM users WHERE id = $1 FOR UPDATE', [id]);
    const t = rows[0];
    if (!t) throw new NotFoundException('User not found'); // also what another shop's user looks like (RLS)
    if (t.role === 'owner' || t.id === actor.userId) throw new ForbiddenException('The owner account cannot be modified here');
    return t as { id: string; role: string; status: string };
  }
}

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @RequirePermissions('users:manage')
  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.users.list(user);
  }

  @RequirePermissions('users:manage')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createUserSchema)) body: CreateUserInput) {
    return this.users.create(user, body);
  }

  @RequirePermissions('users:manage')
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(updateUserSchema)) body: UpdateUserInput) {
    return this.users.update(user, id, body);
  }

  @RequirePermissions('users:manage')
  @Post(':id/password')
  async resetPassword(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(resetPasswordSchema)) body: ResetPasswordInput) {
    await this.users.resetPassword(user, id, body);
    return { ok: true };
  }
}

@Module({ controllers: [UsersController], providers: [UsersService] })
export class UsersModule {}
