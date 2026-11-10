-- Phase 2: devices, repair tickets, ticket history.

CREATE TABLE devices (
  id          uuid PRIMARY KEY,
  shop_id     uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  customer_id uuid        NOT NULL REFERENCES customers(id),
  brand       text        NOT NULL,
  model       text        NOT NULL,
  imei        text,
  color       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX devices_customer_idx ON devices (shop_id, customer_id);
CREATE INDEX devices_imei_idx ON devices (shop_id, imei) WHERE imei IS NOT NULL;

CREATE TABLE tickets (
  id              uuid PRIMARY KEY,
  shop_id         uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  number          integer     NOT NULL,
  customer_id     uuid        NOT NULL REFERENCES customers(id),
  device_id       uuid        NOT NULL REFERENCES devices(id),
  status          text        NOT NULL DEFAULT 'received' CHECK (status IN
                    ('received','diagnosed','awaiting_approval','awaiting_parts','repairing','ready','picked_up','cancelled')),
  problem         text        NOT NULL,
  -- Money is stored as integer minor units (e.g. millimes), never floats.
  estimate_amount bigint      CHECK (estimate_amount >= 0),
  final_amount    bigint      CHECK (final_amount >= 0),
  -- AES-256-GCM ciphertext; wiped when the ticket is closed.
  passcode_enc    text,
  assigned_to     uuid        REFERENCES users(id),
  promised_at     timestamptz,
  -- Unguessable (256-bit) token for the public status page / receipt QR code.
  public_token    text        NOT NULL UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, number)
);
CREATE INDEX tickets_board_idx ON tickets (shop_id, status, updated_at DESC);
CREATE INDEX tickets_customer_idx ON tickets (shop_id, customer_id);
CREATE INDEX tickets_list_idx ON tickets (shop_id, id DESC);

CREATE TABLE ticket_events (
  id          uuid PRIMARY KEY,
  shop_id     uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  ticket_id   uuid        NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  type        text        NOT NULL,
  from_status text,
  to_status   text,
  note        text,
  actor_id    uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ticket_events_ticket_idx ON ticket_events (ticket_id, created_at);

ALTER TABLE devices       ENABLE ROW LEVEL SECURITY;
ALTER TABLE tickets       ENABLE ROW LEVEL SECURITY;
ALTER TABLE ticket_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON devices
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY tenant_isolation ON tickets
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY tenant_isolation ON ticket_events
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());

GRANT SELECT, INSERT, UPDATE ON devices       TO {{APP_ROLE}};
GRANT SELECT, INSERT, UPDATE ON tickets       TO {{APP_ROLE}};
GRANT SELECT, INSERT         ON ticket_events TO {{APP_ROLE}};  -- append-only history

-- Public status page lookup: the one other cross-tenant read, by unguessable token.
-- Returns only non-personal fields (no customer name/phone, no amounts, no passcode).
CREATE FUNCTION public_ticket_status(p_token text)
RETURNS TABLE (number integer, status text, brand text, model text, shop_name text, promised_at timestamptz, updated_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$
  SELECT t.number, t.status, d.brand, d.model, s.name, t.promised_at, t.updated_at
  FROM tickets t
  JOIN devices d ON d.id = t.device_id
  JOIN shops s ON s.id = t.shop_id
  WHERE t.public_token = p_token
$$;
REVOKE ALL ON FUNCTION public_ticket_status(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_ticket_status(text) TO {{APP_ROLE}};
