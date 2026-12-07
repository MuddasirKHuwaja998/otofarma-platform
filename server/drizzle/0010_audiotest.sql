CREATE TABLE "calibration_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"headphone_model" text NOT NULL,
	"device_note" text,
	"volume_instruction" text,
	"reference_dbfs" jsonb NOT NULL,
	"max_level" integer NOT NULL,
	"validated_by_name" text,
	"validated_on" date,
	"valid_until" date,
	"active" boolean DEFAULT true NOT NULL,
	"lock_version" integer DEFAULT 1 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "patients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"location_id" uuid NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"name_key" text NOT NULL,
	"phone" text,
	"phone_digits" text,
	"age" integer,
	"age_recorded_on" date,
	"birth_date" date,
	"birth_place" text,
	"tax_code" text,
	"email" text,
	"address_line" text,
	"street_number" text,
	"town" text,
	"province" text,
	"postcode" text,
	"privacy_accepted_at" timestamp with time zone,
	"health_consent_at" timestamp with time zone,
	"tele_consent_at" timestamp with time zone,
	"consent_version" text,
	"consent_by" uuid,
	"notes" text,
	"lock_version" integer DEFAULT 1 NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "patients_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "screening_protocols" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" integer NOT NULL,
	"config" jsonb NOT NULL,
	"notes" text,
	"active" boolean DEFAULT false NOT NULL,
	"approved_by_name" text,
	"approved_at" timestamp with time zone,
	"approved_by" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "screening_protocols_version_unique" UNIQUE("version")
);
--> statement-breakpoint
CREATE TABLE "screenings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"patient_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"operator_id" uuid,
	"protocol_id" uuid,
	"config" jsonb NOT NULL,
	"calibration_id" uuid,
	"calibration" jsonb,
	"mode" text NOT NULL,
	"trial" boolean NOT NULL,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"checks" jsonb,
	"trials" jsonb,
	"summary" jsonb,
	"interpretation" jsonb,
	"outcome" text,
	"repeat_of" uuid,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "screenings_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "tele_consults" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"patient_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"screening_id" uuid,
	"kind" text NOT NULL,
	"preferred_at" timestamp with time zone,
	"scheduled_at" timestamp with time zone,
	"status" text DEFAULT 'requested' NOT NULL,
	"specialist_name" text,
	"join_url" text,
	"notes" text,
	"report" text,
	"report_at" timestamp with time zone,
	"report_by" uuid,
	"cancel_reason" text,
	"requested_by" uuid,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lock_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tele_consults_number_unique" UNIQUE("number")
);
--> statement-breakpoint
ALTER TABLE "calibration_profiles" ADD CONSTRAINT "calibration_profiles_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patients" ADD CONSTRAINT "patients_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patients" ADD CONSTRAINT "patients_consent_by_users_id_fk" FOREIGN KEY ("consent_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patients" ADD CONSTRAINT "patients_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patients" ADD CONSTRAINT "patients_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screening_protocols" ADD CONSTRAINT "screening_protocols_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screening_protocols" ADD CONSTRAINT "screening_protocols_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screenings" ADD CONSTRAINT "screenings_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screenings" ADD CONSTRAINT "screenings_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screenings" ADD CONSTRAINT "screenings_operator_id_users_id_fk" FOREIGN KEY ("operator_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screenings" ADD CONSTRAINT "screenings_protocol_id_screening_protocols_id_fk" FOREIGN KEY ("protocol_id") REFERENCES "public"."screening_protocols"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screenings" ADD CONSTRAINT "screenings_calibration_id_calibration_profiles_id_fk" FOREIGN KEY ("calibration_id") REFERENCES "public"."calibration_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tele_consults" ADD CONSTRAINT "tele_consults_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tele_consults" ADD CONSTRAINT "tele_consults_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tele_consults" ADD CONSTRAINT "tele_consults_screening_id_screenings_id_fk" FOREIGN KEY ("screening_id") REFERENCES "public"."screenings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tele_consults" ADD CONSTRAINT "tele_consults_report_by_users_id_fk" FOREIGN KEY ("report_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tele_consults" ADD CONSTRAINT "tele_consults_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "patients_location_idx" ON "patients" USING btree ("location_id","name_key");--> statement-breakpoint
CREATE INDEX "patients_phone_idx" ON "patients" USING btree ("phone_digits");--> statement-breakpoint
CREATE INDEX "screenings_location_idx" ON "screenings" USING btree ("location_id","created_at");--> statement-breakpoint
CREATE INDEX "screenings_patient_idx" ON "screenings" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "tele_consults_location_idx" ON "tele_consults" USING btree ("location_id","status");--> statement-breakpoint
CREATE INDEX "tele_consults_status_idx" ON "tele_consults" USING btree ("status","scheduled_at");--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS patient_number_seq START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS screening_number_seq START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS tele_number_seq START 1;--> statement-breakpoint
-- Protocol version 1: the starting values, active and waiting for clinical approval (trial mode until then).
INSERT INTO "screening_protocols" ("version", "config", "notes", "active") VALUES (1, '{"method":"threshold","frequencies":[1000,2000,4000,500],"ears":["right","left"],"startLevel":40,"minLevel":0,"maxLevel":80,"stepDown":10,"stepUp":5,"screeningLevel":25,"passLimit":25,"maxTrialsPerPoint":16,"retest":true,"retestTolerance":10,"catchRate":0.1,"maxFalseResponses":2,"toneMs":1000,"pulsed":true,"responseWindowMs":1500,"gapMinMs":1400,"gapMaxMs":3200}'::jsonb, 'Starting values, to be reviewed by the clinical team.', true) ON CONFLICT ("version") DO NOTHING;--> statement-breakpoint
-- People with full access (every head-office role across the network) also get the new clinical role.
INSERT INTO "assignments" ("user_id", "role", "scope_kind", "valid_from")
SELECT u.id, 'hq_clinical', 'all', current_date FROM "users" u
WHERE u.status = 'active'
  AND (SELECT count(DISTINCT a.role) FROM "assignments" a
       WHERE a.user_id = u.id AND a.scope_kind = 'all' AND a.revoked_at IS NULL
         AND (a.valid_to IS NULL OR a.valid_to >= current_date)
         AND a.role IN ('hq_admin', 'hq_approver', 'deal_manager', 'network_ops', 'warehouse')) = 5
  AND NOT EXISTS (SELECT 1 FROM "assignments" b WHERE b.user_id = u.id AND b.role = 'hq_clinical' AND b.revoked_at IS NULL);
