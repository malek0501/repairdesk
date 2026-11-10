-- Quote approval: when the price changes (e.g. 70 -> 100 TND) the customer accepts or declines on the tracking page.
-- Every proposal and every decision is kept (who, when, how), so there is never a dispute about what was agreed.

CREATE TABLE ticket_quotes (
  id               uuid PRIMARY KEY,
  shop_id          uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  ticket_id        uuid        NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  amount           bigint      NOT NULL CHECK (amount >= 0),     -- minor units, like every amount
  previous_amount  bigint,
  reason           text        NOT NULL DEFAULT '',
  status           text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'withdrawn')),
  expires_at       timestamptz NOT NULL,
  failed_attempts  integer     NOT NULL DEFAULT 0,               -- wrong "last 4 digits" tries; locks the link at 5
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  decided_at       timestamptz,
  decided_via      text        CHECK (decided_via IN ('link', 'staff')),
  decided_by       uuid,                                         -- staff member who recorded a phone decision
  decision_note    text
);
-- At most one open proposal per repair; a new proposal withdraws the old one.
CREATE UNIQUE INDEX ticket_quotes_one_pending ON ticket_quotes (ticket_id) WHERE status = 'pending';
CREATE INDEX ticket_quotes_ticket_idx ON ticket_quotes (ticket_id, created_at DESC);

ALTER TABLE ticket_quotes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ticket_quotes
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
GRANT SELECT, INSERT, UPDATE ON ticket_quotes TO {{APP_ROLE}};

-- What the customer sees on the tracking page: only the latest proposal for the repair that owns this token.
CREATE FUNCTION public_ticket_quote(p_token text)
RETURNS TABLE (amount bigint, previous_amount bigint, reason text, status text, expires_at timestamptz,
               decided_at timestamptz, locked boolean, currency text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT q.amount, q.previous_amount, q.reason,
         CASE WHEN q.status = 'pending' AND q.expires_at <= now() THEN 'expired' ELSE q.status END,
         q.expires_at, q.decided_at, q.failed_attempts >= 5, s.currency::text
  FROM tickets t
  JOIN ticket_quotes q ON q.ticket_id = t.id
  JOIN shops s ON s.id = t.shop_id
  WHERE t.public_token = p_token
  ORDER BY q.created_at DESC LIMIT 1
$$;

-- The customer's decision from the link. They must also type the last 4 digits of the phone number the shop has on file,
-- so a forwarded or leaked link alone cannot accept a price. 5 wrong tries lock the link (the shop then records the
-- decision by phone). Returns: accepted | declined | invalid_code | locked | expired | none.
CREATE FUNCTION public_decide_quote(p_token text, p_last4 text, p_accept boolean)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE
  t tickets%ROWTYPE;
  q ticket_quotes%ROWTYPE;
  v_digits text;
BEGIN
  SELECT * INTO t FROM tickets WHERE public_token = p_token;
  IF NOT FOUND OR t.status <> 'awaiting_approval' THEN RETURN 'none'; END IF;
  SELECT * INTO q FROM ticket_quotes WHERE ticket_id = t.id AND status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'none'; END IF;
  IF q.expires_at <= now() THEN RETURN 'expired'; END IF;
  IF q.failed_attempts >= 5 THEN RETURN 'locked'; END IF;

  SELECT regexp_replace(c.phone, '\D', '', 'g') INTO v_digits FROM customers c WHERE c.id = t.customer_id;
  IF p_last4 !~ '^\d{4}$' OR right(v_digits, 4) <> p_last4 THEN
    UPDATE ticket_quotes SET failed_attempts = failed_attempts + 1 WHERE id = q.id;
    RETURN CASE WHEN q.failed_attempts + 1 >= 5 THEN 'locked' ELSE 'invalid_code' END;
  END IF;

  UPDATE ticket_quotes
     SET status = CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END, decided_at = now(), decided_via = 'link'
   WHERE id = q.id;
  IF p_accept THEN
    UPDATE tickets SET estimate_amount = q.amount, status = 'repairing', updated_at = now() WHERE id = t.id;
  ELSE
    UPDATE tickets SET updated_at = now() WHERE id = t.id;
  END IF;
  INSERT INTO ticket_events (id, shop_id, ticket_id, type, from_status, to_status, note)
  VALUES (gen_random_uuid(), t.shop_id, t.id, CASE WHEN p_accept THEN 'quote_accepted' ELSE 'quote_declined' END,
          'awaiting_approval', CASE WHEN p_accept THEN 'repairing' ELSE 'awaiting_approval' END, 'via link');
  INSERT INTO audit_log (id, shop_id, actor_id, action, entity, entity_id, meta)
  VALUES (gen_random_uuid(), t.shop_id, NULL, CASE WHEN p_accept THEN 'quote.accepted' ELSE 'quote.declined' END, 'ticket', t.id,
          jsonb_build_object('quote', q.id, 'via', 'link', 'amount', q.amount));
  RETURN CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END;
END $$;

REVOKE ALL ON FUNCTION public_ticket_quote(text), public_decide_quote(text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_ticket_quote(text), public_decide_quote(text, text, boolean) TO {{APP_ROLE}};
