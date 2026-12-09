/**
 * Italian business identifiers. These are format and checksum checks only:
 * they prove a number is well-formed, not that the company exists.
 */

const digitsOnly = (s: string) => s.replace(/\s+/g, '');

/** Partita IVA: 11 digits with a Luhn-style check digit. */
export function isValidPartitaIva(input: string): boolean {
  const v = digitsOnly(input).replace(/^IT/i, '');
  if (!/^\d{11}$/.test(v)) return false;
  if (/^0{11}$/.test(v)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const d = Number(v[i]);
    if (i % 2 === 0) {
      sum += d;
    } else {
      const dd = d * 2;
      sum += dd > 9 ? dd - 9 : dd;
    }
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(v[10]);
}

const CF_ODD: Record<string, number> = {
  '0': 1, '1': 0, '2': 5, '3': 7, '4': 9, '5': 13, '6': 15, '7': 17, '8': 19, '9': 21,
  A: 1, B: 0, C: 5, D: 7, E: 9, F: 13, G: 15, H: 17, I: 19, J: 21, K: 2, L: 4, M: 18,
  N: 20, O: 11, P: 3, Q: 6, R: 8, S: 12, T: 14, U: 16, V: 10, W: 22, X: 25, Y: 24, Z: 23,
};

function cfEvenValue(ch: string): number {
  if (/\d/.test(ch)) return Number(ch);
  return ch.charCodeAt(0) - 65;
}

const CF_PERSON = /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/;

/**
 * Codice fiscale: 16 characters for a person (with check letter),
 * or 11 digits for a company (same algorithm as the Partita IVA).
 */
/** The check letter (16th character) for the first 15 characters of a personal codice fiscale. */
export function codiceFiscaleCheck(first15: string): string {
  const v = first15.toUpperCase();
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    const ch = v[i] ?? '';
    sum += i % 2 === 0 ? (CF_ODD[ch] ?? 0) : cfEvenValue(ch);
  }
  return String.fromCharCode(65 + (sum % 26));
}

export function isValidCodiceFiscale(input: string): boolean {
  const v = digitsOnly(input).toUpperCase();
  if (/^\d{11}$/.test(v)) return isValidPartitaIva(v);
  if (!CF_PERSON.test(v)) return false;
  // Positions are 1-based in the specification: index 0 is position 1 (odd).
  return codiceFiscaleCheck(v.slice(0, 15)) === v[15];
}

const IBAN_LENGTHS: Record<string, number> = {
  IT: 27, SM: 27, VA: 22, DE: 22, FR: 27, ES: 24, AT: 20, CH: 21, NL: 18, BE: 16, PT: 25, GB: 22, IE: 22,
};

/** IBAN: country length (where known) and ISO 13616 mod-97 check. */
export function isValidIban(input: string): boolean {
  const v = digitsOnly(input).toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(v)) return false;
  const expectedLength = IBAN_LENGTHS[v.slice(0, 2)];
  if (expectedLength !== undefined && v.length !== expectedLength) return false;
  const rearranged = v.slice(4) + v.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const n = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const digit of n) {
      remainder = (remainder * 10 + Number(digit)) % 97;
    }
  }
  return remainder === 1;
}

/** Normalises a company name for duplicate detection. */
export function normaliseCompanyName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\b(s\.?r\.?l\.?s?|s\.?p\.?a\.?|s\.?n\.?c\.?|s\.?a\.?s\.?|di|e|&|the)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
