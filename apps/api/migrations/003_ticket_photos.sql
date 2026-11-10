-- Phase 2b: condition photos attached to tickets. File bytes live in object storage;
-- this table only holds metadata and the (server-generated) storage key.

CREATE TABLE ticket_photos (
  id          uuid PRIMARY KEY,
  shop_id     uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  ticket_id   uuid        NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  kind        text        NOT NULL CHECK (kind IN ('intake', 'before', 'after', 'other')),
  status      text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'uploaded')),
  storage_key text        NOT NULL UNIQUE,
  size_bytes  integer,
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ticket_photos_ticket_idx ON ticket_photos (shop_id, ticket_id, created_at);

ALTER TABLE ticket_photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ticket_photos
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());

GRANT SELECT, INSERT, UPDATE ON ticket_photos TO {{APP_ROLE}};
