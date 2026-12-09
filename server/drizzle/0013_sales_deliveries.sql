ALTER TABLE "reservation_lines" ADD COLUMN "serial_right" text;--> statement-breakpoint
ALTER TABLE "reservation_lines" ADD COLUMN "serial_left" text;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "production_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "shipped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "delivered_on" date;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "delivery_confirmed_by" uuid;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_delivery_confirmed_by_users_id_fk" FOREIGN KEY ("delivery_confirmed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reservations_sales_idx" ON "reservations" USING btree ("location_id","first_submitted_at");--> statement-breakpoint
-- Dates of reservations moved before this release, taken from their history.
UPDATE "reservations" r SET "production_started_at" = e.at FROM (SELECT "reservation_id", min("created_at") AS at FROM "reservation_events" WHERE "to_status" = 'in_production' GROUP BY "reservation_id") e WHERE e."reservation_id" = r."id" AND r."production_started_at" IS NULL;--> statement-breakpoint
UPDATE "reservations" r SET "shipped_at" = e.at FROM (SELECT "reservation_id", min("created_at") AS at FROM "reservation_events" WHERE "to_status" = 'shipped' GROUP BY "reservation_id") e WHERE e."reservation_id" = r."id" AND r."shipped_at" IS NULL;--> statement-breakpoint
UPDATE "reservations" SET "delivered_on" = ("delivered_at" AT TIME ZONE 'Europe/Rome')::date WHERE "delivered_at" IS NOT NULL AND "delivered_on" IS NULL;
