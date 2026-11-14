import { BadRequestException, Injectable } from '@nestjs/common';
import type { PerformanceQuery } from '@repairdesk/shared';
import type { PoolClient } from 'pg';
import { AuthUser } from '../auth/auth.types';
import { repairSettingsOf } from '../common/shop-settings';
import { DatabaseService } from '../database/database.service';

const DAY = 86_400_000;

/** The report period as shop-local days, checked (from ≤ to, at most one year). */
async function period(c: PoolClient, q: PerformanceQuery) {
  const shop = (await c.query('SELECT timezone, settings FROM shops LIMIT 1')).rows[0];
  const tz: string = shop?.timezone ?? 'UTC';
  const today = (await c.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [tz])).rows[0].d as string;
  const to = q.to ?? today;
  const from = q.from ?? new Date(new Date(to).getTime() - ((q.days ?? 30) - 1) * DAY).toISOString().slice(0, 10);
  if (from > to) throw new BadRequestException('"from" must not be after "to"');
  if ((new Date(to).getTime() - new Date(from).getTime()) / DAY > 366) throw new BadRequestException('The period cannot exceed one year');
  return { from, to, tz, settings: shop?.settings };
}

/**
 * Repairs finished in the period: the last time each one reached "Ready" inside it, credited to the assigned technician
 * (or, with nobody assigned, to whoever moved it to Ready). Shared by the team and margin reports.
 */
const DONE_CTE = `
  rng AS (
    SELECT ($1::date)::timestamp AT TIME ZONE $3 AS s, (($2::date + 1)::timestamp) AT TIME ZONE $3 AS e
  ), done AS (
    SELECT DISTINCT ON (e.ticket_id) e.ticket_id, coalesce(t.assigned_to, e.actor_id) AS actor_id, e.created_at AS at
      FROM ticket_events e JOIN tickets t ON t.id = e.ticket_id, rng
     WHERE e.type = 'status_changed' AND e.to_status = 'ready' AND e.created_at >= rng.s AND e.created_at < rng.e
     ORDER BY e.ticket_id, e.created_at DESC
  ), costed AS (
    SELECT d.ticket_id, d.actor_id, d.at, t.created_at, t.problem, t.number,
           coalesce(t.final_amount, t.estimate_amount, 0)::bigint AS price,
           (SELECT coalesce(sum(p.quantity * p.unit_cost), 0) FROM ticket_parts p WHERE p.ticket_id = d.ticket_id AND p.status = 'used')::bigint AS cost
      FROM done d JOIN tickets t ON t.id = d.ticket_id
  )`;

/**
 * Technician performance and margins. Assignment is mostly automatic (a technician is assigned to the repairs they register
 * or work on), so there is little data entry. Owner and managers only (reports:read).
 */
@Injectable()
export class ReportsService {
  constructor(private readonly db: DatabaseService) {}

  async technicians(user: AuthUser, q: PerformanceQuery) {
    return this.db.withTenant(user.shopId, async (c) => {
      const { from, to, tz } = await period(c, q);
      const { rows } = await c.query(
        `WITH ${DONE_CTE}, diag AS (
           SELECT coalesce(t.assigned_to, e.actor_id) AS actor_id, count(DISTINCT e.ticket_id)::int AS n
             FROM ticket_events e JOIN tickets t ON t.id = e.ticket_id, rng
            WHERE e.type = 'status_changed' AND e.to_status = 'diagnosed' AND e.created_at >= rng.s AND e.created_at < rng.e
            GROUP BY 1
         ), agg AS (
           SELECT actor_id, count(*)::int AS completed,
                  avg(extract(epoch FROM (at - created_at)) / 3600.0) AS avg_hours,
                  sum(price)::bigint AS revenue, sum(cost)::bigint AS parts_cost
             FROM costed GROUP BY actor_id
         ), worked AS (
           SELECT w.user_id, sum(extract(epoch FROM least(coalesce(w.ended_at, now()), rng.e) - greatest(w.started_at, rng.s)))::bigint AS seconds
             FROM ticket_work w, rng
            WHERE w.started_at < rng.e AND coalesce(w.ended_at, now()) > rng.s
            GROUP BY w.user_id
         ), load AS (
           SELECT assigned_to AS user_id, count(*)::int AS open_now,
                  count(*) FILTER (WHERE promised_at IS NOT NULL AND promised_at < now())::int AS late_now
             FROM tickets WHERE status NOT IN ('ready', 'picked_up', 'cancelled') AND assigned_to IS NOT NULL
            GROUP BY assigned_to
         )
         SELECT u.id, u.name, u.role, u.status,
                coalesce(a.completed, 0) AS completed, a.avg_hours, coalesce(a.revenue, 0) AS revenue, coalesce(a.parts_cost, 0) AS parts_cost,
                coalesce(g.n, 0) AS diagnosed, coalesce(w.seconds, 0) AS worked_seconds,
                coalesce(l.open_now, 0) AS open_now, coalesce(l.late_now, 0) AS late_now
           FROM users u
           LEFT JOIN agg a ON a.actor_id = u.id
           LEFT JOIN diag g ON g.actor_id = u.id
           LEFT JOIN worked w ON w.user_id = u.id
           LEFT JOIN load l ON l.user_id = u.id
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
        partsCost: Number(r.parts_cost),
        margin: Number(r.revenue) - Number(r.parts_cost),
        workedMinutes: Math.round(Number(r.worked_seconds) / 60),
        openNow: r.open_now as number,
        lateNow: r.late_now as number,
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
          partsCost: people.reduce((n, p) => n + p.partsCost, 0),
          avgHours: completed ? Math.round((weighted / completed) * 10) / 10 : null,
        },
      };
    });
  }

  /**
   * Margins of the repairs finished in the period: price (final, else quote) minus the purchase cost of the parts taken from
   * stock. By kind of repair (the start of the description, which the "common issues" buttons fill in, e.g. "Écran cassé")
   * and the repairs below the shop's minimum margin.
   */
  async margins(user: AuthUser, q: PerformanceQuery) {
    return this.db.withTenant(user.shopId, async (c) => {
      const { from, to, tz, settings } = await period(c, q);
      const minPct = repairSettingsOf(settings).minMarginPct;
      const byType = await c.query(
        `WITH ${DONE_CTE}
         SELECT lower(trim(split_part(problem, ',', 1))) AS kind, count(*)::int AS n, sum(price)::bigint AS revenue, sum(cost)::bigint AS cost
           FROM costed GROUP BY 1 ORDER BY count(*) DESC, sum(price) DESC LIMIT 12`,
        [from, to, tz],
      );
      const totals = await c.query(
        `WITH ${DONE_CTE} SELECT count(*)::int AS n, coalesce(sum(price), 0)::bigint AS revenue, coalesce(sum(cost), 0)::bigint AS cost FROM costed`,
        [from, to, tz],
      );
      const low = minPct > 0
        ? (await c.query(
            `WITH ${DONE_CTE}
             SELECT c.ticket_id AS id, c.number, d.brand, d.model, c.price, c.cost
               FROM costed c JOIN tickets t ON t.id = c.ticket_id JOIN devices d ON d.id = t.device_id
              WHERE c.price > 0 AND (c.price - c.cost) * 100 < c.price * $4
              ORDER BY (c.price - c.cost)::float8 / c.price LIMIT 20`,
            [from, to, tz, minPct],
          )).rows
        : [];
      const t = totals.rows[0];
      const revenue = Number(t.revenue);
      const cost = Number(t.cost);
      return {
        from,
        to,
        minMarginPct: minPct,
        totals: { repairs: t.n as number, revenue, partsCost: cost, margin: revenue - cost },
        byType: byType.rows.map((r) => ({ kind: r.kind as string, repairs: r.n as number, revenue: Number(r.revenue), partsCost: Number(r.cost), margin: Number(r.revenue) - Number(r.cost) })),
        lowMargin: low.map((r) => ({ id: r.id as string, number: r.number as number, device: `${r.brand} ${r.model}`, price: Number(r.price), partsCost: Number(r.cost) })),
      };
    });
  }
}
