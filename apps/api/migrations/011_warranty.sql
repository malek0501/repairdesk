-- Warranty per repair, in days, counted from the moment the device is handed back to the customer
-- (the last 'picked_up' status change in ticket_events). Set from the shop's default when the repair is created
-- (shops.settings->'repairs'->>'warrantyDays'), editable on the repair. NULL = no warranty recorded (repairs made before
-- this migration); 0 = explicitly no warranty.

ALTER TABLE tickets
  ADD COLUMN warranty_days integer CHECK (warranty_days BETWEEN 0 AND 730);

-- The public tracking page also shows until when the repair is under warranty (only once the device was handed back).
DROP FUNCTION public_ticket_status(text);
CREATE FUNCTION public_ticket_status(p_token text)
RETURNS TABLE (number integer, status text, brand text, model text, shop_name text, promised_at timestamptz, updated_at timestamptz,
               warranty_until timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$
  SELECT t.number, t.status, d.brand, d.model, s.name, t.promised_at, t.updated_at,
         CASE WHEN t.status = 'picked_up' AND t.warranty_days > 0 THEN
           (SELECT max(e.created_at) FROM ticket_events e
             WHERE e.ticket_id = t.id AND e.type = 'status_changed' AND e.to_status = 'picked_up') + make_interval(days => t.warranty_days)
         END
  FROM tickets t
  JOIN devices d ON d.id = t.device_id
  JOIN shops s ON s.id = t.shop_id
  WHERE t.public_token = p_token
$$;
REVOKE ALL ON FUNCTION public_ticket_status(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_ticket_status(text) TO {{APP_ROLE}};
