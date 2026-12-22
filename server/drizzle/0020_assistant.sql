CREATE TABLE "assistant_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"location_id" uuid,
	"text" text NOT NULL,
	"normalized" text NOT NULL,
	"outcome" text NOT NULL,
	"entry_id" text,
	"confidence" double precision,
	"via" text DEFAULT 'text' NOT NULL,
	"page" text,
	"helpful" boolean,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assistant_messages" ADD CONSTRAINT "assistant_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_messages" ADD CONSTRAINT "assistant_messages_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_messages_outcome_idx" ON "assistant_messages" USING btree ("outcome","created_at");--> statement-breakpoint
CREATE INDEX "assistant_messages_normalized_idx" ON "assistant_messages" USING btree ("normalized");