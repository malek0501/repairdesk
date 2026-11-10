-- The customer-facing quote shows dates in the SHOP's time zone (same text on server and browser, no surprises abroad).
DROP FUNCTION public_ticket_quote(text);
CREATE FUNCTION public_ticket_quote(p_token text)
RETURNS TABLE (amount bigint, previous_amount bigint, reason text, status text, expires_at timestamptz,
               decided_at timestamptz, locked boolean, currency text, timezone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT q.amount, q.previous_amount, q.reason,
         CASE WHEN q.status = 'pending' AND q.expires_at <= now() THEN 'expired' ELSE q.status END,
         q.expires_at, q.decided_at, q.failed_attempts >= 5, s.currency::text, s.timezone
  FROM tickets t
  JOIN ticket_quotes q ON q.ticket_id = t.id
  JOIN shops s ON s.id = t.shop_id
  WHERE t.public_token = p_token
  ORDER BY q.created_at DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION public_ticket_quote(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_ticket_quote(text) TO {{APP_ROLE}};
