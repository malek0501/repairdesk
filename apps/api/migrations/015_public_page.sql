-- Phase 5: the shop's public page (module "publicPage", off by default) and customer reviews moderated by the shop.
--   shops.slug        : the page address /s/<slug>, chosen by the owner
--   shops.settings.profile : address, hours, about, WhatsApp number, maps link, indicative prices, show reviews (jsonb)
--   shop_reviews      : one review per finished repair, given from its tracking page; shown only once approved by the shop

ALTER TABLE shops ADD COLUMN slug text UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$');

CREATE TABLE shop_reviews (
  id          uuid PRIMARY KEY,
  shop_id     uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  ticket_id   uuid        NOT NULL UNIQUE REFERENCES tickets(id) ON DELETE CASCADE,
  rating      integer     NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment     text        NOT NULL DEFAULT '' CHECK (char_length(comment) <= 500),
  status      text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  moderated_at timestamptz,
  moderated_by uuid
);
CREATE INDEX shop_reviews_shop_idx ON shop_reviews (shop_id, status, created_at DESC);

ALTER TABLE shop_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON shop_reviews USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
GRANT SELECT, UPDATE ON shop_reviews TO {{APP_ROLE}};   -- inserted only through public_submit_review()

-- What anyone can see at /s/<slug>: nothing at all unless the shop switched its page on. Never customer data:
-- reviews carry no name, only the rating, the comment and the month.
CREATE FUNCTION public_shop_profile(p_slug text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT jsonb_build_object(
    'name', s.name,
    'slug', s.slug,
    'currency', s.currency,
    'locale', s.locale,
    'profile', coalesce(s.settings->'profile', '{}'::jsonb),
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

-- The tracking page also learns whether the shop has a public page (link to it) and whether a review can be left.
DROP FUNCTION public_ticket_status(text);
CREATE FUNCTION public_ticket_status(p_token text)
RETURNS TABLE (number integer, status text, brand text, model text, shop_name text, promised_at timestamptz, updated_at timestamptz,
               warranty_until timestamptz, shop_slug text, can_review boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$
  SELECT t.number, t.status, d.brand, d.model, s.name, t.promised_at, t.updated_at,
         CASE WHEN t.status = 'picked_up' AND t.warranty_days > 0 THEN
           (SELECT max(e.created_at) FROM ticket_events e
             WHERE e.ticket_id = t.id AND e.type = 'status_changed' AND e.to_status = 'picked_up') + make_interval(days => t.warranty_days)
         END,
         CASE WHEN coalesce((s.settings->'modules'->>'publicPage')::boolean, false) THEN s.slug END,
         t.status = 'picked_up' AND coalesce((s.settings->'modules'->>'publicPage')::boolean, false)
           AND NOT EXISTS (SELECT 1 FROM shop_reviews r WHERE r.ticket_id = t.id)
  FROM tickets t
  JOIN devices d ON d.id = t.device_id
  JOIN shops s ON s.id = t.shop_id
  WHERE t.public_token = p_token
$$;
REVOKE ALL ON FUNCTION public_ticket_status(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_ticket_status(text) TO {{APP_ROLE}};

-- The customer rates a finished repair from its tracking link (the unguessable token is the proof they were the customer).
-- Returns: ok | not_found | not_finished | already.
CREATE FUNCTION public_submit_review(p_token text, p_rating integer, p_comment text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE v_ticket uuid; v_shop uuid; v_status text; v_on boolean;
BEGIN
  SELECT t.id, t.shop_id, t.status, coalesce((s.settings->'modules'->>'publicPage')::boolean, false)
    INTO v_ticket, v_shop, v_status, v_on
    FROM tickets t JOIN shops s ON s.id = t.shop_id WHERE t.public_token = p_token;
  IF v_ticket IS NULL OR NOT v_on THEN RETURN 'not_found'; END IF;
  IF v_status <> 'picked_up' THEN RETURN 'not_finished'; END IF;
  IF p_rating < 1 OR p_rating > 5 OR char_length(p_comment) > 500 THEN RAISE EXCEPTION 'invalid review'; END IF;
  INSERT INTO shop_reviews (id, shop_id, ticket_id, rating, comment) VALUES (gen_random_uuid(), v_shop, v_ticket, p_rating, p_comment)
    ON CONFLICT (ticket_id) DO NOTHING;
  IF NOT FOUND THEN RETURN 'already'; END IF;
  RETURN 'ok';
END
$$;

REVOKE ALL ON FUNCTION public_shop_profile(text), public_submit_review(text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_shop_profile(text), public_submit_review(text, integer, text) TO {{APP_ROLE}};
