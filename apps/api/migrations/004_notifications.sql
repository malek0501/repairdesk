-- Phase 3: customer notifications via a transactional outbox.
-- A notification row is written in the SAME transaction as the business change that caused it,
-- so a message is never lost (or sent for a change that rolled back). Workers claim rows with
-- FOR UPDATE SKIP LOCKED, so any number of API/worker instances can run safely.

ALTER TABLE customers ADD COLUMN notify_opt_out boolean NOT NULL DEFAULT false;

CREATE TABLE notifications (
  id              uuid PRIMARY KEY,
  shop_id         uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  ticket_id       uuid        NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  customer_id     uuid        NOT NULL REFERENCES customers(id),
  event           text        NOT NULL,
  to_phone        text        NOT NULL,
  body            text        NOT NULL,
  channels        text[]      NOT NULL,            -- tried in order; first success wins
  channel_used    text,
  status          text        NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts        integer     NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_until    timestamptz,
  provider_id     text,
  last_error      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz
);
CREATE INDEX notifications_due_idx ON notifications (next_attempt_at) WHERE status IN ('pending', 'sending');
CREATE INDEX notifications_shop_idx ON notifications (shop_id, id DESC);
CREATE INDEX notifications_ticket_idx ON notifications (shop_id, ticket_id);

CREATE TABLE notification_templates (
  shop_id    uuid        NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  event      text        NOT NULL,
  locale     text        NOT NULL CHECK (locale IN ('fr', 'ar', 'en')),
  body       text        NOT NULL CHECK (char_length(body) BETWEEN 5 AND 600),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id, event, locale)
);

ALTER TABLE notifications          ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_templates ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON notifications
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY tenant_isolation ON notification_templates
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());

-- Request handlers may only INSERT and READ notifications. State changes (sending/sent/failed)
-- go exclusively through the two narrow functions below, used by the worker.
GRANT SELECT, INSERT ON notifications TO {{APP_ROLE}};
GRANT SELECT, INSERT, UPDATE, DELETE ON notification_templates TO {{APP_ROLE}};

-- Worker: atomically lease up to p_limit due notifications across all tenants.
-- Rows stuck in 'sending' with an expired lease (crashed worker) are picked up again.
CREATE FUNCTION claim_notifications(p_limit integer, p_lease_seconds integer)
RETURNS SETOF notifications
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$
  UPDATE notifications n
     SET status = 'sending', attempts = n.attempts + 1,
         locked_until = now() + make_interval(secs => p_lease_seconds)
   WHERE n.id IN (
     SELECT id FROM notifications
      WHERE (status = 'pending' AND next_attempt_at <= now())
         OR (status = 'sending' AND locked_until < now())
      ORDER BY next_attempt_at
      LIMIT p_limit
      FOR UPDATE SKIP LOCKED)
  RETURNING n.*
$$;

-- Worker: record the outcome of a leased notification. p_status is 'sent', 'failed' or 'pending' (retry).
CREATE FUNCTION finish_notification(
  p_id uuid, p_status text, p_channel text, p_provider_id text, p_error text, p_retry_in_seconds integer)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$
  UPDATE notifications
     SET status = p_status,
         channel_used = coalesce(p_channel, channel_used),
         provider_id = coalesce(p_provider_id, provider_id),
         last_error = left(p_error, 500),
         locked_until = NULL,
         sent_at = CASE WHEN p_status = 'sent' THEN now() ELSE sent_at END,
         next_attempt_at = CASE WHEN p_status = 'pending' THEN now() + make_interval(secs => p_retry_in_seconds) ELSE next_attempt_at END
   WHERE id = p_id AND status = 'sending' AND p_status IN ('sent', 'failed', 'pending')
$$;

REVOKE ALL ON FUNCTION claim_notifications(integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION finish_notification(uuid, text, text, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_notifications(integer, integer) TO {{APP_ROLE}};
GRANT EXECUTE ON FUNCTION finish_notification(uuid, text, text, text, text, integer) TO {{APP_ROLE}};
