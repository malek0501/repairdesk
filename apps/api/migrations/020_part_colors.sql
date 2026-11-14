-- Colours of an article: each colour is a part of its own (its own stock, moves, alerts, photo), linked to the article
-- by variant_of. The article holds the shared details (name, price, description, online); a colour may have its own
-- selling price. An article that has colours keeps no stock of its own.

ALTER TABLE parts
  ADD COLUMN variant_of    uuid REFERENCES parts(id) ON DELETE CASCADE,
  ADD COLUMN variant_label text CHECK (char_length(variant_label) BETWEEN 1 AND 40),
  ADD COLUMN variant_color text CHECK (variant_color ~ '^#[0-9a-fA-F]{6}$');
ALTER TABLE parts ADD CONSTRAINT parts_variant_label_chk CHECK ((variant_of IS NULL) = (variant_label IS NULL));
CREATE UNIQUE INDEX parts_variant_unique ON parts (variant_of, lower(variant_label)) WHERE NOT archived;
CREATE INDEX parts_variant_of_idx ON parts (variant_of) WHERE variant_of IS NOT NULL;

-- The colour ordered, frozen with the order like the name and the price.
ALTER TABLE order_items ADD COLUMN variant_label text;

-- What the buyer sees from their order link (now with the colour of each item).
CREATE OR REPLACE FUNCTION public_order_status(p_token text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT jsonb_build_object(
    'number', o.number, 'status', o.status, 'createdAt', o.created_at, 'updatedAt', o.updated_at,
    'subtotal', o.subtotal, 'deliveryFee', o.delivery_fee, 'total', o.total, 'carrier', o.carrier, 'tracking', o.tracking,
    'region', o.region, 'city', o.city,
    'shopName', s.name, 'shopSlug', s.slug, 'currency', s.currency, 'whatsapp', s.settings->'profile'->>'whatsapp',
    'template', coalesce(s.settings->'profile'->>'template', 'atelier'), 'accent', coalesce(s.settings->'profile'->>'accent', 'amber'),
    'items', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'variant', i.variant_label, 'unitPrice', i.unit_price, 'quantity', i.quantity) ORDER BY i.name, i.variant_label), '[]'::jsonb)
              FROM order_items i WHERE i.order_id = o.id)
  )
  FROM orders o JOIN shops s ON s.id = o.shop_id
  WHERE o.public_token = p_token
$$;

-- A product photo on the public page: an online article, or a colour of an online article.
CREATE OR REPLACE FUNCTION public_product_photo(p_slug text, p_part uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT s.id FROM shops s JOIN parts p ON p.shop_id = s.id LEFT JOIN parts g ON g.id = p.variant_of
  WHERE s.slug = lower(p_slug) AND p.id = p_part AND NOT p.archived AND p.photo_version IS NOT NULL
    AND (CASE WHEN p.variant_of IS NULL THEN p.online ELSE g.online AND NOT g.archived END)
    AND coalesce((s.settings->'modules'->>'publicPage')::boolean, false)
$$;

-- The public page lists the articles; an article with colours carries them (each with its price, stock and photo).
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
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', p.id, 'name', p.name, 'description', p.description, 'price', p.sell_price, 'photo', p.photo_version,
               'inStock', CASE WHEN v.colors IS NULL THEN p.stock > 0 ELSE v.any_stock END,
               'colors', coalesce(v.colors, '[]'::jsonb)
             ) ORDER BY p.name), '[]'::jsonb)
      FROM parts p
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object('id', c.id, 'label', c.variant_label, 'color', c.variant_color,
                                            'price', coalesce(c.sell_price, p.sell_price), 'inStock', c.stock > 0, 'photo', c.photo_version)
                         ORDER BY c.variant_label) AS colors,
               bool_or(c.stock > 0) AS any_stock
        FROM parts c WHERE c.variant_of = p.id AND NOT c.archived
      ) v ON true
      WHERE p.shop_id = s.id AND p.variant_of IS NULL AND p.online AND NOT p.archived AND p.sell_price IS NOT NULL
    ) ELSE '[]'::jsonb END
  )
  FROM shops s
  WHERE s.slug = lower(p_slug) AND coalesce((s.settings->'modules'->>'publicPage')::boolean, false)
$$;
