/** Amounts are stored and exchanged as integer cents to avoid floating-point errors. */

export function eurosToCents(euros: number): number {
  return Math.round(euros * 100);
}

export function centsToEuros(cents: number): number {
  return cents / 100;
}

export function formatMoney(cents: number | null | undefined, locale = 'it-IT', currency = 'EUR'): string {
  if (cents === null || cents === undefined) return '—';
  return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 2 }).format(cents / 100);
}

export interface AcquisitionTermsInput {
  fixedConsiderationCents: number;
  payableToSellersCents: number;
  payableTreatment: 'included' | 'additional';
  debtAssumedCents: number;
  debtTreatment: 'included' | 'additional';
}

/**
 * The agreed price used for approval thresholds and reports.
 * Each component is marked as included in, or additional to, the agreed price (brief section 3).
 * Included components are already part of the fixed consideration (scenario S7: a €50,000 price
 * that includes €10,000 of assumed debt reports as €50,000); additional ones are added on top.
 */
export function agreedPriceCents(t: AcquisitionTermsInput): number {
  return (
    t.fixedConsiderationCents +
    (t.payableTreatment === 'additional' ? t.payableToSellersCents : 0) +
    (t.debtTreatment === 'additional' ? t.debtAssumedCents : 0)
  );
}
