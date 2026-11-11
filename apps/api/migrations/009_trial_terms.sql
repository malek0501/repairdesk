-- Per-shop trial terms chosen by the operator.
--   trial_days : length of the free trial (set on the invitation, applied when the shop registers)
--   grace_days : days of full access AFTER the period ends before the shop turns read-only.
--                NULL = the server default (BILLING_GRACE_DAYS); 0 = read-only the moment the period ends.
-- Both can be changed later for a given shop from the operator console.

ALTER TABLE shop_invites
  ADD COLUMN trial_days integer CHECK (trial_days BETWEEN 1 AND 365),
  ADD COLUMN grace_days integer CHECK (grace_days BETWEEN 0 AND 90);

ALTER TABLE shop_subscriptions
  ADD COLUMN grace_days integer CHECK (grace_days BETWEEN 0 AND 90);

-- Registration reads the terms of the invitation it just spent (inside the same transaction).
CREATE FUNCTION shop_invite_terms(p_shop uuid)
RETURNS TABLE (trial_days integer, grace_days integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT i.trial_days, i.grace_days FROM shop_invites i WHERE i.used_by_shop = p_shop $$;

-- Invitations carry the terms.
DROP FUNCTION admin_create_invite(uuid, text, text, integer);
CREATE FUNCTION admin_create_invite(p_admin uuid, p_hash text, p_note text, p_days integer, p_trial integer, p_grace integer)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  IF p_days < 1 OR p_days > 365 THEN RAISE EXCEPTION 'days out of range'; END IF;
  INSERT INTO shop_invites (id, code_hash, note, expires_at, trial_days, grace_days)
  VALUES (v_id, p_hash, p_note, now() + make_interval(days => p_days), p_trial, p_grace);
  PERFORM admin_log(p_admin, 'invite.created', NULL, jsonb_build_object('invite', v_id, 'note', p_note, 'trial_days', p_trial, 'grace_days', p_grace));
  RETURN v_id;
END $$;

DROP FUNCTION admin_list_invites();
CREATE FUNCTION admin_list_invites()
RETURNS TABLE (id uuid, note text, status text, expires_at timestamptz, shop_name text, created_at timestamptz, trial_days integer, grace_days integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT i.id, i.note,
         CASE WHEN i.used_at IS NOT NULL THEN 'used' WHEN i.expires_at <= now() THEN 'expired' ELSE 'unused' END,
         i.expires_at, s.name, i.created_at, i.trial_days, i.grace_days
  FROM shop_invites i LEFT JOIN shops s ON s.id = i.used_by_shop ORDER BY i.created_at DESC LIMIT 100
$$;

-- The shops list also shows each shop's own grace setting.
DROP FUNCTION admin_list_shops();
CREATE FUNCTION admin_list_shops()
RETURNS TABLE (shop_id uuid, name text, country text, created_at timestamptz, owner_name text, owner_email text,
               status text, plan_code text, current_period_end timestamptz, suspended_reason text,
               users_count integer, tickets_30d integer, last_activity timestamptz, grace_days integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT s.id, s.name, s.country::text, s.created_at, o.name, o.email,
         sub.status, sub.plan_code, sub.current_period_end, sub.suspended_reason,
         (SELECT count(*)::int FROM users u WHERE u.shop_id = s.id AND u.status = 'active'),
         (SELECT count(*)::int FROM tickets t WHERE t.shop_id = s.id AND t.created_at > now() - interval '30 days'),
         (SELECT max(a.created_at) FROM audit_log a WHERE a.shop_id = s.id),
         sub.grace_days
  FROM shops s
  JOIN shop_subscriptions sub ON sub.shop_id = s.id
  LEFT JOIN LATERAL (SELECT u.name, u.email FROM users u WHERE u.shop_id = s.id AND u.role = 'owner' ORDER BY u.created_at LIMIT 1) o ON true
  ORDER BY s.created_at DESC
$$;

-- Indicators honour each shop's own grace period.
CREATE OR REPLACE FUNCTION admin_kpis(p_grace_days integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  WITH s AS (
    SELECT sub.*, p.months, p.price_millimes,
      CASE
        WHEN sub.status = 'suspended' THEN 'suspended'
        WHEN sub.current_period_end >= now() THEN CASE WHEN sub.status = 'trial' THEN 'trial' ELSE 'active' END
        WHEN sub.status <> 'cancelled' AND sub.current_period_end + make_interval(days => coalesce(sub.grace_days, p_grace_days)) >= now() THEN 'past_due'
        ELSE 'read_only'
      END AS state
    FROM shop_subscriptions sub LEFT JOIN plans p ON p.code = sub.plan_code
  )
  SELECT jsonb_build_object(
    'shops',        (SELECT count(*) FROM s),
    'trial',        (SELECT count(*) FROM s WHERE state = 'trial'),
    'active',       (SELECT count(*) FROM s WHERE state = 'active'),
    'past_due',     (SELECT count(*) FROM s WHERE state = 'past_due'),
    'read_only',    (SELECT count(*) FROM s WHERE state = 'read_only'),
    'suspended',    (SELECT count(*) FROM s WHERE state = 'suspended'),
    'new_7d',       (SELECT count(*) FROM shops WHERE created_at > now() - interval '7 days'),
    'trials_ending_7d', (SELECT count(*) FROM s WHERE state = 'trial' AND current_period_end < now() + interval '7 days'),
    'mrr_millimes', (SELECT coalesce(sum(price_millimes / months), 0)::bigint FROM s WHERE state = 'active' AND plan_code IS NOT NULL),
    'revenue_30d_millimes', (SELECT coalesce(sum(amount_millimes), 0)::bigint FROM invoices WHERE paid_at > now() - interval '30 days')
  )
$$;

-- Change a shop's terms. p_days (optional) sets the end of the CURRENT trial to "today + p_days" (0 = ends now);
-- it only applies while the shop is on its trial (a paid period is never shortened by accident).
-- p_grace is always applied: NULL = server default, 0 = read-only as soon as the period ends.
CREATE FUNCTION admin_set_terms(p_admin uuid, p_shop uuid, p_days integer, p_grace integer, p_note text)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE v_sub shop_subscriptions%ROWTYPE;
BEGIN
  IF p_days IS NOT NULL AND (p_days < 0 OR p_days > 365) THEN RAISE EXCEPTION 'days out of range'; END IF;
  IF p_grace IS NOT NULL AND (p_grace < 0 OR p_grace > 90) THEN RAISE EXCEPTION 'grace out of range'; END IF;
  SELECT * INTO v_sub FROM shop_subscriptions WHERE shop_id = p_shop FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown shop'; END IF;
  IF p_days IS NOT NULL AND v_sub.status <> 'trial' THEN RAISE EXCEPTION 'nothing to change: the shop is not on its trial'; END IF;
  UPDATE shop_subscriptions
     SET grace_days = p_grace,
         current_period_end = CASE WHEN p_days IS NULL THEN current_period_end ELSE now() + make_interval(days => p_days) END,
         updated_at = now()
   WHERE shop_id = p_shop RETURNING * INTO v_sub;
  PERFORM admin_log(p_admin, 'subscription.terms_changed', p_shop,
    jsonb_build_object('trial_days_from_today', p_days, 'grace_days', p_grace, 'new_end', v_sub.current_period_end, 'note', p_note));
  RETURN v_sub.current_period_end;
END $$;

REVOKE ALL ON FUNCTION shop_invite_terms(uuid), admin_create_invite(uuid, text, text, integer, integer, integer),
  admin_list_invites(), admin_list_shops(), admin_kpis(integer), admin_set_terms(uuid, uuid, integer, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION shop_invite_terms(uuid), admin_create_invite(uuid, text, text, integer, integer, integer),
  admin_list_invites(), admin_list_shops(), admin_kpis(integer), admin_set_terms(uuid, uuid, integer, integer, text) TO {{APP_ROLE}};
