import { BadRequestException, Injectable } from '@nestjs/common';
import type { PerformanceQuery } from '@repairdesk/shared';
import { AuthUser } from '../auth/auth.types';
import { DatabaseService } from '../database/database.service';

const DAY = 86_400_000;

/**
 * Technician performance. A repair is credited to its assigned technician; when nobody is assigned, to the person who moved it
 * to "Ready" (the last time it got there inside the period). Diagnostics are credited the same way. Assignment is mostly
 * automatic (a technician is assigned to the repairs they register or work on), so there is little data entry.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly db: DatabaseService) {}

  async technicians(user: AuthUser, q: PerformanceQuery) {
    return this.db.withTenant(user.shopId, async (c) => {
      const tz: string = (await c.query('SELECT timezone FROM shops LIMIT 1')).rows[0]?.timezone ?? 'UTC';
      const today = (await c.query("SELECT (now() AT TIME ZONE $1)::date::text AS d", [tz])).rows[0].d as string;
      const to = q.to ?? today;
      const from = q.from ?? new Date(new Date(to).getTime() - ((q.days ?? 30) - 1) * DAY).toISOString().slice(0, 10);
      if (from > to) throw new BadRequestException('"from" must not be after "to"');
      if ((new Date(to).getTime() - new Date(from).getTime()) / DAY > 366) throw new BadRequestException('The period cannot exceed one year');

      const { rows } = await c.query(
        `WITH rng AS (
           SELECT ($1::date)::timestamp AT TIME ZONE $3 AS s, (($2::date + 1)::timestamp) AT TIME ZONE $3 AS e
         ), done AS (
           SELECT DISTINCT ON (e.ticket_id) e.ticket_id, coalesce(t.assigned_to, e.actor_id) AS actor_id, e.created_at AS at
             FROM ticket_events e JOIN tickets t ON t.id = e.ticket_id, rng
            WHERE e.type = 'status_changed' AND e.to_status = 'ready' AND e.created_at >= rng.s AND e.created_at < rng.e
            ORDER BY e.ticket_id, e.created_at DESC
         ), diag AS (
           SELECT coalesce(t.assigned_to, e.actor_id) AS actor_id, count(DISTINCT e.ticket_id)::int AS n
             FROM ticket_events e JOIN tickets t ON t.id = e.ticket_id, rng
            WHERE e.type = 'status_changed' AND e.to_status = 'diagnosed' AND e.created_at >= rng.s AND e.created_at < rng.e
            GROUP BY 1
         ), agg AS (
           SELECT d.actor_id, count(*)::int AS completed,
                  avg(extract(epoch FROM (d.at - t.created_at)) / 3600.0) AS avg_hours,
                  coalesce(sum(coalesce(t.final_amount, t.estimate_amount)), 0)::bigint AS revenue
             FROM done d JOIN tickets t ON t.id = d.ticket_id
            GROUP BY d.actor_id
         )
         SELECT u.id, u.name, u.role, u.status,
                coalesce(a.completed, 0) AS completed, a.avg_hours, coalesce(a.revenue, 0) AS revenue, coalesce(g.n, 0) AS diagnosed
           FROM users u
           LEFT JOIN agg a ON a.actor_id = u.id
           LEFT JOIN diag g ON g.actor_id = u.id
          WHERE u.role <> 'cashier' AND (u.status = 'active' OR a.completed > 0 OR g.n > 0)
          ORDER BY coalesce(a.completed, 0) DESC, coalesce(g.n, 0) DESC, u.name`,
        [from, to, tz],
      );
      const people = rows.map((r) => ({
        id: r.id as string,
        name: r.name as string,
        role: r.role as string,
        active: r.status === 'active',
        completed: r.completed as number,
        diagnosed: r.diagnosed as number,
        avgHours: r.avg_hours === null ? null : Math.round(Number(r.avg_hours) * 10) / 10,
        revenue: Number(r.revenue),
      }));
      const completed = people.reduce((n, p) => n + p.completed, 0);
      const weighted = people.reduce((n, p) => n + (p.avgHours ?? 0) * p.completed, 0);
      return {
        from,
        to,
        people,
        totals: {
          completed,
          diagnosed: people.reduce((n, p) => n + p.diagnosed, 0),
          revenue: people.reduce((n, p) => n + p.revenue, 0),
          avgHours: completed ? Math.round((weighted / completed) * 10) / 10 : null,
        },
      };
    });
  }
}
