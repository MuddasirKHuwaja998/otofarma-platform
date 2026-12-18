import { eq } from 'drizzle-orm';
import { computeCodiceFiscale, PATIENT_CONSENT_VERSION, type Sex } from '@oto/shared';
import type { Tx } from './client.js';
import { patients, patientSignatures } from './schema.js';
import { detailsHash } from '../modules/care/formPdf.js';

/** Demo only: comuni of the Naples area with their Belfiore codes (checked against the ISTAT/ANPR list). */
const PLACES = [
  { code: 'F839', label: 'Napoli (NA)' },
  { code: 'G964', label: 'Pozzuoli (NA)' },
  { code: 'L259', label: 'Torre del Greco (NA)' },
  { code: 'E054', label: 'Giugliano in Campania (NA)' },
  { code: 'G902', label: 'Portici (NA)' },
  { code: 'H703', label: 'Salerno (SA)' },
];

const MALE_A = new Set(['luca', 'andrea', 'nicola', 'mattia', 'elia']);
export const demoSex = (first: string): Sex => (/a$/i.test(first) && !MALE_A.has(first.toLowerCase()) ? 'F' : 'M');

/** Complete, consistent identity for a fictional demo patient: the codice fiscale is worked out from it. */
export function demoIdentity(first: string, last: string, birthDate: string, sex: Sex, placeIndex = 0) {
  const place = PLACES[placeIndex % PLACES.length]!;
  const taxCode = computeCodiceFiscale({ lastName: last, firstName: first, sex, birthDate, placeCode: place.code })!;
  return { sex, birthDate, birthPlace: place.label, birthPlaceCode: place.code, taxCode };
}

/** A believable hand-drawn signature (a few cursive strokes), different for each name. */
function demoStrokes(name: string): { width: number; height: number; strokes: [number, number][][] } {
  let seed = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const strokes: [number, number][][] = [];
  let x = 40;
  for (const word of name.split(' ').slice(0, 2)) {
    const pts: [number, number][] = [];
    const len = 90 + word.length * 14;
    const amp = 22 + rnd() * 14;
    const freq = 0.09 + rnd() * 0.05;
    for (let i = 0; i <= len; i += 4) pts.push([Math.round((x + i) * 10) / 10, Math.round((110 - Math.sin(i * freq) * amp - (i / len) * 18 + Math.cos(i * 0.31) * 6) * 10) / 10]);
    strokes.push(pts);
    x += len + 30;
  }
  // The underline flourish.
  strokes.push(Array.from({ length: 30 }, (_, i) => [60 + i * 12, 165 - Math.sin(i / 5) * 6] as [number, number]));
  return { width: 600, height: 220, strokes };
}

/** Marks a demo patient's form as signed on the screen (a new signature when the details changed). */
export async function demoSign(tx: Tx, p: typeof patients.$inferSelect, by: string, at: Date) {
  const [sig] = await tx
    .insert(patientSignatures)
    .values({ patientId: p.id, method: 'screen', strokes: demoStrokes(`${p.firstName} ${p.lastName}`), detailsHash: detailsHash(p), consentVersion: p.consentVersion ?? PATIENT_CONSENT_VERSION, signedBy: by, signedAt: at })
    .returning({ id: patientSignatures.id });
  const [u] = await tx.update(patients).set({ formSignedAt: at, formSignMethod: 'screen', formSignatureId: sig!.id }).where(eq(patients.id, p.id)).returning();
  return u!;
}
