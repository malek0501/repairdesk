-- The shop's public page also shows two facts customers trust, both computed from the shop's real data:
--   warrantyDays : the shop's default warranty (shops.settings.repairs.warrantyDays; 30 when never changed)
--   repairsDone  : repairs handed back to customers (shown by the page only from 20 on, rounded down)
-- Still nothing about any customer, and still nothing at all unless the shop switched its page on.

CREATE OR REPLACE FUNCTION public_shop_profile(p_slug text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT jsonb_build_object(
    'name', s.name,
    'slug', s.slug,
    'currency', s.currency,
    'locale', s.locale,
    'profile', coalesce(s.settings->'profile', '{}'::jsonb),
    'warrantyDays', coalesce((s.settings->'repairs'->>'warrantyDays')::int, 30),
    'repairsDone', (SELECT count(*) FROM tickets t WHERE t.shop_id = s.id AND t.status = 'picked_up'),
    'rating', (SELECT round(avg(r.rating)::numeric, 1) FROM shop_reviews r WHERE r.shop_id = s.id AND r.status = 'approved'),
    'reviewsCount', (SELECT count(*) FROM shop_reviews r WHERE r.shop_id = s.id AND r.status = 'approved'),
    'reviews', CASE WHEN coalesce((s.settings->'profile'->>'reviews')::boolean, true) THEN (
      SELECT coalesce(jsonb_agg(jsonb_build_object('rating', x.rating, 'comment', x.comment, 'month', to_char(x.created_at, 'YYYY-MM')) ORDER BY x.created_at DESC), '[]'::jsonb)
      FROM (SELECT * FROM shop_reviews r WHERE r.shop_id = s.id AND r.status = 'approved' ORDER BY r.created_at DESC LIMIT 20) x
    ) ELSE '[]'::jsonb END
  )
  FROM shops s
  WHERE s.slug = lower(p_slug) AND coalesce((s.settings->'modules'->>'publicPage')::boolean, false)
$$;
