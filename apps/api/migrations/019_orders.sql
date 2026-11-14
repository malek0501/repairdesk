-- Online orders from the shop's public page, delivered by a delivery company, paid in cash on delivery (module "orders",
-- off by default; it needs the stock and public page modules).
--   parts.online / description / photo_version : a part sold online (its sell_price is the price), with at most ONE photo
--   orders        : one customer order, prices and totals frozen when it is placed
--   order_items   : what was ordered (name and unit price copied from the catalog at that moment)
--   order_events  : append-only history (who accepted, shipped… and when)
-- Stock is taken when the shop ACCEPTS an order and given back if it is cancelled or returned (part_moves 'sold' / 'unsold').

ALTER TABLE parts
  ADD COLUMN online        boolean NOT NULL DEFAULT false,
  ADD COLUMN description   text    NOT NULL DEFAULT '' CHECK (char_length(description) <= 300),
  ADD COLUMN photo_version bigint;
CREATE INDEX parts_online_idx ON parts (shop_id) WHERE online AND NOT archived;

ALTER TABLE part_moves DROP CONSTRAINT part_moves_reason_check;
ALTER TABLE part_moves ADD CONSTRAINT part_moves_reason_check
  CHECK (reason IN ('initial', 'import', 'purchase', 'adjust', 'return', 'used', 'unused', 'sold', 'unsold'));
ALTER TABLE part_moves ADD COLUMN order_id uuid;

ALTER TABLE shops ADD COLUMN order_counter integer NOT NULL DEFAULT 0;

CREATE TABLE orders (
  id             uuid PRIMARY KEY,
  shop_id        uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  number         integer     NOT NULL,
  status         text        NOT NULL DEFAULT 'new'
                 CHECK (status IN ('new', 'accepted', 'rejected', 'shipped', 'delivered', 'returned', 'cancelled')),
  customer_name  text        NOT NULL,
  customer_phone text        NOT NULL,
  region         text        NOT NULL,
  city           text        NOT NULL DEFAULT '',
  address        text        NOT NULL,
  note           text        NOT NULL DEFAULT '',
  subtotal       bigint      NOT NULL CHECK (subtotal >= 0),
  delivery_fee   bigint      NOT NULL CHECK (delivery_fee >= 0),
  total          bigint      NOT NULL CHECK (total >= 0),
  carrier        text        NOT NULL DEFAULT '',
  tracking       text        NOT NULL DEFAULT '',
  public_token   text        NOT NULL UNIQUE,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, number)
);
CREATE INDEX orders_shop_status_idx ON orders (shop_id, status, created_at DESC);
CREATE INDEX orders_shop_phone_idx ON orders (shop_id, customer_phone);

CREATE TABLE order_items (
  id         uuid PRIMARY KEY,
  shop_id    uuid    NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  order_id   uuid    NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  part_id    uuid    NOT NULL REFERENCES parts(id),
  name       text    NOT NULL,
  unit_price bigint  NOT NULL CHECK (unit_price >= 0),
  quantity   integer NOT NULL CHECK (quantity BETWEEN 1 AND 20)
);
CREATE INDEX order_items_order_idx ON order_items (order_id);

CREATE TABLE order_events (
  id          uuid PRIMARY KEY,
  shop_id     uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  order_id    uuid        NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  type        text        NOT NULL,
  from_status text,
  to_status   text,
  note        text,
  actor_id    uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_order_idx ON order_events (order_id, created_at);

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON orders       USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY tenant_isolation ON order_items  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY tenant_isolation ON order_events USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
GRANT SELECT, INSERT, UPDATE ON orders TO {{APP_ROLE}};
GRANT SELECT, INSERT         ON order_items TO {{APP_ROLE}};
GRANT SELECT, INSERT         ON order_events TO {{APP_ROLE}};   -- append-only history

-- Which shop takes orders at this page address (nothing unless the shop switched on its page AND orders AND stock).
CREATE FUNCTION public_order_shop(p_slug text)
RETURNS TABLE (shop_id uuid, country text, settings jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT s.id, s.country::text, s.settings FROM shops s
  WHERE s.slug = lower(p_slug)
    AND coalesce((s.settings->'modules'->>'publicPage')::boolean, false)
    AND coalesce((s.settings->'modules'->>'orders')::boolean, false)
    AND coalesce((s.settings->'modules'->>'stock')::boolean, false)
$$;

-- What the buyer sees from their order link: the order, never anyone else's data.
CREATE FUNCTION public_order_status(p_token text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT jsonb_build_object(
    'number', o.number, 'status', o.status, 'createdAt', o.created_at, 'updatedAt', o.updated_at,
    'subtotal', o.subtotal, 'deliveryFee', o.delivery_fee, 'total', o.total, 'carrier', o.carrier, 'tracking', o.tracking,
    'region', o.region, 'city', o.city,
    'shopName', s.name, 'shopSlug', s.slug, 'currency', s.currency, 'whatsapp', s.settings->'profile'->>'whatsapp',
    -- the page keeps the shop's own look
    'template', coalesce(s.settings->'profile'->>'template', 'atelier'), 'accent', coalesce(s.settings->'profile'->>'accent', 'amber'),
    'items', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'unitPrice', i.unit_price, 'quantity', i.quantity) ORDER BY i.name), '[]'::jsonb)
              FROM order_items i WHERE i.order_id = o.id)
  )
  FROM orders o JOIN shops s ON s.id = o.shop_id
  WHERE o.public_token = p_token
$$;

-- A product photo on the public page (only for a part that is online in a shop whose page is on).
CREATE FUNCTION public_product_photo(p_slug text, p_part uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT s.id FROM shops s JOIN parts p ON p.shop_id = s.id
  WHERE s.slug = lower(p_slug) AND p.id = p_part AND p.online AND NOT p.archived AND p.photo_version IS NOT NULL
    AND coalesce((s.settings->'modules'->>'publicPage')::boolean, false)
$$;

REVOKE ALL ON FUNCTION public_order_shop(text), public_order_status(text), public_product_photo(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_order_shop(text), public_order_status(text), public_product_photo(text, uuid) TO {{APP_ROLE}};

-- The public page also lists the products (when orders are on) and the delivery terms.
CREATE OR REPLACE FUNCTION public_shop_profile(p_slug text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT jsonb_build_object(
    'name', s.name,
    'slug', s.slug,
    'currency', s.currency,
    'locale', s.locale,
    'country', s.country,
    'profile', coalesce(s.settings->'profile', '{}'::jsonb),
    'warrantyDays', coalesce((s.settings->'repairs'->>'warrantyDays')::int, 30),
    'repairsDone', (SELECT count(*) FROM tickets t WHERE t.shop_id = s.id AND t.status = 'picked_up'),
    'rating', (SELECT round(avg(r.rating)::numeric, 1) FROM shop_reviews r WHERE r.shop_id = s.id AND r.status = 'approved'),
    'reviewsCount', (SELECT count(*) FROM shop_reviews r WHERE r.shop_id = s.id AND r.status = 'approved'),
    'reviews', CASE WHEN coalesce((s.settings->'profile'->>'reviews')::boolean, true) THEN (
      SELECT coalesce(jsonb_agg(jsonb_build_object('rating', x.rating, 'comment', x.comment, 'month', to_char(x.created_at, 'YYYY-MM')) ORDER BY x.created_at DESC), '[]'::jsonb)
      FROM (SELECT * FROM shop_reviews r WHERE r.shop_id = s.id AND r.status = 'approved' ORDER BY r.created_at DESC LIMIT 20) x
    ) ELSE '[]'::jsonb END,
    'orders', coalesce((s.settings->'modules'->>'orders')::boolean, false) AND coalesce((s.settings->'modules'->>'stock')::boolean, false),
    'orderSettings', coalesce(s.settings->'orders', '{}'::jsonb),
    'products', CASE WHEN coalesce((s.settings->'modules'->>'orders')::boolean, false) AND coalesce((s.settings->'modules'->>'stock')::boolean, false) THEN (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description, 'price', p.sell_price,
                                                   'inStock', p.stock > 0, 'photo', p.photo_version) ORDER BY p.name), '[]'::jsonb)
      FROM parts p WHERE p.shop_id = s.id AND p.online AND NOT p.archived AND p.sell_price IS NOT NULL
    ) ELSE '[]'::jsonb END
  )
  FROM shops s
  WHERE s.slug = lower(p_slug) AND coalesce((s.settings->'modules'->>'publicPage')::boolean, false)
$$;
