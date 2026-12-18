import { codiceFiscaleCheck } from './validators.js';

/**
 * The personal codice fiscale, worked out from surname, name, sex, date of birth and the Belfiore code of the place of
 * birth (an Italian comune, or "Z…" for a foreign country), as the Agenzia delle Entrate specifies (DM 23/12/1976).
 * Miko, December 2026: the shop types the person's details and the code appears by itself, so it is always complete
 * and right. Rare cases of "omocodia" (two people with the same code) get a code from the Agenzia where some digits
 * are swapped for letters: such a code is accepted when it is the same code with those substitutions.
 */

export const SEXES = ['M', 'F'] as const;
export type Sex = (typeof SEXES)[number];

const MONTHS = 'ABCDEHLMPRST';
const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);
/** Digits as they become letters in an omocodia code (0→L … 9→V). */
const OMOCODE = 'LMNPQRSTUV';
/** Positions (0-based) that may carry an omocodia letter instead of a digit. */
const OMOCODE_POSITIONS = [6, 7, 9, 10, 12, 13, 14];

/** Upper-case Latin letters only, accents removed ("D'Amico" → "DAMICO", "Nicolò" → "NICOLO"). */
export function cfLetters(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
}

function split(value: string) {
  const letters = cfLetters(value).split('');
  return { consonants: letters.filter((c) => !VOWELS.has(c)), vowels: letters.filter((c) => VOWELS.has(c)) };
}

/** Three letters for the surname: its consonants, then its vowels, then X. */
export function surnameCode(surname: string): string {
  const { consonants, vowels } = split(surname);
  return [...consonants, ...vowels, 'X', 'X', 'X'].slice(0, 3).join('');
}

/** Three letters for the name: with four or more consonants the 1st, 3rd and 4th; otherwise as for the surname. */
export function nameCode(name: string): string {
  const { consonants, vowels } = split(name);
  if (consonants.length >= 4) return `${consonants[0]}${consonants[2]}${consonants[3]}`;
  return [...consonants, ...vowels, 'X', 'X', 'X'].slice(0, 3).join('');
}

export interface CodiceFiscaleInput {
  lastName: string;
  firstName: string;
  sex: Sex;
  /** YYYY-MM-DD */
  birthDate: string;
  /** Belfiore code of the comune (e.g. F839 Napoli) or foreign country (e.g. Z236 Pakistan). */
  placeCode: string;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const PLACE_CODE = /^[A-Z]\d{3}$/;

/** The codice fiscale for these details, or null while something is missing or not valid. */
export function computeCodiceFiscale(input: Partial<CodiceFiscaleInput>): string | null {
  const { lastName = '', firstName = '', sex, birthDate = '', placeCode = '' } = input;
  const m = ISO_DATE.exec(birthDate);
  const code = placeCode.toUpperCase();
  if (!cfLetters(lastName) || !cfLetters(firstName) || (sex !== 'M' && sex !== 'F') || !m || !PLACE_CODE.test(code)) return null;
  const [, y, mo, d] = m;
  const month = Number(mo);
  const day = Number(d);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const first15 = `${surnameCode(lastName)}${nameCode(firstName)}${y!.slice(2)}${MONTHS[month - 1]}${String(sex === 'F' ? day + 40 : day).padStart(2, '0')}${code}`;
  return first15 + codiceFiscaleCheck(first15);
}

/** The code with any omocodia letters turned back into digits (the check letter is not carried over). */
export function withoutOmocodia(cf: string): string {
  const v = cf.toUpperCase().split('');
  for (const i of OMOCODE_POSITIONS) {
    const k = OMOCODE.indexOf(v[i] ?? '');
    if (k >= 0) v[i] = String(k);
  }
  return v.slice(0, 15).join('');
}

/**
 * True when the code typed is the code for these details: the same, or the Agenzia's omocodia variant of it
 * (letters in place of some digits, with its own valid check letter).
 */
export function codiceFiscaleMatches(typed: string, details: Partial<CodiceFiscaleInput>): boolean {
  const expected = computeCodiceFiscale(details);
  const v = (typed ?? '').replace(/\s+/g, '').toUpperCase();
  if (!expected || v.length !== 16) return false;
  if (v === expected) return true;
  return codiceFiscaleCheck(v.slice(0, 15)) === v[15] && withoutOmocodia(v) === expected.slice(0, 15);
}

/** What a codice fiscale says about its holder: sex, birth day and month, two-digit year and place code. */
export function decodeCodiceFiscale(cf: string): { sex: Sex; day: number; month: number; year2: number; placeCode: string } | null {
  const v = withoutOmocodia(cf);
  if (!/^[A-Z]{6}\d{2}[ABCDEHLMPRST]\d{2}[A-Z]\d{3}$/.test(v)) return null;
  const rawDay = Number(v.slice(9, 11));
  return { sex: rawDay > 40 ? 'F' : 'M', day: rawDay > 40 ? rawDay - 40 : rawDay, month: MONTHS.indexOf(v[8]!) + 1, year2: Number(v.slice(6, 8)), placeCode: v.slice(11, 15) };
}

/** Whole years between a date of birth and a day (both YYYY-MM-DD). */
export function ageOn(birthDate: string, on: string): number | null {
  const b = ISO_DATE.exec(birthDate);
  const t = ISO_DATE.exec(on);
  if (!b || !t) return null;
  let age = Number(t[1]) - Number(b[1]);
  if (Number(t[2]) < Number(b[2]) || (t[2] === b[2] && Number(t[3]) < Number(b[3]))) age -= 1;
  return age;
}

/** What is still needed before a patient can have tests or a contract (Miko: nothing goes further until it is right). */
export const PATIENT_REQUIREMENTS = ['sex', 'birthDate', 'birthPlace', 'taxCode', 'signature'] as const;
export type PatientRequirement = (typeof PATIENT_REQUIREMENTS)[number];

export interface PatientIdentity {
  firstName: string;
  lastName: string;
  sex: string | null;
  birthDate: string | null;
  birthPlaceCode: string | null;
  taxCode: string | null;
  formSignedAt: string | Date | null;
}

export function patientMissing(p: PatientIdentity): PatientRequirement[] {
  const out: PatientRequirement[] = [];
  if (p.sex !== 'M' && p.sex !== 'F') out.push('sex');
  if (!p.birthDate) out.push('birthDate');
  if (!p.birthPlaceCode) out.push('birthPlace');
  const details = { lastName: p.lastName, firstName: p.firstName, sex: p.sex as Sex, birthDate: p.birthDate ?? '', placeCode: p.birthPlaceCode ?? '' };
  if (!p.taxCode || !codiceFiscaleMatches(p.taxCode, details)) out.push('taxCode');
  if (!p.formSignedAt) out.push('signature');
  return out;
}

/**
 * A signature drawn on the screen: strokes of points, in the pad's own coordinates. Kept as lines rather than a
 * picture, so the signed PDF draws it sharp at any size.
 */
export interface SignatureStrokes {
  width: number;
  height: number;
  strokes: [number, number][][];
}

/** A drawn signature is accepted when it has some substance: enough points and not a dot or a single short line. */
export function signatureLooksReal(s: SignatureStrokes): boolean {
  const pts = s.strokes.flat();
  if (pts.length < 12 || s.width <= 0 || s.height <= 0) return false;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const w = (Math.max(...xs) - Math.min(...xs)) / s.width;
  const h = (Math.max(...ys) - Math.min(...ys)) / s.height;
  return w > 0.12 && (h > 0.05 || w > 0.3);
}
