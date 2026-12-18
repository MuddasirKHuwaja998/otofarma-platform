CREATE TABLE "patient_signatures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"method" text NOT NULL,
	"strokes" jsonb,
	"content" "bytea",
	"mime" text,
	"filename" text,
	"size_bytes" integer,
	"sha256" text,
	"details_hash" text NOT NULL,
	"consent_version" text NOT NULL,
	"signed_by" uuid,
	"signed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "sex" text;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "birth_place_code" text;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "form_signed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "form_sign_method" text;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "form_signature_id" uuid;--> statement-breakpoint
ALTER TABLE "patient_signatures" ADD CONSTRAINT "patient_signatures_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_signatures" ADD CONSTRAINT "patient_signatures_signed_by_users_id_fk" FOREIGN KEY ("signed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "patient_signatures_patient_idx" ON "patient_signatures" USING btree ("patient_id","signed_at");