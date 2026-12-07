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
