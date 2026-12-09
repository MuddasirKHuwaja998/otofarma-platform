CREATE TABLE "vision_screenings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"patient_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"operator_id" uuid,
	"trial" boolean NOT NULL,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"setup" jsonb,
	"trials" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"results" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"findings" jsonb,
	"outcome" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vision_screenings_number_unique" UNIQUE("number")
);
--> statement-breakpoint
ALTER TABLE "vision_screenings" ADD CONSTRAINT "vision_screenings_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vision_screenings" ADD CONSTRAINT "vision_screenings_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vision_screenings" ADD CONSTRAINT "vision_screenings_operator_id_users_id_fk" FOREIGN KEY ("operator_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vision_screenings_location_idx" ON "vision_screenings" USING btree ("location_id","created_at");--> statement-breakpoint
CREATE INDEX "vision_screenings_patient_idx" ON "vision_screenings" USING btree ("patient_id");--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "vision_number_seq" START 1;
