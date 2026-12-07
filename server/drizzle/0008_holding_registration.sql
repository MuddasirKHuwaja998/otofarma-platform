ALTER TABLE "deals" ALTER COLUMN "business_type" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "intake_submissions" ALTER COLUMN "consent_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "intake_submissions" ALTER COLUMN "privacy_version" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "space_availability" text;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "space_type" text;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "space_area_m2" integer;--> statement-breakpoint
ALTER TABLE "intake_submissions" ADD COLUMN "confirmation_email_to" text;--> statement-breakpoint
ALTER TABLE "intake_submissions" ADD COLUMN "confirmation_email_status" text;--> statement-breakpoint
ALTER TABLE "intake_submissions" ADD COLUMN "confirmation_email_error" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "notify_registrations" boolean DEFAULT false NOT NULL;