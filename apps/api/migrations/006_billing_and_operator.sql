-- Billing (one subscription per shop) and the operator console (platform admins).
--
-- Money is stored as integer MILLIMES (1 TND = 1000 millimes), never as floats.
-- The access STATE (trial / active / past_due / read_only / suspended) is not stored: it is computed from
-- status + current_period_end + the grace period, so nothing has to run at midnight and nothing can drift.
--
-- Shops can READ their own subscription and invoices (row level security) but can never write them: only the
-- operator functions below can, and those are reachable only through the separate admin login.

-- ---------------------------------------------------------------- plans (global, read-only for the app)
CREATE TABLE plans (
  code            text PRIMARY KEY,
  name            text        NOT NULL,
  months          integer     NOT NULL CHECK (months BETWEEN 1 AND 24),
  price_millimes  integer     NOT NULL CHECK (price_millimes >= 0),
  active          boolean     NOT NULL DEFAULT true
);
-- PLACEHOLDER prices: to be validated with the pilot shops. Change them with plain SQL (UPDATE plans ...).
INSERT INTO plans (code, name, months, price_millimes) VALUES
  ('monthly', 'Mensuel', 1, 49000),
  ('annual',  'Annuel',  12, 490000);

-- ---------------------------------------------------------------- subscriptions
CREATE TABLE shop_subscriptions (
  shop_id             uuid PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  status              text        NOT NULL CHECK (status IN ('trial', 'active', 'suspended', 'cancelled')),
  plan_code           text        REFERENCES plans(code),
  current_period_end  timestamptz NOT NULL,
  suspended_reason    text,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE SEQUENCE invoice_number_seq;
CREATE TABLE invoices (
  id               uuid PRIMARY KEY,
  shop_id          uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  number           text        NOT NULL UNIQUE,            -- RD-2026-000123, gapless per year is NOT guaranteed (see accountant note in README)
  plan_code        text        NOT NULL REFERENCES plans(code),
  period_start     timestamptz NOT NULL,
  period_end       timestamptz NOT NULL,
  amount_millimes  integer     NOT NULL CHECK (amount_millimes >= 0),
  currency         char(3)     NOT NULL DEFAULT 'TND',
  method           text        NOT NULL CHECK (method IN ('cash', 'transfer', 'card', 'wallet', 'other')),
  reference        text        NOT NULL DEFAULT '',
  paid_at          timestamptz NOT NULL,
  created_by       uuid,                                   -- platform admin
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoices_shop_idx ON invoices (shop_id, paid_at DESC);

ALTER TABLE shop_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices           ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON shop_subscriptions FOR SELECT USING (shop_id = current_shop_id());
CREATE POLICY tenant_insert ON shop_subscriptions FOR INSERT WITH CHECK (shop_id = current_shop_id());
CREATE POLICY tenant_read ON invoices FOR SELECT USING (shop_id = current_shop_id());

GRANT SELECT ON plans TO {{APP_ROLE}};
GRANT SELECT, INSERT ON shop_subscriptions TO {{APP_ROLE}};   -- INSERT only so registration can start the trial
GRANT SELECT ON invoices TO {{APP_ROLE}};                     -- read only

-- Every shop that already exists gets a fresh 30-day trial (nobody is locked out by this migration).
INSERT INTO shop_subscriptions (shop_id, status, current_period_end)
SELECT id, 'trial', now() + interval '30 days' FROM shops;

-- ---------------------------------------------------------------- platform admins
-- Not tenant data and no privileges for the app role: reachable only through the SECURITY DEFINER functions below.
CREATE TABLE platform_admins (
  id               uuid PRIMARY KEY,
  email            text        NOT NULL,
  name             text        NOT NULL,
  password_hash    text        NOT NULL,
  totp_secret      text        NOT NULL,                   -- AES-256-GCM encrypted by the API
  totp_last_step   bigint      NOT NULL DEFAULT 0,         -- blocks replay of a one-time code
  status           text        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX platform_admins_email_key ON platform_admins (lower(email));

CREATE TABLE platform_audit_log (
  id          uuid PRIMARY KEY,
  admin_id    uuid,
  action      text        NOT NULL,
  shop_id     uuid,
  meta        jsonb       NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_audit_created_idx ON platform_audit_log (created_at DESC);

CREATE FUNCTION admin_find_by_email(p_email text)
RETURNS TABLE (id uuid, name text, email text, password_hash text, totp_secret text, totp_last_step bigint, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT a.id, a.name, a.email, a.password_hash, a.totp_secret, a.totp_last_step, a.status
   FROM platform_admins a WHERE lower(a.email) = lower(p_email) $$;

CREATE FUNCTION admin_find_by_id(p_id uuid)
RETURNS TABLE (id uuid, name text, email text, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT a.id, a.name, a.email, a.status FROM platform_admins a WHERE a.id = p_id $$;

-- Accepts a time step only if it is newer than the last one used by this admin (a code works exactly once).
CREATE FUNCTION admin_use_totp_step(p_id uuid, p_step bigint)
RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ WITH u AS (UPDATE platform_admins SET totp_last_step = p_step WHERE id = p_id AND totp_last_step < p_step RETURNING 1)
   SELECT EXISTS (SELECT 1 FROM u) $$;

CREATE FUNCTION admin_log(p_admin uuid, p_action text, p_shop uuid, p_meta jsonb)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ INSERT INTO platform_audit_log (id, admin_id, action, shop_id, meta) VALUES (gen_random_uuid(), p_admin, p_action, p_shop, coalesce(p_meta, '{}')) $$;

-- Shops overview. Deliberately shop-level only: name, country, owner contact, counts. No customer, ticket or device data.
CREATE FUNCTION admin_list_shops()
RETURNS TABLE (shop_id uuid, name text, country text, created_at timestamptz, owner_name text, owner_email text,
               status text, plan_code text, current_period_end timestamptz, suspended_reason text,
               users_count integer, tickets_30d integer, last_activity timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT s.id, s.name, s.country::text, s.created_at, o.name, o.email,
         sub.status, sub.plan_code, sub.current_period_end, sub.suspended_reason,
         (SELECT count(*)::int FROM users u WHERE u.shop_id = s.id AND u.status = 'active'),
         (SELECT count(*)::int FROM tickets t WHERE t.shop_id = s.id AND t.created_at > now() - interval '30 days'),
         (SELECT max(a.created_at) FROM audit_log a WHERE a.shop_id = s.id)
  FROM shops s
  JOIN shop_subscriptions sub ON sub.shop_id = s.id
  LEFT JOIN LATERAL (SELECT u.name, u.email FROM users u WHERE u.shop_id = s.id AND u.role = 'owner' ORDER BY u.created_at LIMIT 1) o ON true
  ORDER BY s.created_at DESC
$$;

CREATE FUNCTION admin_invoices(p_shop uuid)
RETURNS SETOF invoices
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT * FROM invoices WHERE shop_id = p_shop ORDER BY paid_at DESC $$;

-- Add days to the CURRENT period end (or to now, if it already passed). Used to extend a trial or give goodwill time.
CREATE FUNCTION admin_extend(p_admin uuid, p_shop uuid, p_days integer, p_note text)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE v_end timestamptz;
BEGIN
  IF p_days < 1 OR p_days > 366 THEN RAISE EXCEPTION 'days out of range'; END IF;
  UPDATE shop_subscriptions
     SET current_period_end = greatest(current_period_end, now()) + make_interval(days => p_days), updated_at = now()
   WHERE shop_id = p_shop RETURNING current_period_end INTO v_end;
  IF v_end IS NULL THEN RAISE EXCEPTION 'unknown shop'; END IF;
  PERFORM admin_log(p_admin, 'subscription.extended', p_shop, jsonb_build_object('days', p_days, 'note', p_note, 'new_end', v_end));
  RETURN v_end;
END $$;

CREATE FUNCTION admin_set_suspended(p_admin uuid, p_shop uuid, p_suspend boolean, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
BEGIN
  IF p_suspend THEN
    UPDATE shop_subscriptions SET status = 'suspended', suspended_reason = p_reason, updated_at = now() WHERE shop_id = p_shop;
  ELSE
    -- Back to "active" if it ever had a paid period, otherwise back to "trial".
    UPDATE shop_subscriptions
       SET status = CASE WHEN plan_code IS NULL THEN 'trial' ELSE 'active' END, suspended_reason = NULL, updated_at = now()
     WHERE shop_id = p_shop AND status = 'suspended';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown shop or nothing to change'; END IF;
  PERFORM admin_log(p_admin, CASE WHEN p_suspend THEN 'subscription.suspended' ELSE 'subscription.unsuspended' END, p_shop, jsonb_build_object('reason', p_reason));
END $$;

-- Record a payment that was received (cash, bank transfer, wallet...). Creates the invoice and moves the period end.
-- An early renewal stacks on top of the remaining time; a late one starts from today (no free time, no lost time).
CREATE FUNCTION admin_record_payment(p_admin uuid, p_shop uuid, p_plan text, p_amount integer, p_method text, p_reference text, p_paid_at timestamptz)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE
  v_plan plans%ROWTYPE;
  v_sub shop_subscriptions%ROWTYPE;
  v_start timestamptz;
  v_end timestamptz;
  v_id uuid := gen_random_uuid();
BEGIN
  SELECT * INTO v_plan FROM plans WHERE code = p_plan AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown plan'; END IF;
  SELECT * INTO v_sub FROM shop_subscriptions WHERE shop_id = p_shop FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown shop'; END IF;

  v_start := greatest(v_sub.current_period_end, now());
  v_end := v_start + make_interval(months => v_plan.months);
  INSERT INTO invoices (id, shop_id, number, plan_code, period_start, period_end, amount_millimes, method, reference, paid_at, created_by)
  VALUES (v_id, p_shop, 'RD-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('invoice_number_seq')::text, 6, '0'),
          p_plan, v_start, v_end, coalesce(p_amount, v_plan.price_millimes), p_method, coalesce(p_reference, ''), coalesce(p_paid_at, now()), p_admin);

  -- A suspended shop stays suspended until the operator lifts it on purpose.
  UPDATE shop_subscriptions
     SET status = CASE WHEN status = 'suspended' THEN 'suspended' ELSE 'active' END,
         plan_code = p_plan, current_period_end = v_end, updated_at = now()
   WHERE shop_id = p_shop;
  PERFORM admin_log(p_admin, 'payment.recorded', p_shop, jsonb_build_object('invoice', v_id, 'plan', p_plan, 'amount_millimes', coalesce(p_amount, v_plan.price_millimes), 'method', p_method));
  RETURN v_id;
END $$;

CREATE FUNCTION admin_kpis(p_grace_days integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  WITH s AS (
    SELECT sub.*, p.months, p.price_millimes,
      CASE
        WHEN sub.status = 'suspended' THEN 'suspended'
        WHEN sub.current_period_end >= now() THEN CASE WHEN sub.status = 'trial' THEN 'trial' ELSE 'active' END
        WHEN sub.status <> 'cancelled' AND sub.current_period_end + make_interval(days => p_grace_days) >= now() THEN 'past_due'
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
    -- Monthly recurring revenue: paying shops only, annual plans spread over their months.
    'mrr_millimes', (SELECT coalesce(sum(price_millimes / months), 0)::bigint FROM s WHERE state = 'active' AND plan_code IS NOT NULL),
    'revenue_30d_millimes', (SELECT coalesce(sum(amount_millimes), 0)::bigint FROM invoices WHERE paid_at > now() - interval '30 days')
  )
$$;

CREATE FUNCTION admin_audit(p_limit integer)
RETURNS TABLE (id uuid, admin_name text, action text, shop_id uuid, shop_name text, meta jsonb, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT l.id, a.name, l.action, l.shop_id, s.name, l.meta, l.created_at
  FROM platform_audit_log l
  LEFT JOIN platform_admins a ON a.id = l.admin_id
  LEFT JOIN shops s ON s.id = l.shop_id
  ORDER BY l.created_at DESC LIMIT least(greatest(p_limit, 1), 500)
$$;

-- Invitations from the console (same table the CLI uses; only the hash of the code is ever stored).
CREATE FUNCTION admin_create_invite(p_admin uuid, p_hash text, p_note text, p_days integer)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  IF p_days < 1 OR p_days > 365 THEN RAISE EXCEPTION 'days out of range'; END IF;
  INSERT INTO shop_invites (id, code_hash, note, expires_at) VALUES (v_id, p_hash, p_note, now() + make_interval(days => p_days));
  PERFORM admin_log(p_admin, 'invite.created', NULL, jsonb_build_object('invite', v_id, 'note', p_note));
  RETURN v_id;
END $$;

CREATE FUNCTION admin_list_invites()
RETURNS TABLE (id uuid, note text, status text, expires_at timestamptz, shop_name text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT i.id, i.note,
         CASE WHEN i.used_at IS NOT NULL THEN 'used' WHEN i.expires_at <= now() THEN 'expired' ELSE 'unused' END,
         i.expires_at, s.name, i.created_at
  FROM shop_invites i LEFT JOIN shops s ON s.id = i.used_by_shop ORDER BY i.created_at DESC LIMIT 100
$$;

CREATE FUNCTION admin_revoke_invite(p_admin uuid, p_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
BEGIN
  UPDATE shop_invites SET expires_at = now() WHERE id = p_id AND used_at IS NULL AND expires_at > now();
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM admin_log(p_admin, 'invite.revoked', NULL, jsonb_build_object('invite', p_id));
  RETURN true;
END $$;

-- Execution rights: only the app role (and the owner). Nobody else, and nothing by default.
REVOKE ALL ON FUNCTION admin_find_by_email(text), admin_find_by_id(uuid), admin_use_totp_step(uuid, bigint),
  admin_log(uuid, text, uuid, jsonb), admin_list_shops(), admin_invoices(uuid), admin_extend(uuid, uuid, integer, text),
  admin_set_suspended(uuid, uuid, boolean, text), admin_record_payment(uuid, uuid, text, integer, text, text, timestamptz),
  admin_kpis(integer), admin_audit(integer), admin_create_invite(uuid, text, text, integer), admin_list_invites(),
  admin_revoke_invite(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_find_by_email(text), admin_find_by_id(uuid), admin_use_totp_step(uuid, bigint),
  admin_log(uuid, text, uuid, jsonb), admin_list_shops(), admin_invoices(uuid), admin_extend(uuid, uuid, integer, text),
  admin_set_suspended(uuid, uuid, boolean, text), admin_record_payment(uuid, uuid, text, integer, text, text, timestamptz),
  admin_kpis(integer), admin_audit(integer), admin_create_invite(uuid, text, text, integer), admin_list_invites(),
  admin_revoke_invite(uuid, uuid) TO {{APP_ROLE}};
