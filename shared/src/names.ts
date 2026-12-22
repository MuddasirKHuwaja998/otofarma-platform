/**
 * People's names as people say them. A name typed as a username or an email ("muddsir_khuwaja",
 * "mario.rossi87@gmail.com"), in capitals ("ANNA FERRARO") or all lower case becomes "Muddsir Khuwaja",
 * "Mario Rossi", "Anna Ferraro". Names already written with care ("Maria De Luca", "D'Angelo", "McKenzie") are left
 * as they are. Titles ("Dott.ssa", "Sig.") are kept in the full name but skipped when greeting someone.
 */

const TITLE = /^(dott\.?(ssa)?|dr\.?(ssa)?|prof\.?(ssa)?|sig\.?(ra|na)?|ing\.?|avv\.?|arch\.?|rag\.?|geom\.?|mr\.?|mrs\.?|ms\.?|miss)$/i;
/**
 * Small words that stay lower case in the middle of a re-cased name ("van der Berg"). Italian surnames keep theirs
 * capitalised ("De Luca", "Di Maio", "Della Valle"), as on Italian documents.
 */
const PARTICLES = new Set(['van', 'von', 'der', 'den', 'ten', 'ter']);
/** Words skipped for initials ("Maria Grazia De Luca" → "ML"). */
const SKIP_INITIAL = new Set([...PARTICLES, 'di', 'de', 'del', 'della', 'dei', 'degli', 'delle', 'da', 'dal', 'dalla']);

const isLetter = (c: string) => /\p{L}/u.test(c);

function capWord(w: string, first: boolean): string {
  const lower = w.toLocaleLowerCase('it-IT');
  if (!first && PARTICLES.has(lower)) return lower;
  // "d'angelo" → "D'Angelo", "anna-maria" → "Anna-Maria"
  return lower.replace(/(^|['’\-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toLocaleUpperCase('it-IT'));
}

/** A clean full name for showing and greeting. Never empty when the input has any letter. */
export function tidyName(raw: string | null | undefined): string {
  let s = (raw ?? '').normalize('NFC').trim();
  if (!s) return '';
  if (s.includes('@')) s = s.split('@')[0]!; // an email: its local part
  s = s
    .replace(/[_+]+/g, ' ') // username separators
    .replace(/(\p{L})\.(?=\p{L}{2,})/gu, '$1 ') // "mario.rossi" (but not "Dott.ssa"-style abbreviations, see below)
    .replace(/\d+/g, ' ') // "rossi87"
    .replace(/[^\p{L}\p{M}'’.\- ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Undo the split of known abbreviations ("Dott ssa" came from "Dott.ssa").
  s = s.replace(/\b(dott|prof|dr|sig)\s(ssa|ra|na)\b/gi, '$1.$2');
  if (!s || ![...s].some(isLetter)) return (raw ?? '').trim();
  const letters = [...s].filter(isLetter).join('');
  const allLower = letters === letters.toLocaleLowerCase('it-IT');
  const allUpper = letters === letters.toLocaleUpperCase('it-IT') && letters.length > 1;
  const words = s.split(' ');
  if (allLower || allUpper) return words.map((w, i) => (TITLE.test(w) ? capWord(w, true) : capWord(w, i === 0))).join(' ');
  // Mixed case: keep the person's own spelling, only fix words entirely in lower case at the start ("muddsir Khuwaja").
  return words.map((w, i) => (w === w.toLocaleLowerCase('it-IT') && !(i > 0 && PARTICLES.has(w)) ? capWord(w, true) : w)).join(' ');
}

/** The first name to greet someone with: no title, no underscore, properly capitalised. */
export function greetName(raw: string | null | undefined): string {
  const parts = tidyName(raw).split(' ').filter(Boolean);
  return parts.find((p) => !TITLE.test(p) && [...p].some(isLetter)) ?? parts[0] ?? '';
}

/** Two letters for an avatar: first and last name, titles skipped ("Dott.ssa Valeria Conte" → "VC"). */
export function nameInitials(raw: string | null | undefined): string {
  const parts = tidyName(raw)
    .split(' ')
    .filter((p) => p && !TITLE.test(p) && !SKIP_INITIAL.has(p.toLocaleLowerCase('it-IT')));
  if (!parts.length) return '?';
  const pick = parts.length > 1 ? [parts[0]!, parts[parts.length - 1]!] : [parts[0]!];
  return pick.map((p) => [...p].find(isLetter)?.toLocaleUpperCase('it-IT') ?? '').join('') || '?';
}
