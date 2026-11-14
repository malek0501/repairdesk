import { BadRequestException, Controller, Get, HttpCode, Injectable, NotFoundException, Param, Post } from '@nestjs/common';
import { PoolClient } from 'pg';
import { v7 as uuidv7 } from 'uuid';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { assertModule } from '../common/shop-settings';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { DatabaseService } from '../database/database.service';

/**
 * Work timer (optional module "timer"): start / stop on the repair you work on. One running timer per person; starting
 * a new one stops the previous one, so a forgotten timer never counts twice.
 */
@Injectable()
export class TimerService {
  constructor(private readonly db: DatabaseService) {}

  private async summary(c: PoolClient, user: AuthUser, ticketId: string) {
    const { rows } = await c.query(
      `SELECT coalesce(sum(extract(epoch FROM coalesce(w.ended_at, now()) - w.started_at)), 0)::bigint AS seconds,
              (SELECT w2.started_at FROM ticket_work w2 WHERE w2.ticket_id = $1 AND w2.user_id = $2 AND w2.ended_at IS NULL) AS my_running_since,
              (SELECT json_agg(json_build_object('name', u.name, 'since', w3.started_at))
                 FROM ticket_work w3 JOIN users u ON u.id = w3.user_id WHERE w3.ticket_id = $1 AND w3.ended_at IS NULL) AS running
       FROM ticket_work w WHERE w.ticket_id = $1`,
      [ticketId, user.userId],
    );
    const r = rows[0];
    return { totalMinutes: Math.round(Number(r.seconds) / 60), mySince: r.my_running_since as string | null, running: (r.running ?? []) as Array<{ name: string; since: string }> };
  }

  async get(user: AuthUser, ticketId: string) {
    return this.db.withTenant(user.shopId, (c) => this.summary(c, user, ticketId));
  }

  async start(user: AuthUser, ticketId: string) {
    return this.db.withTenant(user.shopId, async (c) => {
      await assertModule(c, user.shopId, 'timer');
      const t = (await c.query('SELECT status FROM tickets WHERE id = $1', [ticketId])).rows[0];
      if (!t) throw new NotFoundException('Ticket not found');
      if (['picked_up', 'cancelled'].includes(t.status)) throw new BadRequestException('This repair is closed');
      await c.query('UPDATE ticket_work SET ended_at = now() WHERE user_id = $1 AND ended_at IS NULL', [user.userId]);
      await c.query('INSERT INTO ticket_work (id, shop_id, ticket_id, user_id) VALUES ($1,$2,$3,$4)', [uuidv7(), user.shopId, ticketId, user.userId]);
      return this.summary(c, user, ticketId);
    });
  }

  async stop(user: AuthUser, ticketId: string) {
    return this.db.withTenant(user.shopId, async (c) => {
      await c.query('UPDATE ticket_work SET ended_at = now() WHERE user_id = $1 AND ticket_id = $2 AND ended_at IS NULL', [user.userId, ticketId]);
      return this.summary(c, user, ticketId);
    });
  }

  /** Closing a repair stops every timer still running on it (called in the status-change transaction). */
  static async stopAllOn(c: PoolClient, ticketId: string) {
    await c.query('UPDATE ticket_work SET ended_at = now() WHERE ticket_id = $1 AND ended_at IS NULL', [ticketId]);
  }
}

@Controller('tickets/:ticketId/timer')
export class TimerController {
  constructor(private readonly timer: TimerService) {}

  @RequirePermissions('tickets:read')
  @Get()
  get(@CurrentUser() user: AuthUser, @Param('ticketId', new ParseUuidPipe()) ticketId: string) {
    return this.timer.get(user, ticketId);
  }

  @RequirePermissions('tickets:write')
  @HttpCode(200)
  @Post('start')
  start(@CurrentUser() user: AuthUser, @Param('ticketId', new ParseUuidPipe()) ticketId: string) {
    return this.timer.start(user, ticketId);
  }

  @RequirePermissions('tickets:write')
  @HttpCode(200)
  @Post('stop')
  stop(@CurrentUser() user: AuthUser, @Param('ticketId', new ParseUuidPipe()) ticketId: string) {
    return this.timer.stop(user, ticketId);
  }
}
