CREATE TABLE "reservation_signatures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reservation_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"strokes" jsonb NOT NULL,
	"contract_hash" text NOT NULL,
	"signed_by" uuid,
	"signed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "prescription_source" text;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "insurance" boolean;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "asl_practice" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "asl" text;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "audioprosthetist" text;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "contract_signed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "contract_sign_method" text;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "contract_hash" text;--> statement-breakpoint
ALTER TABLE "reservation_signatures" ADD CONSTRAINT "reservation_signatures_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_signatures" ADD CONSTRAINT "reservation_signatures_signed_by_users_id_fk" FOREIGN KEY ("signed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reservation_signatures_idx" ON "reservation_signatures" USING btree ("reservation_id","signed_at");--> statement-breakpoint
-- The ODIENS offer on the contract form: each hearing aid €1,500 with VAT 4% included, in-ear (ENDO) or behind-the-ear
-- (RETRO). The audioprotesista picks the model later from the prescription. Added once; head office can edit them.
INSERT INTO items (code, name, kind, category, unit, sale_price_cents, vat_included, vat_rate, form_factor, line, brand, description)
SELECT v.code, v.name, 'product', 'hearing_aids', 'pz', 150000, true, 4, v.ff, 'ODIENS', 'ODIENS',
       'Offerta ODIENS: apparecchio acustico ' || v.label || ', modello scelto dall''audioprotesista in base alla prescrizione medica. Garanzia 24 mesi. IVA 4% inclusa.'
FROM (VALUES ('ODIENS-ENDO', 'ODIENS – Apparecchio acustico ENDO', 'endo', 'endoauricolare'),
             ('ODIENS-RETRO', 'ODIENS – Apparecchio acustico RETRO', 'ric', 'retroauricolare')) AS v(code, name, ff, label)
WHERE NOT EXISTS (SELECT 1 FROM items i WHERE lower(i.code) = lower(v.code));
