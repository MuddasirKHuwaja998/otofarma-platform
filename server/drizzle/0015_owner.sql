-- Owner: one role that covers every head-office module, including the ones added later.
-- Everyone who was given "full access" (administrator, approver and deal manager across the whole network)
-- becomes Owner, so the modules added since (clinical, contracts, finance) reach them without adding roles by hand.
INSERT INTO "assignments" ("user_id", "role", "scope_kind", "valid_from")
SELECT u.id, 'owner', 'all', current_date FROM "users" u
WHERE u.status = 'active'
  AND (SELECT count(DISTINCT a.role) FROM "assignments" a
       WHERE a.user_id = u.id AND a.scope_kind = 'all' AND a.revoked_at IS NULL
         AND (a.valid_to IS NULL OR a.valid_to >= current_date)
         AND a.role IN ('hq_admin', 'hq_approver', 'deal_manager')) = 3
  AND NOT EXISTS (SELECT 1 FROM "assignments" b WHERE b.user_id = u.id AND b.role = 'owner' AND b.revoked_at IS NULL);
--> statement-breakpoint
-- Invitations still open with "full access" now give the Owner role.
UPDATE "invitations" SET "role" = 'owner' WHERE "preset" = 'full' AND "accepted_at" IS NULL AND "revoked_at" IS NULL;
