/**
 * Screening 112 (Miko, December 2026): 112 tests in 16 areas, €20 per area. Miko's own engine (./engine.ts) decides
 * the questions, who each test is for, the calculations and the readings; this file is the typed way in, used by the
 * shop's screens (to show the forms and the result straight away) and by the server (which works every result out
 * again from the answers before saving it, so a saved result always matches Miko's rules).
 */
import { TELEMED_PRICES } from '../booking.js';
import * as E from './engine.js';

/** Revision of Miko's app the engine comes from. */
export const SCREEN_ENGINE = 'Rev.05';
/** Each area with at least one test done costs this (cents), all its tests included. */
export const SCREEN_AREA_PRICE = TELEMED_PRICES.test;

export const SCREEN_AREAS = ['ear', 'eye', 'met', 'heart', 'kidney', 'walk', 'skin', 'lungs', 'mouth', 'bone', 'general', 'bladder', 'brain', 'mind', 'habits', 'women'] as const;
export type ScreenArea = (typeof SCREEN_AREAS)[number];

export type ScreenValue = string | number;
export type ScreenValues = Record<string, ScreenValue>;

export interface ScreenPerson {
  age: number;
  sex: 'M' | 'F' | '';
  monthsOld: number;
  daysOld: number;
}

export interface ScreenTest {
  id: string;
  area: ScreenArea;
  name: string;
  kind: string;
  minutes: number;
  desc: string;
  info: string;
  note: string;
  /** Code of Miko's atlas: the newer tests (protocols, instruments, children). */
  code: string | null;
  device: boolean;
  child: boolean;
  /** How the test is run here: a form, a questionnaire, the digits-in-noise listening test or a symbol test on the screen. */
  runner: 'form' | 'quiz' | 'digits' | 'eye';
}

export interface ScreenField {
  key: string;
  label: string;
  short?: string;
  choices?: [ScreenValue, string][];
  unit?: string;
  min?: number;
  max?: number;
  whole?: boolean;
  optional?: boolean;
  free?: boolean;
  datetime?: boolean;
  length?: number;
  compact?: boolean;
  points?: boolean;
  scale?: boolean;
  ex?: ScreenValue;
  ref?: string;
  step?: number;
  /** Shown only when this answers true for the values so far. */
  when?: (v: ScreenValues) => boolean;
  /** The unit when it depends on another answer. */
  units?: (v: ScreenValues) => string;
}

export interface ScreenStep {
  title: string;
  fields: ScreenField[];
}

export interface ScreenResult {
  value: string;
  unit: string;
  label: string;
  rows: [string, string][];
  text: string;
  alert?: string;
  urgent?: boolean;
  /** The answers the result was worked out from (forms). */
  values?: ScreenValues;
  /** Symbol tests: the last run of each eye. */
  eyes?: Partial<Record<ScreenEye, { score: string; dist: number; px: number; calibrated: boolean; signature: string }>>;
  eye?: ScreenEye;
  /** U05: every attempt in this check-up (time, score), as Miko's app keeps it. */
  history?: [string, string][];
  [k: string]: unknown;
}

export interface ScreenReading {
  title: string;
  summary: string;
  action: string;
  short: string;
}

export interface ScreenChartRow {
  label: string;
  value: number;
  total: number;
  pretty: string;
  color: string;
}
export interface ScreenChart {
  title: string;
  caption: string;
  kind: 'bars' | 'ticks' | 'impact' | 'tags' | 'series';
  rows: ScreenChartRow[];
  seq?: boolean[];
  axis: [string, string] | null;
}

type RawTest = { a: ScreenArea; name: string; kind: string; min: number; desc: string; info: string; note?: string; code?: string; device?: boolean; child?: boolean; ref: [string, string]; links?: [string, string][] };
const raw = E.tests as Record<string, RawTest>;
const rawForms = E.forms as Record<string, [string, ...ScreenField[]][]>;
const rawQuestions = E.questions as Record<string, string[]>;

const runnerOf = (id: string): ScreenTest['runner'] => (rawQuestions[id] ? 'quiz' : id === 'U02' ? 'digits' : id === 'V01' || id === 'V02' ? 'eye' : 'form');

/** Every test, in Miko's order (by area, then as he listed them). */
export const SCREEN_TESTS: readonly ScreenTest[] = SCREEN_AREAS.flatMap((a) =>
  (E.areaIds(a) as string[]).map((id) => {
    const t = raw[id]!;
    return { id, area: a, name: t.name, kind: t.kind, minutes: t.min, desc: t.desc, info: t.info, note: t.note ?? '', code: t.code ?? null, device: !!t.device, child: !!t.child, runner: runnerOf(id) };
  }),
);
const byId = new Map(SCREEN_TESTS.map((t) => [t.id, t]));
export const screenTest = (id: string): ScreenTest | null => byId.get(id) ?? null;
export const isScreenTest = (id: string) => byId.has(id);
export const testsOfArea = (a: ScreenArea) => SCREEN_TESTS.filter((t) => t.area === a).map((t) => t.id);

/** Area name and subtitle, as Miko wrote them. The second text of some areas is a list of search words, not a subtitle. */
export const areaName = (a: ScreenArea): string => (E.areas as Record<string, [string, string]>)[a]![0];
export const areaWords = (a: ScreenArea): string => (E.areas as Record<string, [string, string]>)[a]![1];
/** What an area covers, in a sentence (shown before its tests). */
export const areaIntro = (a: ScreenArea): string => (E.bundles as Record<string, string>)[a] ?? '';
/** The question to take to the doctor for an area. */
export const areaQuestion = (a: ScreenArea): string => (E.questionsForDoctor as Record<string, string>)[a] ?? '';

/** Method and reading sources of a test: [name, link]. */
export const testSources = (id: string): [string, string][] => {
  try {
    return E.refsFor(id) as [string, string][];
  } catch {
    const t = raw[id];
    return t ? [t.ref, ...(t.links ?? [])] : [];
  }
};

// ---------------------------------------------------------------------------
// Who a test is for

/** Age, months and days of life today from an ISO date of birth (as Miko's patient card works them out). */
export function screenPerson(birthIso: string, sex: string | null | undefined, todayIso: string): ScreenPerson | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthIso);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const age = E.ageAt(`${m[3]}/${m[2]}/${m[1]}`, todayIso) as number | null;
  if (age === null || age > 125) return null;
  const [y, mo, d] = todayIso.split('-').map(Number) as [number, number, number];
  return {
    age,
    sex: sex === 'M' || sex === 'F' ? sex : '',
    monthsOld: (y - year) * 12 + mo - month - Number(d < day),
    daysOld: Math.floor((Date.UTC(y, mo - 1, d) - Date.UTC(year, month - 1, day)) / 864e5),
  };
}

/** Why a test does not suit this person ("" when it does), in Miko's words. */
export const whyNot = (id: string, p: ScreenPerson): string => E.restriction(id, p) as string;
export const suits = (id: string, p: ScreenPerson) => !whyNot(id, p);
/** The tests of an area that suit this person. */
export const suitableTests = (a: ScreenArea, p: ScreenPerson) => testsOfArea(a).filter((id) => suits(id, p));
/** Tests sorted in Miko's order: area by area, then within the area. */
export const arrangeTests = (ids: readonly string[]) => SCREEN_TESTS.filter((t) => ids.includes(t.id)).map((t) => t.id);
export const areasOf = (ids: readonly string[]) => SCREEN_AREAS.filter((a) => ids.some((id) => byId.get(id)?.area === a));

// ---------------------------------------------------------------------------
// Forms

/** Answers that come from the patient card and cannot be changed in a test. */
export const PERSON_KEYS = ['age', 'sex', 'monthsOld', 'daysOld'] as const;

export const formSteps = (id: string): ScreenStep[] | null => rawForms[id]?.map(([title, ...fields]) => ({ title, fields })) ?? null;
export const shownFields = (fields: ScreenField[], v: ScreenValues) => fields.filter((f) => !f.when || f.when(v));
export const fieldUnit = (f: ScreenField, v: ScreenValues) => (f.units ? f.units(v) : (f.unit ?? ''));
/** Instrument, date and notes: optional details shown folded away. */
export const isMetaField = (f: ScreenField) => ['model', 'taken', 'range', 'reportNote'].includes(f.key);

/**
 * Where a test starts: the answers fixed by the patient card, plus what this patient already answered in another test
 * of the same check-up (height, weight, waist, cholesterol…), to be checked rather than typed again.
 */
export function startValues(id: string, p: ScreenPerson, done: Record<string, { values?: ScreenValues }>) {
  const r = E.fillShared(id, p, done, false) as { values: ScreenValues; sources: string[]; keys: string[] };
  return { values: r.values, reusedFrom: r.sources, reusedKeys: r.keys };
}

/** Extra report limits some tests accept (creatinine range, spirometry LLN), outside the form. */
export function referenceFields(id: string, step: number, v: ScreenValues): { key: string; label: string; unit: string }[] {
  if (id === 'M07' && step === 0)
    return [
      { key: 'creaMin', label: 'Minimo', unit: 'mg/dL' },
      { key: 'creaMax', label: 'Massimo', unit: 'mg/dL' },
    ];
  if (id === 'R07' && step === 1 && v.report === 1)
    return [
      { key: 'llfev', label: 'LLN del FEV1', unit: 'L' },
      { key: 'llfvc', label: 'LLN della FVC', unit: 'L' },
      { key: 'llratio', label: 'LLN del rapporto FEV1/FVC', unit: '%' },
    ];
  return [];
}
export const referenceHint = (id: string) =>
  id === 'M07' ? 'Trascrivi entrambi i limiti della creatinina dal laboratorio.' : 'Usa i limiti inferiori di normalità (LLN) della stessa fase del referto. Inserisci il rapporto in percentuale.';

/** Message under a field that is not right, as in Miko's app. */
export function fieldError(f: ScreenField, v: ScreenValues): string {
  if (f.free) return 'Controlla il testo o la data. Usa caratteri latini.';
  if (f.choices) return 'Seleziona un’opzione.';
  return `Usa ${f.whole ? 'un intero' : 'un numero'} tra ${String(f.min).replace('.', ',')} e ${f.max} ${fieldUnit(f, v)}.`.replace(/ \.$/, '.');
}

export interface StepCheck {
  values: ScreenValues;
  /** Field key → message. */
  errors: Record<string, string>;
  /** A problem with the answers taken together (Miko's exclusions), or "". */
  problem: string;
}

/**
 * Checks one step of a form as Miko's app does: hidden answers dropped, empty optional answers removed, every answer
 * read and kept within its limits, the report limits checked, then the answers so far checked together.
 */
export function checkStep(id: string, step: number, input: ScreenValues): StepCheck {
  const steps = rawForms[id];
  if (!steps || !steps[step]) throw new Error('Test o passaggio non valido');
  const values: ScreenValues = { ...input };
  const errors: Record<string, string> = {};
  const fields = steps[step]!.slice(1) as ScreenField[];
  for (const f of fields) {
    if (f.when && !f.when(values)) {
      if (raw[id]!.code) delete values[f.key];
      continue;
    }
    if (f.optional && !String(values[f.key] ?? '').trim()) {
      delete values[f.key];
      continue;
    }
    const v = E.normalize(f, values[f.key]) as ScreenValue | null;
    if (v === null) errors[f.key] = fieldError(f, values);
    else values[f.key] = v;
  }
  if (Object.keys(errors).length) return { values, errors, problem: '' };
  const refs = referenceFields(id, step, values);
  if (refs.length) {
    for (const r of refs) {
      const text = String(values[r.key] ?? '').trim();
      if (!text) {
        delete values[r.key];
        continue;
      }
      const n = Number(text.replace(',', '.'));
      const limit = r.key === 'llratio' ? 100 : r.key.startsWith('crea') ? 30 : 15;
      if (!/^\d+([.,]\d+)?$/.test(text) || n > limit || n <= 0) errors[r.key] = `Indica un valore positivo fino a ${limit} oppure lascia vuoto.`;
      else values[r.key] = n;
    }
    if (!Object.keys(errors).length && id === 'M07' && (values.creaMin != null || values.creaMax != null) && !(Number(values.creaMin) < Number(values.creaMax)))
      errors.creaMin = 'Trascrivi entrambi i limiti in ordine crescente, oppure lasciali vuoti.';
    if (Object.keys(errors).length) return { values, errors, problem: '' };
  } else if (id === 'M07' && step === 0) {
    delete values.creaMin;
    delete values.creaMax;
  }
  const validated = steps.slice(0, step + 1).flatMap(([, ...fs]) => (fs as ScreenField[]).map((f) => [f.key, values[f.key]]));
  const problem = E.exclusion(id, Object.fromEntries(validated)) as string;
  return { values, errors, problem: problem || '' };
}

export class ScreenInputError extends Error {
  constructor(
    message: string,
    readonly step: number,
    readonly errors: Record<string, string>,
  ) {
    super(message);
  }
}

/** The answers fixed by the patient card, for a test that asks them. */
export function personValues(id: string, p: ScreenPerson): ScreenValues {
  const out: ScreenValues = {};
  for (const k of PERSON_KEYS) if (E.hasField(id, k)) out[k] = p[k];
  return out;
}

/**
 * The result of a form, from the answers: every step checked again (the patient card's age and sex always win), then
 * Miko's calculation. Throws ScreenInputError when an answer is missing or wrong.
 */
export function computeForm(id: string, input: ScreenValues, p: ScreenPerson): ScreenResult {
  const steps = rawForms[id];
  if (!steps) throw new Error('Questa prova non ha un modulo');
  const why = whyNot(id, p);
  if (why) throw new ScreenInputError(why, 0, {});
  let values: ScreenValues = { ...input, ...personValues(id, p) };
  for (let i = 0; i < steps.length; i++) {
    const c = checkStep(id, i, values);
    if (Object.keys(c.errors).length) throw new ScreenInputError(Object.values(c.errors)[0]!, i, c.errors);
    if (c.problem) throw new ScreenInputError(c.problem, i, {});
    values = c.values;
  }
  const r = E.compute(id, values) as ScreenResult;
  return { ...r, values };
}

// ---------------------------------------------------------------------------
// Questionnaires (U01, U05, G04)

export function quizOf(id: string) {
  const questions = rawQuestions[id];
  if (!questions) return null;
  const falls = id === 'G04';
  return {
    questions,
    options: (falls ? [[0, 'No'], [1, 'Sì']] : [[0, 'Mai'], [2, 'A volte'], [4, 'Spesso']]) as [number, string][],
    prompt: falls ? 'Considera il profilo di una persona di almeno 65 anni.' : id === 'U05' ? 'Pensa a una giornata con acufene.' : 'Considera le tue abitudini di ascolto.',
  };
}

/**
 * A questionnaire's result. U05 also lists its attempts in this check-up, as Miko's app does when it saves it
 * ("Questionario demo · Rev. 00", then "Prova 1 · 11:06 → 34 / 100"…): `time` is the hour of this attempt ("11:06").
 */
export function computeQuiz(id: string, answers: number[], previous?: ScreenResult | null, time?: string): ScreenResult {
  if (!rawQuestions[id]) throw new Error('Questionario non valido');
  const r = { ...(E.quiz(id, answers) as ScreenResult), answers };
  if (id !== 'U05' || !time) return r;
  const history: [string, string][] = [...(previous?.history ?? []), [time, r.value]];
  return { ...r, rows: [...r.rows, ['Questionario demo', 'Rev. 00'], ...history.map(([t, s], i): [string, string] => [`Prova ${i + 1} · ${t}`, `${s} / 100`])], history };
}

// ---------------------------------------------------------------------------
// Digits in noise (U02)

export const DIGITS_START_SNR = 6;
export const DIGITS_LENGTHS = [6, 24] as const;
/** Next signal-to-noise ratio: harder after a right answer, easier after a wrong one (−8…+12 dB). */
export const digitsNext = (snr: number, ok: boolean): number => E.nextLevel(snr, ok) as number;

export interface DigitsTrial {
  /** Three digits played. */
  target: string;
  /** Three digits typed, or "–" for "Non so". */
  input: string;
  repeats: number;
}

/** U02 result from the triplets heard and typed (the levels are worked out again from the answers). */
export function computeDigits(log: DigitsTrial[], length: number): ScreenResult {
  if (!(DIGITS_LENGTHS as readonly number[]).includes(length) || log.length !== length) throw new Error('Prova incompleta');
  let level = DIGITS_START_SNR;
  const trials = log.map((x) => {
    if (!/^\d{3}$/.test(x.target) || !(/^\d{3}$/.test(x.input) || x.input === '–')) throw new Error('Terna non valida');
    const ok = x.input === x.target;
    const row = { target: x.target, input: x.input, ok, db: level, repeats: Math.max(0, Math.min(50, Math.floor(x.repeats) || 0)) };
    level = digitsNext(level, ok);
    return row;
  });
  const correct = trials.filter((x) => x.ok).length;
  const fmt = E.fmt as (n: number, d: number) => string;
  const rows: [string, string][] = [['Riascolti', String(trials.reduce((n, x) => n + x.repeats, 0))]];
  if (length === 24) rows.push(['Rapporto medio, ultime 20 terne', `${fmt(trials.slice(-20).reduce((n, x) => n + x.db, 0) / 20, 1)} dB SNR`]);
  rows.push(...trials.map((x, i): [string, string] => [`Terna ${i + 1} · ${x.db} dB SNR`, `${x.target} / ${x.input}${x.ok ? ' ✓' : ''}`]));
  return {
    value: String(correct),
    unit: `/ ${length}`,
    label: 'Terne riconosciute',
    rows,
    text: 'Per ogni terna sono indicati il rapporto voce/rumore digitale e le cifre proposte / inserite. Dopo una risposta corretta la voce diventa relativamente meno evidente. La prova usa cifre sintetiche e non restituisce un audiogramma.',
    trials,
  };
}

// ---------------------------------------------------------------------------
// Symbols on the screen (V01 far, V02 near)

export const SCREEN_EYES = ['Destro', 'Sinistro'] as const;
export type ScreenEye = (typeof SCREEN_EYES)[number];
/** Where the E opens: 0 right, 1 down, 2 left, 3 up; 4 = not seen. */
export const ORIENTATIONS = ['Destra', 'Basso', 'Sinistra', 'Alto'] as const;
/** Sizes (logMAR) of the six symbols. */
export const EYE_LEVELS: Record<'V01' | 'V02', number[]> = { V01: [0.9, 0.84, 0.78, 0.72, 0.66, 0.6], V02: [1.4, 1.3, 1.2, 1.1, 1, 0.9] };
export const EYE_DISTANCES: Record<'V01' | 'V02', number[]> = { V01: [200, 300], V02: [40] };
/** Size on the screen (CSS px) of a symbol, from the pixels of 5 cm, the distance (cm) and the level. */
export const glyphPx = (px5: number, cm: number, logmar: number): number => E.glyph(px5, cm, logmar) as number;

export interface EyeRun {
  eye: ScreenEye;
  dist: number;
  /** Screen pixels of 5 cm. */
  px: number;
  calibrated: boolean;
  /** Screen size, zoom and orientation when the run was done (to tell whether the two eyes were tested alike). */
  signature: string;
  log: { target: number; v: number }[];
}

/** V01/V02 result for one eye; with the other eye already done in the same conditions, both scores are listed. */
export function computeEye(id: 'V01' | 'V02', run: EyeRun, previous?: ScreenResult | null): ScreenResult {
  if (!EYE_DISTANCES[id].includes(run.dist) || run.log.length !== 6 || run.log.some((x) => ![0, 1, 2, 3].includes(x.target) || ![0, 1, 2, 3, 4].includes(x.v)))
    throw new Error('Prova incompleta');
  const ok = run.log.filter((x) => x.target === x.v).length;
  const r: ScreenResult = {
    value: String(ok),
    unit: '/ 6',
    label: 'Orientamenti riconosciuti',
    rows: [
      ['Occhio', run.eye],
      ['Distanza', `${run.dist} cm`],
      ['Scala', run.calibrated ? 'Regolata a mano' : 'Indicativa'],
      ...run.log.map((x, i): [string, string] => [`Simbolo ${i + 1}`, `${ORIENTATIONS[x.target]} / ${ORIENTATIONS[x.v as 0] ?? '–'}${x.v === x.target ? ' ✓' : ''}`]),
    ],
    text:
      'Sono riportate direzione mostrata e risposta. La prova illustra il riconoscimento di simboli, senza misurare decimi o difetti visivi.' +
      (id === 'V01' ? ' Nel test da lontano influisce anche la memoria della sequenza.' : '') +
      ' Ripeti la prova per l’altro occhio.',
  };
  const other: ScreenEye = run.eye === 'Destro' ? 'Sinistro' : 'Destro';
  const eyes = { ...(previous?.eyes ?? {}), [run.eye]: { score: r.value, dist: run.dist, px: run.px, calibrated: run.calibrated, signature: run.signature } };
  const o = eyes[other];
  if (o && o.dist === run.dist && o.px === run.px && o.calibrated === run.calibrated && o.signature === run.signature) {
    r.rows.splice(3, 0, ['Destro · ultima prova', `${eyes.Destro!.score} / 6`], ['Sinistro · ultima prova', `${eyes.Sinistro!.score} / 6`]);
    r.text += ' Le due serie sono casuali. I punteggi non misurano differenze cliniche tra gli occhi.';
  }
  return { ...r, eyes, eye: run.eye, log: run.log };
}

// ---------------------------------------------------------------------------
// Reading a result

/** Miko's plain-language reading of a result: what it says and what to do next. */
export function readingOf(id: string, r: ScreenResult): ScreenReading | null {
  try {
    return E.reading(id, r) as ScreenReading;
  } catch {
    return null;
  }
}

/** The reference shown with the result (e.g. "Spesso 60–100 bpm") and its note. */
export function referenceOf(id: string, r: ScreenResult): { brief: string; note: string } | null {
  try {
    const x = E.reference(id, r) as { brief?: string; note?: string };
    return { brief: x.brief ?? '', note: x.note ?? '' };
  } catch {
    return null;
  }
}

/** Miko's chart of a result. */
export function chartOf(id: string, r: ScreenResult): ScreenChart | null {
  try {
    const d = E.diagram(id, r) as Omit<ScreenChart, 'axis'>;
    return { ...d, axis: E.axes(d) as [string, string] | null };
  } catch {
    return null;
  }
}
export const chartFraction = (row: ScreenChartRow): number => E.fraction(row) as number;

/** For an area with two results or more: the main data in one line, and the question for the doctor. */
export function areaSummary(a: ScreenArea, done: Record<string, ScreenResult>): { facts: string; question: string } | null {
  try {
    return E.synthesis(a, Object.keys(done), done) as { facts: string; question: string } | null;
  } catch {
    return null;
  }
}

/** Blood pressure: the warning shown while typing very high readings (C01). */
export const highPressure = (v: Record<string, string>): boolean => !!E.highBP(v);
export const HIGH_PRESSURE_ALERT: string = E.bpAlert as string;

/** Miko's example answers for a test (used only to fill the demonstration database, never live). */
export const exampleValues = (id: string): ScreenValues | null => ((E.examples as Record<string, ScreenValues>)[id] ? { ...(E.examples as Record<string, ScreenValues>)[id] } : null);

export { paperDay, paperFileName, paperPayload, paperSerial, paperTime, type PaperInput } from './paper.js';
