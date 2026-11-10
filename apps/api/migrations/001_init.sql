-- Multi-tenant foundation. Every tenant table carries shop_id and is protected by
-- Row Level Security. The application connects as {{APP_ROLE}} (not owner, not
-- superuser), so RLS always applies to it. Tenant context is set per transaction:
--   SELECT set_config('app.shop_id', '<uuid>', true);
-- If the setting is missing, current_shop_id() is NULL and every policy fails closed.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE FUNCTION current_shop_id() RETURNS uuid
LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.shop_id', true), '')::uuid $$;

-- ---------------------------------------------------------------- shops
CREATE TABLE shops (
  id             uuid PRIMARY KEY,
  name           text        NOT NULL,
  country        char(2)     NOT NULL,
  currency       char(3)     NOT NULL,
  locale         text        NOT NULL DEFAULT 'fr' CHECK (locale IN ('fr', 'ar', 'en')),
  timezone       text        NOT NULL DEFAULT 'UTC',
  plan           text        NOT NULL DEFAULT 'trial',
  settings       jsonb       NOT NULL DEFAULT '{}',
  ticket_counter integer     NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- users
CREATE TABLE users (
  id            uuid PRIMARY KEY,
  shop_id       uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name          text        NOT NULL,
  email         text        NOT NULL,
  password_hash text        NOT NULL,
  role          text        NOT NULL CHECK (role IN ('owner', 'manager', 'technician', 'cashier')),
  status        text        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at    timestamptz NOT NULL DEFAULT now()
);
-- Email is globally unique so login needs no shop selector.
CREATE UNIQUE INDEX users_email_key ON users (lower(email));
CREATE INDEX users_shop_idx ON users (shop_id);

-- ---------------------------------------------------------------- refresh tokens
CREATE TABLE refresh_tokens (
  id         uuid PRIMARY KEY,
  shop_id    uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  user_id    uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id  uuid        NOT NULL,
  token_hash text        NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);

-- ---------------------------------------------------------------- customers
CREATE TABLE customers (
  id         uuid PRIMARY KEY,
  shop_id    uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name       text        NOT NULL,
  phone      text        NOT NULL,
  email      text,
  notes      text,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX customers_shop_phone_key ON customers (shop_id, phone) WHERE deleted_at IS NULL;
CREATE INDEX customers_shop_id_idx ON customers (shop_id, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX customers_name_trgm_idx ON customers USING gin (name gin_trgm_ops);

-- ---------------------------------------------------------------- audit log (append-only)
CREATE TABLE audit_log (
  id         uuid PRIMARY KEY,
  shop_id    uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  actor_id   uuid,
  action     text        NOT NULL,
  entity     text        NOT NULL,
  entity_id  uuid,
  meta       jsonb       NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_shop_created_idx ON audit_log (shop_id, created_at DESC);

-- ---------------------------------------------------------------- Row Level Security
ALTER TABLE shops          ENABLE ROW LEVEL SECURITY;
ALTER TABLE users          ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers      ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log      ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON shops
  USING (id = current_shop_id()) WITH CHECK (id = current_shop_id());
CREATE POLICY tenant_isolation ON users
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY tenant_isolation ON refresh_tokens
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY tenant_isolation ON customers
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY tenant_isolation ON audit_log
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());

-- ---------------------------------------------------------------- privileges
GRANT USAGE ON SCHEMA public TO {{APP_ROLE}};
GRANT SELECT, INSERT, UPDATE ON shops          TO {{APP_ROLE}};
GRANT SELECT, INSERT, UPDATE ON users          TO {{APP_ROLE}};
GRANT SELECT, INSERT, UPDATE ON refresh_tokens TO {{APP_ROLE}};
GRANT SELECT, INSERT, UPDATE ON customers      TO {{APP_ROLE}};   -- no DELETE: soft delete only
GRANT SELECT, INSERT         ON audit_log      TO {{APP_ROLE}};   -- append-only

-- ---------------------------------------------------------------- login lookup
-- Login happens before the tenant is known, so this single narrow function is the only
-- place that reads across tenants. It runs as the table owner (RLS does not apply to it)
-- and exposes exactly one row, looked up by exact email.
CREATE FUNCTION auth_find_user_by_email(p_email text)
RETURNS TABLE (id uuid, shop_id uuid, name text, email text, password_hash text, role text, status text)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$
  SELECT u.id, u.shop_id, u.name, u.email, u.password_hash, u.role, u.status
  FROM users u WHERE lower(u.email) = lower(p_email) LIMIT 1
$$;
REVOKE ALL ON FUNCTION auth_find_user_by_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_find_user_by_email(text) TO {{APP_ROLE}};
