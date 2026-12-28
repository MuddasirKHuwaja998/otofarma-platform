/**
 * What Miko's report code (makePaper in his offline app, used as it is by the platform: web/public/s112/report.html)
 * needs to draw a check-up's report: his results with the day and time of each test, the patient, the tests not done
 * and the number for the barcode. Days and times are Italy's.
 */

export interface PaperInput {
  number: string;
  /** A finished check-up gets his final report ("Report del percorso", with the tests not done); otherwise his summary. */
  completed: boolean;
  tests: string[];
  results: Record<string, { result: Record<string, unknown>; doneAt: string } | undefined>;
  /** The engine's person (age, sex, days and months old), as saved with the check-up. */
  person: Record<string, unknown> | null;
  patient: { firstName: string; lastName: string; birthDate: string | null; sex: string | null; code: string; birthPlace?: string | null };
}

const rome = (when: string | Date, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', ...opts }).format(new Date(when));
/** "28/12/2026", in Italy. */
export const paperDay = (when: string | Date) => rome(when, { day: '2-digit', month: '2-digit', year: 'numeric' });
/** "09:05", in Italy. */
export const paperTime = (when: string | Date) => rome(when, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** His barcode takes digits: "SC-2026-00012" → "26000012". */
export function paperSerial(number: string): string {
  const m = /(\d{4})\D*(\d+)\s*$/.exec(number);
  return m ? `${m[1]!.slice(2)}${m[2]!.padStart(6, '0')}` : number.replace(/\D/g, '').slice(-8) || '00000000';
}

/** The arguments of his makePaper(results, ids, details, created, logo, demo, context), as one object. */
export function paperPayload(c: PaperInput, now: Date = new Date()) {
  const ids = c.tests.filter((id) => c.results[id]);
  const results = Object.fromEntries(
    ids.map((id) => {
      const r = c.results[id]!;
      return [id, { ...r.result, at: paperTime(r.doneAt), date: paperDay(r.doneAt), example: false }];
    }),
  );
  const p = c.patient;
  const birth = p.birthDate ? p.birthDate.slice(0, 10).split('-').reverse().join('/') : '';
  return {
    ids,
    results,
    details: true,
    created: `${paperDay(now)} · ${paperTime(now)}`,
    context: {
      final: c.completed,
      ids,
      skipped: c.completed ? c.tests.filter((id) => !c.results[id]) : [],
      files: [],
      session: paperSerial(c.number),
      person: {
        name: p.firstName,
        surname: p.lastName,
        fullName: `${p.firstName} ${p.lastName}`.trim(),
        birth,
        sex: p.sex === 'M' || p.sex === 'F' ? p.sex : '',
        // His header prints "Luogo di nascita …" when it is known (the platform has it from the codice fiscale).
        city: (p.birthPlace ?? '').trim(),
        code: p.code,
        ...(c.person ?? {}),
      },
    },
  };
}

/** His file name ("Otofarma_Percorso_28-12-2026.pdf") with the patient's name, since a shop keeps many. */
export function paperFileName(c: Pick<PaperInput, 'completed' | 'number' | 'patient'>, now: Date = new Date()): string {
  const name = `${c.patient.lastName}_${c.patient.firstName}`.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '');
  return `Otofarma_${c.completed ? 'Percorso' : 'Cumulativo'}_${name || paperSerial(c.number)}_${paperDay(now).replaceAll('/', '-')}.pdf`;
}
