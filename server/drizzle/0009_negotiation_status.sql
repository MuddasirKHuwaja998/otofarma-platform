ALTER TABLE "deals" ADD COLUMN "status" text DEFAULT 'new' NOT NULL;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "prior_status" text;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "status_changed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "deals_status_idx" ON "deals" USING btree ("status");--> statement-breakpoint
-- Existing deals take the status that matches their stage; held and lost deals remember where they were.
UPDATE "deals" SET
  "status" = CASE "stage"
    WHEN 'prospect' THEN 'new'
    WHEN 'qualified' THEN 'contacted'
    WHEN 'due_diligence' THEN 'negotiation'
    WHEN 'offer' THEN 'financial_review'
    WHEN 'final_agreement' THEN 'financial_review'
    WHEN 'signed' THEN 'agreement_approved'
    WHEN 'closed_won' THEN CASE WHEN "deal_model" IN ('share_purchase', 'asset_purchase') THEN 'acquisition_completed' ELSE 'affiliation_completed' END
    WHEN 'on_hold' THEN 'suspended'
    WHEN 'closed_lost' THEN 'closed'
    ELSE 'new'
  END,
  "prior_status" = CASE WHEN "stage" IN ('on_hold', 'closed_lost') THEN CASE "prior_stage"
    WHEN 'prospect' THEN 'new'
    WHEN 'qualified' THEN 'contacted'
    WHEN 'due_diligence' THEN 'negotiation'
    WHEN 'offer' THEN 'financial_review'
    WHEN 'final_agreement' THEN 'financial_review'
    WHEN 'signed' THEN 'agreement_approved'
    WHEN 'on_hold' THEN 'suspended'
    ELSE NULL
  END END,
  "status_changed_at" = "updated_at";
