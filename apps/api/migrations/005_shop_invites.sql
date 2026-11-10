-- Invitation-only registration (pilot phase). The operator creates single-use codes with the CLI
-- (apps/api/src/cli/invites.ts, run with the OWNER connection). Only a SHA-256 of each code is stored, so a leaked
-- database does not leak usable invitations.
--
-- This table is deliberately NOT tenant-scoped and the application role gets NO privileges on it:
-- the only way for request handlers to touch it is the narrow function below.

CREATE TABLE shop_invites (
  id            uuid PRIMARY KEY,
  code_hash     text        NOT NULL UNIQUE,
  note          text        NOT NULL DEFAULT '',
  expires_at    timestamptz NOT NULL,
  used_at       timestamptz,
  used_by_shop  uuid        REFERENCES shops(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Atomically spend an invitation: true if the code existed, was unused and unexpired (and is now used by p_shop).
-- Called inside the registration transaction, so a failed registration never burns the code and a rolled-back
-- registration never leaves a half-created shop.
CREATE FUNCTION consume_shop_invite(p_hash text, p_shop uuid)
RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$
  WITH spent AS (
    UPDATE shop_invites
       SET used_at = now(), used_by_shop = p_shop
     WHERE code_hash = p_hash AND used_at IS NULL AND expires_at > now()
    RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM spent)
$$;
REVOKE ALL ON FUNCTION consume_shop_invite(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION consume_shop_invite(text, uuid) TO {{APP_ROLE}};
