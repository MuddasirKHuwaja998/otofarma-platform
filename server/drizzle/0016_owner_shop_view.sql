ALTER TABLE "sessions" ADD COLUMN "shop_view_location_id" uuid;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_shop_view_location_id_locations_id_fk" FOREIGN KEY ("shop_view_location_id") REFERENCES "public"."locations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Owner is the only role an Owner needs: it covers every head-office area, and "shop view" covers every shop.
-- Other roles still held by an Owner are retired (kept in history, recorded in the audit log). Nobody loses access.
WITH owners AS (
  SELECT DISTINCT user_id FROM assignments
  WHERE role = 'owner' AND scope_kind = 'all' AND revoked_at IS NULL
    AND valid_from <= current_date AND (valid_to IS NULL OR valid_to >= current_date)
), retired AS (
  UPDATE assignments a SET revoked_at = now()
  FROM owners o
  WHERE a.user_id = o.user_id AND a.role <> 'owner' AND a.revoked_at IS NULL
  RETURNING a.id, a.user_id, a.role
)
INSERT INTO audit_events (action, entity_type, entity_id, summary, data)
SELECT 'assignment.revoked', 'assignment', id::text, 'Included in Owner',
       jsonb_build_object('userId', user_id, 'role', role, 'reason', 'included_in_owner')
FROM retired;
