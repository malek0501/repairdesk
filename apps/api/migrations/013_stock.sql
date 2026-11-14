-- Phase 2: parts and stock (optional module, off by default: shops.settings->'modules'->>'stock').
--   parts        : the shop's catalog (name, compatible models, quality, purchase / selling price, supplier, alert level, stock on hand)
--   part_moves   : every change of stock, append-only (purchase, used on a repair, returned from a repair, count adjustment, import)
--   ticket_parts : parts put on a repair. 'used' = taken from stock (cost frozen at that moment);
--                  'waiting' = not in stock yet (the repair waits for it; nothing taken from stock until it is marked used).
-- Amounts are minor units (millimes for TND) like everywhere else.

CREATE TABLE parts (
  id             uuid PRIMARY KEY,
  shop_id        uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name           text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  compatible     text        NOT NULL DEFAULT '',
  quality        text        NOT NULL DEFAULT 'compatible' CHECK (quality IN ('original', 'compatible')),
  cost_price     bigint      NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  sell_price     bigint      CHECK (sell_price >= 0),
  supplier       text        NOT NULL DEFAULT '',
  supplier_phone text,
  min_stock      integer     NOT NULL DEFAULT 1 CHECK (min_stock >= 0),
  stock          integer     NOT NULL DEFAULT 0 CHECK (stock >= 0),
  archived       boolean     NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX parts_shop_idx ON parts (shop_id, archived, name);

CREATE TABLE part_moves (
  id         uuid PRIMARY KEY,
  shop_id    uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  part_id    uuid        NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
  delta      integer     NOT NULL CHECK (delta <> 0),
  reason     text        NOT NULL CHECK (reason IN ('initial', 'import', 'purchase', 'adjust', 'return', 'used', 'unused')),
  ticket_id  uuid        REFERENCES tickets(id) ON DELETE SET NULL,
  note       text        NOT NULL DEFAULT '',
  actor_id   uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX part_moves_part_idx ON part_moves (part_id, created_at DESC);

CREATE TABLE ticket_parts (
  id          uuid PRIMARY KEY,
  shop_id     uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  ticket_id   uuid        NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  part_id     uuid        NOT NULL REFERENCES parts(id),
  quantity    integer     NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  status      text        NOT NULL CHECK (status IN ('used', 'waiting')),
  unit_cost   bigint      NOT NULL CHECK (unit_cost >= 0),   -- purchase price when added; frozen when used, so margins never change afterwards
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  used_at     timestamptz
);
CREATE INDEX ticket_parts_ticket_idx ON ticket_parts (ticket_id);
CREATE INDEX ticket_parts_waiting_idx ON ticket_parts (part_id) WHERE status = 'waiting';

ALTER TABLE parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE part_moves ENABLE ROW LEVEL SECURITY;
ALTER TABLE ticket_parts ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON parts        USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY tenant_isolation ON part_moves   USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY tenant_isolation ON ticket_parts USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());

GRANT SELECT, INSERT, UPDATE ON parts TO {{APP_ROLE}};
GRANT SELECT, INSERT         ON part_moves TO {{APP_ROLE}};      -- append-only history
GRANT SELECT, INSERT, UPDATE, DELETE ON ticket_parts TO {{APP_ROLE}};
