ALTER TABLE "intake_invites" ADD COLUMN "target" text DEFAULT 'deal' NOT NULL;--> statement-breakpoint
ALTER TABLE "intake_invites" ADD COLUMN "location_id" uuid;--> statement-breakpoint
ALTER TABLE "intake_invites" ADD CONSTRAINT "intake_invites_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE set null ON UPDATE no action;