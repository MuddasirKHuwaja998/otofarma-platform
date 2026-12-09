CREATE TABLE "commission_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"location_id" uuid NOT NULL,
	"status" text DEFAULT 'awaiting' NOT NULL,
	"total_cents" bigint DEFAULT 0 NOT NULL,
	"paid_on" date,
	"reference" text,
	"note" text,
	"created_by" uuid,
	"paid_by" uuid,
	"paid_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"lock_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commission_payments_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "commission_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"kind" text NOT NULL,
	"value" integer NOT NULL,
	"base" text DEFAULT 'net' NOT NULL,
	"products" text DEFAULT 'all' NOT NULL,
	"item_id" uuid,
	"location_id" uuid,
	"eligibility" text DEFAULT 'delivered' NOT NULL,
	"valid_from" date,
	"valid_to" date,
	"promo" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"lock_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text,
	"kind" text DEFAULT 'commission' NOT NULL,
	"location_id" uuid NOT NULL,
	"reservation_id" uuid,
	"rule_id" uuid,
	"rule_snapshot" jsonb,
	"status" text NOT NULL,
	"eligibility" text,
	"units" integer DEFAULT 0 NOT NULL,
	"base_cents" bigint DEFAULT 0 NOT NULL,
	"amount_cents" bigint NOT NULL,
	"contract_value_cents" bigint,
	"detail" jsonb,
	"accrued_on" date,
	"approved_at" timestamp with time zone,
	"approved_by" uuid,
	"payment_id" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	"reason" text,
	"related_id" uuid,
	"created_by" uuid,
	"lock_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commissions_number_unique" UNIQUE("number")
);
--> statement-breakpoint
ALTER TABLE "commission_payments" ADD CONSTRAINT "commission_payments_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payments" ADD CONSTRAINT "commission_payments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payments" ADD CONSTRAINT "commission_payments_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payments" ADD CONSTRAINT "commission_payments_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_rule_id_commission_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."commission_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_payment_id_commission_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."commission_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commission_payments_location_idx" ON "commission_payments" USING btree ("location_id","status");--> statement-breakpoint
CREATE INDEX "commission_rules_active_idx" ON "commission_rules" USING btree ("active","location_id");--> statement-breakpoint
CREATE INDEX "commission_rules_item_idx" ON "commission_rules" USING btree ("item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "commissions_contract_rule_unique" ON "commissions" USING btree ("reservation_id","rule_id") WHERE "commissions"."kind" = 'commission';--> statement-breakpoint
CREATE INDEX "commissions_location_idx" ON "commissions" USING btree ("location_id","status");--> statement-breakpoint
CREATE INDEX "commissions_reservation_idx" ON "commissions" USING btree ("reservation_id");--> statement-breakpoint
CREATE INDEX "commissions_payment_idx" ON "commissions" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "commissions_accrued_idx" ON "commissions" USING btree ("accrued_on");--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS commission_number_seq START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS commission_payment_seq START 1;--> statement-breakpoint
-- People with full access (every head-office role across the network) also get the new finance-office role.
INSERT INTO "assignments" ("user_id", "role", "scope_kind", "valid_from")
SELECT u.id, 'hq_finance', 'all', current_date FROM "users" u
WHERE u.status = 'active'
  AND (SELECT count(DISTINCT a.role) FROM "assignments" a
       WHERE a.user_id = u.id AND a.scope_kind = 'all' AND a.revoked_at IS NULL
         AND (a.valid_to IS NULL OR a.valid_to >= current_date)
         AND a.role IN ('hq_admin', 'hq_approver', 'deal_manager', 'network_ops', 'warehouse')) = 5
  AND NOT EXISTS (SELECT 1 FROM "assignments" b WHERE b.user_id = u.id AND b.role = 'hq_finance' AND b.revoked_at IS NULL);
