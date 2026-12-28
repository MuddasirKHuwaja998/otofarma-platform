CREATE TABLE "checkup_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"checkup_id" uuid NOT NULL,
	"test_id" text NOT NULL,
	"area" text NOT NULL,
	"input" jsonb NOT NULL,
	"result" jsonb NOT NULL,
	"alert" boolean DEFAULT false NOT NULL,
	"done_by" uuid,
	"done_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "checkups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"patient_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"operator_id" uuid,
	"status" text DEFAULT 'open' NOT NULL,
	"trial" boolean NOT NULL,
	"person" jsonb NOT NULL,
	"tests" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"skipped" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"engine" text NOT NULL,
	"cancel_reason" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checkups_number_unique" UNIQUE("number")
);
--> statement-breakpoint
ALTER TABLE "telemed_charges" ADD COLUMN "checkup_id" uuid;--> statement-breakpoint
ALTER TABLE "telemed_charges" ADD COLUMN "area" text;--> statement-breakpoint
ALTER TABLE "checkup_results" ADD CONSTRAINT "checkup_results_checkup_id_checkups_id_fk" FOREIGN KEY ("checkup_id") REFERENCES "public"."checkups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkup_results" ADD CONSTRAINT "checkup_results_done_by_users_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkups" ADD CONSTRAINT "checkups_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkups" ADD CONSTRAINT "checkups_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkups" ADD CONSTRAINT "checkups_operator_id_users_id_fk" FOREIGN KEY ("operator_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "checkup_results_test_uq" ON "checkup_results" USING btree ("checkup_id","test_id");--> statement-breakpoint
CREATE INDEX "checkups_location_idx" ON "checkups" USING btree ("location_id","started_at");--> statement-breakpoint
CREATE INDEX "checkups_patient_idx" ON "checkups" USING btree ("patient_id");--> statement-breakpoint
ALTER TABLE "telemed_charges" ADD CONSTRAINT "telemed_charges_checkup_id_checkups_id_fk" FOREIGN KEY ("checkup_id") REFERENCES "public"."checkups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "telemed_charges_checkup_area_uq" ON "telemed_charges" USING btree ("checkup_id","area");--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "checkup_number_seq" START 1;