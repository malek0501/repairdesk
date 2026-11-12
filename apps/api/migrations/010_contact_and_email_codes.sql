-- Owner phone number, email verification and "forgot password" codes.
--
-- * shops.phone: how the operator reaches the shop owner (WhatsApp / call). Asked at registration; older shops have
--   none until the owner adds it in the settings.
-- * users.email_verified_at: NULL = the email address was never confirmed. Existing accounts and staff created by an
--   owner count as verified (column default); only a newly registered owner starts unverified.
-- * email_codes: 6-digit one-time codes sent by email. Only an HMAC of the code is stored; each code expires, allows a
--   few attempts, and is spent once.

ALTER TABLE shops ADD COLUMN phone text;
ALTER TABLE users ADD COLUMN email_verified_at timestamptz DEFAULT now();
UPDATE users SET email_verified_at = created_at WHERE email_verified_at IS NULL;

CREATE TABLE email_codes (
  id          uuid PRIMARY KEY,
  shop_id     uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  user_id     uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     text        NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
  code_hash   text        NOT NULL,
  expires_at  timestamptz NOT NULL,
  attempts    integer     NOT NULL DEFAULT 0,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_codes_user_idx ON email_codes (user_id, purpose, created_at DESC);

ALTER TABLE email_codes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON email_codes
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
GRANT SELECT, INSERT, UPDATE ON email_codes TO {{APP_ROLE}};

-- The login lookup also tells whether the email was confirmed (the access token carries it).
DROP FUNCTION auth_find_user_by_email(text);
CREATE FUNCTION auth_find_user_by_email(p_email text)
RETURNS TABLE (id uuid, shop_id uuid, name text, email text, password_hash text, role text, status text, email_verified boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$
  SELECT u.id, u.shop_id, u.name, u.email, u.password_hash, u.role, u.status, u.email_verified_at IS NOT NULL
  FROM users u WHERE lower(u.email) = lower(p_email) LIMIT 1
$$;
REVOKE ALL ON FUNCTION auth_find_user_by_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_find_user_by_email(text) TO {{APP_ROLE}};

-- The operator console shows the owner's phone number next to each shop.
DROP FUNCTION admin_list_shops();
CREATE FUNCTION admin_list_shops()
RETURNS TABLE (shop_id uuid, name text, country text, created_at timestamptz, owner_name text, owner_email text,
               status text, plan_code text, current_period_end timestamptz, suspended_reason text,
               users_count integer, tickets_30d integer, last_activity timestamptz, grace_days integer,
               phone text, owner_email_verified boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT s.id, s.name, s.country::text, s.created_at, o.name, o.email,
         sub.status, sub.plan_code, sub.current_period_end, sub.suspended_reason,
         (SELECT count(*)::int FROM users u WHERE u.shop_id = s.id AND u.status = 'active'),
         (SELECT count(*)::int FROM tickets t WHERE t.shop_id = s.id AND t.created_at > now() - interval '30 days'),
         (SELECT max(a.created_at) FROM audit_log a WHERE a.shop_id = s.id),
         sub.grace_days,
         s.phone,
         o.email_verified_at IS NOT NULL
  FROM shops s
  JOIN shop_subscriptions sub ON sub.shop_id = s.id
  LEFT JOIN LATERAL (SELECT u.name, u.email, u.email_verified_at FROM users u WHERE u.shop_id = s.id AND u.role = 'owner' ORDER BY u.created_at LIMIT 1) o ON true
  ORDER BY s.created_at DESC
$$;
REVOKE ALL ON FUNCTION admin_list_shops() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_list_shops() TO {{APP_ROLE}};
