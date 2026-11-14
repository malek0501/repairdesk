-- The shop's own photos on its public page: at most ONE per image place ("hero", "shop"), stored as files
-- (<shop id>/<site namespace>/<slot>.jpg, overwritten when replaced). shops.settings.profile.uploads.<slot> holds the
-- upload time, used to bust caches. The public page reads a photo only while the page is switched on.

CREATE FUNCTION public_shop_image(p_slug text, p_slot text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT s.id FROM shops s
  WHERE s.slug = lower(p_slug)
    AND coalesce((s.settings->'modules'->>'publicPage')::boolean, false)
    AND p_slot IN ('hero', 'shop')
    AND (s.settings->'profile'->'uploads'->>p_slot) IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public_shop_image(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_shop_image(text, text) TO {{APP_ROLE}};
