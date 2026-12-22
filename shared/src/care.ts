/**
 * Affiliated facilities' patient work: the patient registry and teleaudiology consultations
 * (Otofarma Holding, Phase 2). Values are stable keys; labels live in the web app.
 */

export const TELE_STATUSES = ['requested', 'scheduled', 'in_progress', 'completed', 'cancelled'] as const;
export type TeleStatus = (typeof TELE_STATUSES)[number];
export const OPEN_TELE_STATUSES = ['requested', 'scheduled', 'in_progress'] as const;

export const TELE_KINDS = ['immediate', 'appointment'] as const;
export type TeleKind = (typeof TELE_KINDS)[number];

/** The six modules on an affiliated facility's dashboard, in Miko's order. */
export const FACILITY_MODULES = ['audiotest', 'reservations', 'tele', 'sales', 'deliveries', 'commissions'] as const;
export type FacilityModule = (typeof FACILITY_MODULES)[number];

/** Version of the privacy notice and consent wording shown to patients. */
export const PATIENT_CONSENT_VERSION = '2026-12';

/** Digits of a phone number for matching ("+39 081 555 0142" and "0815550142" match). */
export function phoneDigits(phone: string | null | undefined): string {
  let d = (phone ?? '').replace(/\D/g, '');
  if (d.startsWith('0039')) d = d.slice(4);
  else if (d.startsWith('39') && d.length > 10) d = d.slice(2);
  return d;
}

/** A name reduced for matching: lower case, no accents, single spaces. */
export function nameKey(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z' ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// Module 02: hearing aid reservation and contract

/** Miko's reservation statuses, in order (cancelled can happen at any point before shipping). */
export const RESERVATION_STATUSES = [
  'draft',
  'submitted',
  'under_review',
  'docs_required',
  'approved',
  'payment_pending',
  'in_production',
  'ready_to_ship',
  'shipped',
  'ready_for_delivery',
  'delivered',
  'cancelled',
] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

/** Statuses the facility can still edit (draft, or after head office asked for documents). */
export const EDITABLE_RESERVATION_STATUSES = ['draft', 'docs_required'] as const;
/** Statuses waiting for head office's check. */
export const REVIEW_RESERVATION_STATUSES = ['submitted', 'under_review'] as const;

/**
 * Where head office may move an approved reservation next (forward only). The last step, delivered, is the
 * facility's: it hands the hearing aids to the patient and confirms it with the signed receipt.
 */
export const RESERVATION_NEXT: Partial<Record<ReservationStatus, ReservationStatus[]>> = {
  approved: ['payment_pending', 'in_production'],
  payment_pending: ['in_production'],
  in_production: ['ready_to_ship'],
  ready_to_ship: ['shipped'],
  shipped: ['ready_for_delivery'],
};

/** Which ear a hearing aid is for; "both" is a binaural kit sold as one item. */
export const RESERVATION_SIDES = ['right', 'left', 'both'] as const;
export type ReservationSide = (typeof RESERVATION_SIDES)[number];

/** "installments" is the ODIENS form's Finanziaria; PagoDil and PagoLight are the two pay-later services on the form. */
export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'cheque', 'installments', 'pagodil', 'pagolight', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** Paid through a finance company: the patient also signs the form's finance clause. */
export const FINANCED_METHODS: readonly PaymentMethod[] = ['installments', 'pagodil', 'pagolight'];

/**
 * The ODIENS "Commissione di prenotazione e acquisto apparecchi acustici" (Miko, December 2026): the shop's contract
 * with the patient. The offer on the form: each hearing aid €1,500 (N. 01 €1,500, N. 02 €3,000), VAT 4%, in-ear
 * (ENDO) or behind-the-ear (RETRO); the model is chosen later by the audioprotesista from the prescription.
 */
export const ODIENS_OFFER = { unitCents: 150_000, vatRate: 4, codes: { endo: 'ODIENS-ENDO', retro: 'ODIENS-RETRO' } } as const;

/** Where the prescription comes from, as ticked on the form. */
export const PRESCRIPTION_SOURCES = ['televisita', 'cliente'] as const;
export type PrescriptionSource = (typeof PRESCRIPTION_SOURCES)[number];

/** In-ear or behind-the-ear, from a product's form factor. */
export function earStyle(formFactor: string | null | undefined): 'endo' | 'retro' | null {
  if (!formFactor) return null;
  return formFactor === 'cic' || formFactor === 'endo' ? 'endo' : 'retro';
}

/**
 * The patient's signatures on the form, one for each signature line of the paper: clause 7 (personalisation), all
 * conditions (art. 1341 c.c.), clauses 7 and 10 specifically (art. 1342), data processing, and the finance clause
 * when a finance company is used.
 */
export const CONTRACT_SIGNATURES = ['clause7', 'conditions', 'clauses7and10', 'privacy', 'financing'] as const;
export type ContractSignature = (typeof CONTRACT_SIGNATURES)[number];
export function requiredContractSignatures(paymentMethod: string | null | undefined): ContractSignature[] {
  return CONTRACT_SIGNATURES.filter((k) => k !== 'financing' || FINANCED_METHODS.includes(paymentMethod as PaymentMethod));
}

export const FINANCING_STATUSES = ['not_requested', 'pending', 'approved', 'rejected'] as const;
export const PAYMENT_STATUSES = ['unpaid', 'deposit', 'paid'] as const;

/** Document upload fields, each independent; the multi-page ones accept several files. */
export const RESERVATION_DOCS = ['contract', 'id_front', 'id_back', 'tax_front', 'tax_back', 'prescription', 'ear_right', 'ear_left', 'consent', 'other'] as const;
export type ReservationDoc = (typeof RESERVATION_DOCS)[number];
export const MULTI_PAGE_DOCS: readonly ReservationDoc[] = ['contract', 'prescription', 'consent', 'other'];
/** Required unless head office changes the list under Settings. */
export const DEFAULT_REQUIRED_DOCS: ReservationDoc[] = ['contract', 'id_front', 'id_back', 'tax_front', 'tax_back', 'consent'];
/**
 * Documents whose need depends on the contract, not on the Settings list: the medical prescription is required
 * whenever the form says the customer brought one ("Fornita dal cliente", Miko, December 2026).
 */
export const CONDITIONAL_DOCS: readonly ReservationDoc[] = ['prescription'];
export function docsRequiredFor(required: readonly ReservationDoc[], prescriptionSource: string | null | undefined): ReservationDoc[] {
  const base = required.filter((d) => !CONDITIONAL_DOCS.includes(d));
  return prescriptionSource === 'cliente' ? RESERVATION_DOCS.filter((d) => base.includes(d) || d === 'prescription') : base;
}

export const DOC_REVIEW_STATUSES = ['pending', 'accepted', 'rejected'] as const;

/** Gross amount (VAT included) of a list price, in cents. */
export function grossCents(priceCents: number, vatIncluded: boolean | null, vatRate: number | null): number {
  if (vatIncluded !== false) return priceCents;
  return Math.round(priceCents * (1 + (vatRate ?? 22) / 100));
}
