-- Human-readable numbering for deals (brief section 9: stable internal IDs plus readable numbers).
CREATE SEQUENCE IF NOT EXISTS deal_number_seq START 1;
--> statement-breakpoint

-- Audit events are append-only: ordinary editing or deletion is refused at database level
-- (brief section 10: "Protect audit events from ordinary editing").
CREATE OR REPLACE FUNCTION audit_events_block_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS audit_events_no_update ON audit_events;
--> statement-breakpoint
CREATE TRIGGER audit_events_no_update BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_block_change();
--> statement-breakpoint

-- One designated approval in flight per subject.
CREATE UNIQUE INDEX IF NOT EXISTS approvals_pending_subject_unique
  ON approvals (subject_type, subject_id) WHERE status = 'pending';
--> statement-breakpoint

-- Text search helpers for the global search box.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS deals_name_trgm ON deals USING gin (lower(name) gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS deal_parties_name_trgm ON deal_parties USING gin (lower(name) gin_trgm_ops);
