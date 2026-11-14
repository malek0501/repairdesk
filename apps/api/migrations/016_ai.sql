-- Phase 6: optional AI assistant (module "ai", off by default, and off for everyone while the server has no ANTHROPIC_API_KEY).
-- Every call is logged here: what kind, for which repair, by whom, tokens used, and the text the assistant produced,
-- so the shop can always see what was suggested. Used to enforce the monthly cap per shop.

CREATE TABLE ai_requests (
  id            uuid PRIMARY KEY,
  shop_id       uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  ticket_id     uuid        REFERENCES tickets(id) ON DELETE SET NULL,
  user_id       uuid,
  kind          text        NOT NULL CHECK (kind IN ('reply', 'diagnose')),
  model         text        NOT NULL,
  input_tokens  integer     NOT NULL DEFAULT 0,
  output_tokens integer     NOT NULL DEFAULT 0,
  status        text        NOT NULL CHECK (status IN ('ok', 'refused', 'error')),
  output        text        NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_requests_shop_idx ON ai_requests (shop_id, created_at DESC);

ALTER TABLE ai_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ai_requests USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
GRANT SELECT, INSERT ON ai_requests TO {{APP_ROLE}};   -- append-only log
