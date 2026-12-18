import type { AudioFrequency, Ear, Interpretation, ScreeningConfig, ScreeningOutcome, ScreeningSummary } from '@oto/shared';

export interface PatientBrief {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  age: number | null;
}

export type PatientRequirement = 'sex' | 'birthDate' | 'birthPlace' | 'taxCode' | 'signature';

export interface PatientRow extends PatientBrief {
  healthConsent: boolean;
  /** Details complete (codice fiscale right) and the form signed: tests and contracts can go ahead. */
  ready: boolean;
  missing: PatientRequirement[];
  lastScreeningAt: string | null;
  screenings: number;
  createdAt: string;
}

export interface Patient extends PatientBrief {
  ageRecordedOn: string | null;
  sex: 'M' | 'F' | null;
  birthDate: string | null;
  birthPlace: string | null;
  birthPlaceCode: string | null;
  taxCode: string | null;
  form: { signedAt: string | null; method: 'screen' | 'paper' | null };
  missing: PatientRequirement[];
  ready: boolean;
  formSignedByName?: string | null;
  formScan?: { filename: string | null; url: string } | null;
  email: string | null;
  addressLine: string | null;
  streetNumber: string | null;
  town: string | null;
  province: string | null;
  postcode: string | null;
  notes: string | null;
  consent: { privacyAt: string | null; healthAt: string | null; teleAt: string | null; version: string | null };
  lockVersion: number;
  createdAt: string;
  createdByName?: string | null;
  consentByName?: string | null;
}

export interface DuplicateMatch extends PatientBrief {
  samePhone: boolean;
  sameTaxCode?: boolean;
}

export interface ScreeningCalibration {
  name: string;
  headphoneModel: string;
  volumeInstruction: string | null;
  referenceDbfs: Record<AudioFrequency, number>;
  maxLevel: number;
  validatedByName: string | null;
  validUntil: string | null;
}

export interface Screening {
  id: string;
  number: string;
  status: 'in_progress' | 'completed' | 'abandoned';
  outcome: ScreeningOutcome | null;
  mode: 'calibrated' | 'uncalibrated';
  trial: boolean;
  config: ScreeningConfig;
  calibration: ScreeningCalibration | null;
  checks: { headphones: string; noise: { status: string; levelDbfs?: number | null }; quietConfirmed: boolean; volumeConfirmed: boolean; extraPresses?: number } | null;
  summary: ScreeningSummary | null;
  interpretation: Interpretation | null;
  repeatOf: string | null;
  startedAt: string;
  completedAt: string | null;
  operatorName: string | null;
  protocol: { version: number; approvedAt: string | null; approvedByName: string | null } | null;
  patient: (PatientBrief & { teleConsent: boolean }) | null;
  location: { id: string; code: string; name: string; town: string; province: string | null } | null;
}

export interface ScreeningRow {
  id: string;
  number: string;
  status: string;
  outcome: ScreeningOutcome | null;
  trial: boolean;
  mode: string;
  startedAt?: string;
  completedAt: string | null;
  patient: PatientBrief;
  location?: { id: string; name: string; code: string; town: string } | null;
}

export interface ConsultRow {
  id: string;
  number: string;
  status: TeleStatusKey;
  kind: 'immediate' | 'appointment';
  preferredAt: string | null;
  scheduledAt: string | null;
  specialistName: string | null;
  hasScreening: boolean;
  createdAt: string;
  statusChangedAt: string;
  patient: PatientBrief;
  location: { id: string; name: string; code: string; town: string } | null;
}

export type TeleStatusKey = 'requested' | 'scheduled' | 'in_progress' | 'completed' | 'cancelled';

export interface Consult {
  id: string;
  number: string;
  status: TeleStatusKey;
  kind: 'immediate' | 'appointment';
  preferredAt: string | null;
  scheduledAt: string | null;
  specialistName: string | null;
  joinUrl: string | null;
  notes: string | null;
  report: string | null;
  reportAt: string | null;
  reportByName: string | null;
  cancelReason: string | null;
  requestedByName: string | null;
  statusChangedAt: string;
  createdAt: string;
  lockVersion: number;
  patient: (PatientBrief & { teleConsentAt: string | null }) | null;
  location: { id: string; code: string; name: string; town: string; phone: string | null } | null;
  screening: Screening | null;
}

export type { AudioFrequency, Ear };
