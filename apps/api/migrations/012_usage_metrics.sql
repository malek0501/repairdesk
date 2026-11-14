-- Product usage metrics for the operator console (docs/plan-produit.md, "Métriques").
-- Aggregated COUNTS across all shops only: no customer, device or message content ever leaves this function.
--   weeks                     : last 8 weeks (Monday start, server time zone): registered shops, shops that did something, repairs created
--   activated / never_used    : shops that created at least one repair / none yet
--   median_hours_to_first     : median time between registration and the first repair (activation speed)
--   tickets_30d, with_promised_30d, with_photos_30d : feature adoption on repairs created in the last 30 days
--   whatsapp_opened_30d       : messages opened in WhatsApp by the shops (all kinds)
--   reminded_90d / collected_after_reminder_90d : ready devices that got a pick-up reminder, and how many were then collected
--   cohort_3m / cohort_3m_active : shops registered more than 90 days ago, and how many of them did something in the last 30 days

CREATE FUNCTION admin_usage_metrics()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  WITH weeks AS (
    SELECT generate_series(date_trunc('week', now()) - interval '7 weeks', date_trunc('week', now()), interval '1 week') AS ws
  ),
  first_ticket AS (
    SELECT s.id, s.created_at, min(t.created_at) AS first_at
    FROM shops s LEFT JOIN tickets t ON t.shop_id = s.id
    GROUP BY s.id, s.created_at
  ),
  recent AS (
    SELECT t.id, t.promised_at FROM tickets t WHERE t.created_at > now() - interval '30 days'
  ),
  reminded AS (
    SELECT e.ticket_id, min(e.created_at) AS at FROM ticket_events e
    WHERE e.type = 'whatsapp_opened' AND e.note = 'pickup_reminder' AND e.created_at > now() - interval '90 days'
    GROUP BY e.ticket_id
  )
  SELECT jsonb_build_object(
    'weeks', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'week', w.ws::date,
        'shops', (SELECT count(*) FROM shops s WHERE s.created_at < w.ws + interval '1 week'),
        'active_shops', (SELECT count(DISTINCT e.shop_id) FROM ticket_events e WHERE e.created_at >= w.ws AND e.created_at < w.ws + interval '1 week'),
        'tickets', (SELECT count(*) FROM tickets t WHERE t.created_at >= w.ws AND t.created_at < w.ws + interval '1 week')
      ) ORDER BY w.ws), '[]'::jsonb)
      FROM weeks w
    ),
    'activated', (SELECT count(*) FROM first_ticket WHERE first_at IS NOT NULL),
    'never_used', (SELECT count(*) FROM first_ticket WHERE first_at IS NULL),
    'median_hours_to_first', (
      SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first_at - created_at)::float8) / 3600)::numeric, 1)
      FROM first_ticket WHERE first_at IS NOT NULL
    ),
    'tickets_30d', (SELECT count(*) FROM recent),
    'with_promised_30d', (SELECT count(*) FROM recent WHERE promised_at IS NOT NULL),
    'with_photos_30d', (SELECT count(*) FROM recent r WHERE EXISTS (SELECT 1 FROM ticket_photos p WHERE p.ticket_id = r.id AND p.status = 'uploaded')),
    'whatsapp_opened_30d', (SELECT count(*) FROM ticket_events e WHERE e.type = 'whatsapp_opened' AND e.created_at > now() - interval '30 days'),
    'reminded_90d', (SELECT count(*) FROM reminded),
    'collected_after_reminder_90d', (
      SELECT count(*) FROM reminded r WHERE EXISTS (
        SELECT 1 FROM ticket_events e WHERE e.ticket_id = r.ticket_id AND e.type = 'status_changed' AND e.to_status = 'picked_up' AND e.created_at > r.at)
    ),
    'cohort_3m', (SELECT count(*) FROM shops s WHERE s.created_at < now() - interval '90 days'),
    'cohort_3m_active', (
      SELECT count(*) FROM shops s WHERE s.created_at < now() - interval '90 days'
        AND EXISTS (SELECT 1 FROM ticket_events e WHERE e.shop_id = s.id AND e.created_at > now() - interval '30 days')
    )
  )
$$;
REVOKE ALL ON FUNCTION admin_usage_metrics() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_usage_metrics() TO {{APP_ROLE}};
