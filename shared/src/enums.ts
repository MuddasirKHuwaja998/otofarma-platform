/**
 * Domain vocabularies shared by the server and the web app.
 * Values are stable English reference keys (brief: "Use English reference labels");
 * human labels live in the web app's translation files.
 */

export const ROLES = [
  'hq_admin',
  'deal_manager',
  'hq_approver',
  'hq_reviewer',
  'network_ops',
  'warehouse',
  'centre_manager',
  'centre_staff',
] as const;
export type Role = (typeof ROLES)[number];

/** Roles that work in the head-office panel. The rest work in the centre panel. */
export const HQ_ROLES: readonly Role[] = [
  'hq_admin',
  'deal_manager',
  'hq_approver',
  'hq_reviewer',
  'network_ops',
  'warehouse',
];
export const CENTRE_ROLES: readonly Role[] = ['centre_manager', 'centre_staff'];

/** Privileged roles must use multifactor authentication (brief section 10). */
export const PRIVILEGED_ROLES: readonly Role[] = [
  'hq_admin',
  'deal_manager',
  'hq_approver',
  'hq_reviewer',
  'network_ops',
];

export const SCOPE_KINDS = ['all', 'region', 'deal', 'location'] as const;
export type ScopeKind = (typeof SCOPE_KINDS)[number];

export const REVIEWER_FOCUS = ['finance', 'legal'] as const;
export type ReviewerFocus = (typeof REVIEWER_FOCUS)[number];

/**
 * Kinds of business. The first 22 are the categories of the Otofarma Holding registration form, in the order of
 * Miko's brief (section 5); 'pharmacy_point' (a corner hosted in a pharmacy) stays for deals and shops created before.
 */
export const BUSINESS_TYPES = [
  'pharmacy',
  'parapharmacy',
  'orthopedic_store',
  'optical',
  'hearing_care',
  'nursing_clinic',
  'medical_clinic',
  'specialist_practice',
  'multispecialty_center',
  'healthcare_facility',
  'diagnostic_center',
  'clinical_lab',
  'rehab_center',
  'private_hospital',
  'nursing_home',
  'rsa',
  'dental_clinic',
  'wellness_center',
  'caf',
  'patronato',
  'other_healthcare',
  'other_retail',
  'pharmacy_point',
] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const DEAL_MODELS = ['share_purchase', 'asset_purchase', 'franchise', 'hosted'] as const;
export type DealModel = (typeof DEAL_MODELS)[number];

export const STAGES = [
  'prospect',
  'qualified',
  'due_diligence',
  'offer',
  'final_agreement',
  'signed',
  'closed_won',
  'on_hold',
  'closed_lost',
] as const;
export type Stage = (typeof STAGES)[number];

/** Stages that count as "open" in reports (brief 8: held deals are shown separately). */
export const ACTIVE_STAGES: readonly Stage[] = [
  'prospect',
  'qualified',
  'due_diligence',
  'offer',
  'final_agreement',
  'signed',
];

/** Forward pipeline order used by the board. */
export const PIPELINE_ORDER: readonly Stage[] = [
  'prospect',
  'qualified',
  'due_diligence',
  'offer',
  'final_agreement',
  'signed',
  'closed_won',
];

export const PARTY_ROLES = [
  'owner_contact',
  'decision_maker',
  'selling_entity',
  'shareholder',
  'premises_owner',
  'authorised_signatory',
] as const;
export type PartyRole = (typeof PARTY_ROLES)[number];

export const PARTY_KINDS = ['company', 'person'] as const;
export type PartyKind = (typeof PARTY_KINDS)[number];

export const USE_RIGHTS = ['owned', 'leased', 'hosted', 'other'] as const;
export type UseRights = (typeof USE_RIGHTS)[number];

export const ACTIVITY_KINDS = ['call', 'meeting', 'email', 'note', 'decision', 'stage_change', 'system'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** Activity kinds people log by hand; the others are written by the system. */
export const MANUAL_ACTIVITY_KINDS: readonly ActivityKind[] = ['call', 'meeting', 'email', 'note', 'decision'];

export const DILIGENCE_STATUS = ['requested', 'received', 'under_review', 'accepted', 'rejected', 'waived'] as const;
export type DiligenceStatus = (typeof DILIGENCE_STATUS)[number];

/** Diligence statuses that no longer block a milestone. */
export const DILIGENCE_DONE: readonly DiligenceStatus[] = ['accepted', 'waived'];

export const MILESTONES = ['offer', 'closing'] as const;
export type Milestone = (typeof MILESTONES)[number];

/**
 * Document classification. Restricted classes sit in the restricted HQ deal file (brief 1):
 * acquisition prices and finance (finance), payroll terms (payroll), identity evidence (identity),
 * internal reviews and legal papers (legal).
 */
export const DOC_CLASSES = ['general', 'finance', 'payroll', 'identity', 'legal'] as const;
export type DocClass = (typeof DOC_CLASSES)[number];

export const OFFER_KINDS = ['offer', 'loi', 'final_agreement'] as const;
export type OfferKind = (typeof OFFER_KINDS)[number];

export const OFFER_STATUS = ['draft', 'submitted', 'approved', 'rejected', 'issued', 'superseded'] as const;
export type OfferStatus = (typeof OFFER_STATUS)[number];

export const ACQUISITION_TYPES = ['share', 'asset', 'none'] as const;
export type AcquisitionType = (typeof ACQUISITION_TYPES)[number];

export const PRICE_TREATMENT = ['included', 'additional'] as const;
export type PriceTreatment = (typeof PRICE_TREATMENT)[number];

export const OBLIGATION_TYPES = [
  'rent',
  'franchise_fee',
  'commission',
  'management_pay',
  'equipment_loan',
  'group_funded_works',
] as const;
export type ObligationType = (typeof OBLIGATION_TYPES)[number];

export const OBLIGATION_BASIS = ['fixed', 'percent_of_revenue', 'per_unit'] as const;
export type ObligationBasis = (typeof OBLIGATION_BASIS)[number];

export const FREQUENCIES = ['one_off', 'monthly', 'quarterly', 'yearly'] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export const PAYMENT_KINDS = ['deposit', 'instalment', 'milestone', 'balance'] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

export const PAY_FIGURE_KINDS = ['employer_cost', 'gross_pay', 'net_pay'] as const;
export type PayFigureKind = (typeof PAY_FIGURE_KINDS)[number];

export const APPROVAL_STATUS = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUS)[number];

export const DUPLICATE_REVIEW = ['none', 'pending', 'cleared', 'confirmed'] as const;
export type DuplicateReview = (typeof DUPLICATE_REVIEW)[number];

export const CURRENCIES = ['EUR'] as const;
export type Currency = (typeof CURRENCIES)[number];
