-- Phase 3/4 (team): optional work timer on a repair (module "timer", off by default).
-- A technician starts / stops the timer on the repair they work on. One running timer per person: starting another one
-- stops the previous. The team report sums the time per person; the repair page shows the total time spent on it.

CREATE TABLE ticket_work (
  id         uuid PRIMARY KEY,
  shop_id    uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  ticket_id  uuid        NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  user_id    uuid        NOT NULL REFERENCES users(id),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz,
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX ticket_work_one_running ON ticket_work (user_id) WHERE ended_at IS NULL;
CREATE INDEX ticket_work_ticket_idx ON ticket_work (ticket_id);
CREATE INDEX ticket_work_user_idx ON ticket_work (shop_id, user_id, started_at);

ALTER TABLE ticket_work ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ticket_work USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
GRANT SELECT, INSERT, UPDATE ON ticket_work TO {{APP_ROLE}};
