/**
 * VISTATEST: an indicative vision screening for the affiliated facilities, rebuilt from Miko's "Screening della
 * vista" page. Seven tests: distance acuity per eye (ETDRS-style E, letter-by-letter scoring), near vision at 40 cm,
 * astigmatism fan, duochrome, Amsler grid, contrast sensitivity and colour discrimination.
 *
 * Every result is a pure function of the recorded answers, so the server recomputes it and a tampered screen
 * cannot change a score. It is a screening, never a diagnosis.
 */

export const VISION_TESTS = ['acuity', 'near', 'astig', 'duo', 'amsler', 'contrast', 'color'] as const;
export type VisionTest = (typeof VISION_TESTS)[number];
/** Tests done one eye at a time (the other covered); the rest are done with both eyes open. */
export const PER_EYE_TESTS: readonly VisionTest[] = ['acuity', 'astig', 'duo', 'amsler'];
export const VISION_EYES = ['R', 'L'] as const;
export type VisionEye = (typeof VISION_EYES)[number];
export const VISION_STATUSES = ['in_progress', 'completed', 'abandoned'] as const;
export type VisionStatus = (typeof VISION_STATUSES)[number];
export const VISION_OUTCOMES = ['normal', 'borderline', 'refer'] as const;
export type VisionOutcome = (typeof VISION_OUTCOMES)[number];
/** Distances offered for the distance tests, in metres. */
export const VISION_DISTANCES = [0.5, 1, 2, 3] as const;
export const NEAR_DISTANCE = 0.4;
export const VISION_CORRECTIONS = ['unknown', 'glasses', 'contacts', 'none'] as const;
export type VisionCorrection = (typeof VISION_CORRECTIONS)[number];
export const VISION_CHECKS = ['brightness', 'light', 'nightMode', 'measured'] as const;
export type VisionCheck = (typeof VISION_CHECKS)[number];
export const RELIABILITY = ['high', 'medium', 'low'] as const;
export type Reliability = (typeof RELIABILITY)[number];

export const OPTO_DIRS = ['up', 'right', 'down', 'left'] as const;
export type OptoDir = (typeof OPTO_DIRS)[number];

export const round2 = (x: number) => Math.round(x * 100) / 100;
const EPS = 1e-9;

// ---------------------------------------------------------------------------
// Sizes

/** logMAR levels from 1.0 (1/10) down to -0.2 (16/10), 0.1 apart. */
export const LOGMAR_LEVELS: readonly number[] = Array.from({ length: 13 }, (_, i) => round2(1 - i * 0.1));

/** Height of the E in millimetres: 5 minutes of arc at logMAR 0, at the given distance. */
export function optotypeMm(logmar: number, distanceM: number): number {
  return distanceM * 1000 * Math.tan(((5 / 60) * Math.PI) / 180) * 10 ** logmar;
}
/** Decimal acuity in tenths (logMAR 0 = 10/10). */
export const decimalTenths = (lm: number) => Math.round(10 * 10 ** -lm);
/** Snellen denominator over 20 (logMAR 0 = 20/20). */
export const snellen20 = (lm: number) => Math.round(20 * 10 ** lm);

/** The smallest E drawn is 5 device pixels: below that the letter is not a letter any more. */
export const MIN_DEVICE_PX = 5;

/** How many logMAR levels this screen can draw at this distance (the finest ones drop out at long distances). */
export function availableLevels(pxPerMm: number, distanceM: number, dpr: number): number {
  const min = MIN_DEVICE_PX / (dpr > 0 ? dpr : 1);
  return LOGMAR_LEVELS.filter((lm) => optotypeMm(lm, distanceM) * pxPerMm >= min).length;
}

// ---------------------------------------------------------------------------
// Acuity (distance and near): ETDRS-style series

export interface LetterTrial {
  /** Index in LOGMAR_LEVELS. */
  level: number;
  dir: OptoDir;
  answer: OptoDir;
}
export interface EtdrsSeriesResult {
  lm: number;
  /** The smallest level shown was passed: the true value may be better (screen too small). */
  top: boolean;
  letters: number;
  start: number;
}
export type SeriesStep<R> = { state: 'next'; level: number } | { state: 'done'; result: R } | { state: 'invalid' };

/** The level the first series starts at (0,5 logMAR, or the smallest the screen can show). */
export const etdrsFirstStart = (available: number) => Math.max(0, Math.min(5, available - 1));
/** The second series starts a little above the first result, to check it. */
export function etdrsSecondStart(available: number, firstLm: number): number {
  return Math.max(0, LOGMAR_LEVELS.slice(0, available).findIndex((m) => m <= firstLm + 0.25 + EPS));
}

/**
 * One series. Five letters per level from `start`; a level is passed with 3 of 5. If the first level is not read
 * with at least 4 of 5, the series starts again from the largest letters. Scoring is letter by letter: 0,02 logMAR per
 * letter read, with every letter of the levels above the start counted as read.
 * `available` is how many levels the screen can draw (the finest ones may be too small at long distances).
 */
export function etdrsSeries(available: number, start: number, trials: readonly LetterTrial[]): SeriesStep<EtdrsSeriesResult> {
  if (available < 1 || available > LOGMAR_LEVELS.length || start < 0 || start >= available) return { state: 'invalid' };
  let s = start;
  let i = start;
  let k = 0;
  let ok = 0;
  let letters = 0;
  for (let t = 0; t < trials.length; t++) {
    const tr = trials[t]!;
    if (tr.level !== i) return { state: 'invalid' };
    if (tr.answer === tr.dir) {
      ok++;
      letters++;
    }
    k++;
    if (k < 5) continue;
    if (s > 0 && i === s && ok < 4) {
      s = 0;
      i = 0;
      k = 0;
      ok = 0;
      letters = 0;
      continue;
    }
    if (ok < 3 || i === available - 1) {
      if (t !== trials.length - 1) return { state: 'invalid' };
      const counted = letters + s * 5;
      return { state: 'done', result: { lm: round2(LOGMAR_LEVELS[0]! + 0.1 - 0.02 * counted), top: i === available - 1 && ok >= 3, letters: counted, start: s } };
    }
    i++;
    k = 0;
    ok = 0;
  }
  return { state: 'next', level: i };
}

export interface AcuityResult {
  lm: number;
  series: [number, number];
  rel: Reliability;
  /** The finest level the screen could draw was reached: the value is "at least" this good. */
  capped: boolean;
  letters: number;
  distanceM: number;
  available: number;
}

/** Two series; the result is their average. Null when the answers do not follow the protocol. */
export function scoreAcuity(available: number, distanceM: number, series: readonly [readonly LetterTrial[], readonly LetterTrial[]]): AcuityResult | null {
  const a = etdrsSeries(available, etdrsFirstStart(available), series[0]);
  if (a.state !== 'done') return null;
  const b = etdrsSeries(available, etdrsSecondStart(available, a.result.lm), series[1]);
  if (b.state !== 'done') return null;
  const df = Math.abs(a.result.lm - b.result.lm);
  return {
    lm: round2((a.result.lm + b.result.lm) / 2),
    series: [a.result.lm, b.result.lm],
    rel: df <= 0.1 + EPS ? 'high' : df <= 0.2 + EPS ? 'medium' : 'low',
    capped: available < LOGMAR_LEVELS.length && (a.result.top || b.result.top),
    letters: Math.round((a.result.letters + b.result.letters) / 2),
    distanceM,
    available,
  };
}

// ---------------------------------------------------------------------------
// Contrast sensitivity

/** Weber contrast of the E, in %, 0,3 log apart (Pelli-Robson-like scale). */
export const CONTRAST_LEVELS: readonly number[] = [100, 50, 25, 12.5, 6.3, 3.2, 1.6, 0.8];

/** Grey (0–255) for a dark E of the given contrast on white, for a display with gamma 2,2. */
export const contrastGrey = (pct: number) => Math.round(255 * (1 - pct / 100) ** (1 / 2.2));

/** One series: up to 3 letters per level, 2 correct to go on, 2 wrong to stop. Result: the last level passed. */
export function contrastSeries(trials: readonly LetterTrial[]): SeriesStep<number | null> {
  let i = 0;
  let ok = 0;
  let ko = 0;
  let last: number | null = null;
  for (let t = 0; t < trials.length; t++) {
    const tr = trials[t]!;
    if (tr.level !== i) return { state: 'invalid' };
    if (tr.answer === tr.dir) ok++;
    else ko++;
    let done = false;
    if (ok >= 2) {
      last = i;
      i++;
      ok = 0;
      ko = 0;
      done = i >= CONTRAST_LEVELS.length;
    } else if (ko >= 2) done = true;
    if (done) return t === trials.length - 1 ? { state: 'done', result: last } : { state: 'invalid' };
  }
  return { state: 'next', level: i };
}

export const lcsOf = (last: number | null) => (last === null ? 0 : round2(Math.log10(100 / CONTRAST_LEVELS[last]!)));

export interface ContrastResult {
  lcs: number;
  series: [number, number];
  rel: Reliability;
}

export function scoreContrast(series: readonly [readonly LetterTrial[], readonly LetterTrial[]]): ContrastResult | null {
  const a = contrastSeries(series[0]);
  const b = contrastSeries(series[1]);
  if (a.state !== 'done' || b.state !== 'done') return null;
  const la = lcsOf(a.result);
  const lb = lcsOf(b.result);
  const df = Math.abs(la - lb);
  return { lcs: round2((la + lb) / 2), series: [la, lb], rel: df <= 0.15 + EPS ? 'high' : df <= 0.3 + EPS ? 'medium' : 'low' };
}

// ---------------------------------------------------------------------------
// Colour discrimination

/** Hue difference of the odd tile, in degrees, from easy to hard. */
export const COLOR_STEPS: readonly number[] = [40, 28, 20, 14, 10, 7, 5, 3.5, 2.5];
export const COLOR_AXES = ['rg', 'by'] as const;
export type ColorAxis = (typeof COLOR_AXES)[number];
/** Base hues per group: red-green and blue-cyan. */
export const COLOR_HUES: Record<ColorAxis, readonly number[]> = { rg: [0, 25, 50, 95], by: [195, 225, 260] };
/** Not reached: no step was seen. */
export const COLOR_NONE = 99;

export interface ColorTrial {
  axis: ColorAxis;
  level: number;
  correct: boolean;
}

/** One series: the two groups alternate; a correct answer makes the next one harder, two misses end the group. */
export function colorSeries(trials: readonly ColorTrial[]): { state: 'next'; axis: ColorAxis; level: number } | { state: 'done'; result: Record<ColorAxis, number> } | { state: 'invalid' } {
  const st = { rg: { i: 0, m: 0, best: COLOR_NONE, end: false }, by: { i: 0, m: 0, best: COLOR_NONE, end: false } };
  let ax: ColorAxis = 'by';
  const pick = (): ColorAxis | null => {
    const open = COLOR_AXES.filter((k) => !st[k].end);
    if (!open.length) return null;
    ax = open.length === 2 ? (ax === 'rg' ? 'by' : 'rg') : open[0]!;
    return ax;
  };
  let cur = pick();
  for (const tr of trials) {
    if (!cur || tr.axis !== cur || tr.level !== st[cur].i) return { state: 'invalid' };
    const s = st[cur];
    if (tr.correct) {
      s.best = COLOR_STEPS[s.i]!;
      s.i++;
      s.m = 0;
      if (s.i >= COLOR_STEPS.length) s.end = true;
    } else {
      s.m++;
      if (s.m >= 2) s.end = true;
    }
    cur = pick();
  }
  return cur ? { state: 'next', axis: cur, level: st[cur].i } : { state: 'done', result: { rg: st.rg.best, by: st.by.best } };
}

export interface ColorResult {
  rg: number;
  by: number;
  series: [Record<ColorAxis, number>, Record<ColorAxis, number>];
  rel: Reliability;
}

export function scoreColor(series: readonly [readonly ColorTrial[], readonly ColorTrial[]]): ColorResult | null {
  const a = colorSeries(series[0]);
  const b = colorSeries(series[1]);
  if (a.state !== 'done' || b.state !== 'done') return null;
  const ix = (v: number) => (v >= COLOR_NONE ? -1 : COLOR_STEPS.indexOf(v));
  const avg = (k: ColorAxis) => (a.result[k] >= COLOR_NONE || b.result[k] >= COLOR_NONE ? Math.max(a.result[k], b.result[k]) : round2((a.result[k] + b.result[k]) / 2));
  const df = Math.max(Math.abs(ix(a.result.rg) - ix(b.result.rg)), Math.abs(ix(a.result.by) - ix(b.result.by)));
  return { rg: avg('rg'), by: avg('by'), series: [a.result, b.result], rel: df <= 1 ? 'high' : df <= 2 ? 'medium' : 'low' };
}

// ---------------------------------------------------------------------------
// Astigmatism, duochrome, Amsler

/** Meridian pairs of the clock fan ("" = all lines look the same). */
export const ASTIG_ANSWERS = ['', '1-7', '2-8', '3-9', '4-10', '5-11', '6-12'] as const;
export type AstigAnswer = (typeof ASTIG_ANSWERS)[number];
export interface AstigResult {
  axis: AstigAnswer;
  rel: Reliability;
  series: [AstigAnswer, AstigAnswer];
}
export function scoreAstig(a: AstigAnswer, b: AstigAnswer): AstigResult {
  return { axis: a || b, rel: a === b ? 'high' : 'low', series: [a, b] };
}

export const DUO_ANSWERS = ['red', 'equal', 'green'] as const;
export type DuoAnswer = (typeof DUO_ANSWERS)[number];
export interface DuoResult {
  corrected: DuoAnswer;
  uncorrected: DuoAnswer | null;
}

export const AMSLER_ISSUES = ['distorted', 'edges', 'missing'] as const;
export type AmslerIssue = (typeof AMSLER_ISSUES)[number];
export const AMSLER_ZONES = ['ul', 'ur', 'c', 'll', 'lr'] as const;
export type AmslerZone = (typeof AMSLER_ZONES)[number];
export interface AmslerResult {
  issues: AmslerIssue[];
  zones: AmslerZone[];
}
/** Three yes/no questions (yes = normal), then the zones of the grid where the problem is seen. */
export function scoreAmsler(answers: readonly [boolean, boolean, boolean], zones: readonly AmslerZone[]): AmslerResult {
  const issues = AMSLER_ISSUES.filter((_, i) => !answers[i]);
  return { issues, zones: issues.length ? [...new Set(zones)] : [] };
}

// ---------------------------------------------------------------------------
// Findings

export interface VisionResults {
  acuity?: Partial<Record<VisionEye, AcuityResult>>;
  near?: AcuityResult;
  astig?: Partial<Record<VisionEye, AstigResult>>;
  duo?: Partial<Record<VisionEye, DuoResult>>;
  amsler?: Partial<Record<VisionEye, AmslerResult>>;
  contrast?: ContrastResult;
  color?: ColorResult;
}

export type FindingLevel = 'g' | 'b' | 'w';
export type FindingKind = 'acuity' | 'acuityDiff' | 'near' | 'astig' | 'duo' | 'amsler' | 'contrast' | 'color';
export const FINDING_ADVICE = ['none', 'acuity_mild', 'acuity_low', 'eye_difference', 'presbyopia', 'near_low', 'astigmatism', 'duo_red', 'duo_green', 'amsler', 'contrast', 'color_rg', 'color_by'] as const;
export type FindingAdvice = (typeof FINDING_ADVICE)[number];
export const FINDING_WHO = ['opto_or_ophth_1_3', 'opto_6_12', 'ophth_1_3', 'optician_6_12', 'opto_3_6', 'amsler_urgent', 'ophth_6_12', 'ophth_next'] as const;
export type FindingWho = (typeof FINDING_WHO)[number];

export interface VisionFinding {
  kind: FindingKind;
  /** R, L, or B for both eyes open. */
  eye: 'R' | 'L' | 'B';
  level: FindingLevel;
  rel: Reliability | null;
  /** 0–1, for the bar on the report. */
  bar: number | null;
  advice: FindingAdvice;
  who: FindingWho;
  /** The reference the value is compared with (logMAR or logCS limit), when there is one. */
  limit: number | null;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** The rows of the result, in report order, with the reference values for adults (stricter limits under 60). */
export function visionFindings(r: VisionResults, age: number | null): VisionFinding[] {
  const out: VisionFinding[] = [];
  const old = age !== null && age >= 60;
  for (const eye of VISION_EYES) {
    const x = r.acuity?.[eye];
    if (!x) continue;
    const lim = old ? 0.2 : 0.1;
    const level: FindingLevel = x.lm <= lim + EPS ? 'g' : x.lm <= 0.3 + EPS ? 'b' : 'w';
    out.push({ kind: 'acuity', eye, level, rel: x.rel, bar: clamp01((1 - x.lm) / 1.2), advice: level === 'g' ? 'none' : level === 'b' ? 'acuity_mild' : 'acuity_low', who: level === 'w' ? 'opto_or_ophth_1_3' : 'opto_6_12', limit: lim });
  }
  if (r.acuity?.R && r.acuity?.L) {
    const df = round2(Math.abs(r.acuity.R.lm - r.acuity.L.lm));
    const level: FindingLevel = df >= 0.2 - EPS ? 'w' : df > 0.1 + EPS ? 'b' : 'g';
    out.push({ kind: 'acuityDiff', eye: 'B', level, rel: null, bar: null, advice: level === 'g' ? 'none' : 'eye_difference', who: level === 'w' ? 'ophth_1_3' : 'opto_6_12', limit: 0.1 });
  }
  if (r.near) {
    const x = r.near;
    const level: FindingLevel = x.lm <= 0.2 + EPS ? 'g' : x.lm <= 0.4 + EPS ? 'b' : 'w';
    out.push({ kind: 'near', eye: 'B', level, rel: x.rel, bar: clamp01((1 - x.lm) / 1.2), advice: level === 'g' ? 'none' : age !== null && age >= 40 ? 'presbyopia' : 'near_low', who: level === 'w' ? 'opto_or_ophth_1_3' : 'optician_6_12', limit: 0.2 });
  }
  for (const eye of VISION_EYES) {
    const x = r.astig?.[eye];
    if (!x) continue;
    const level: FindingLevel = !x.axis ? 'g' : x.rel === 'high' ? 'w' : 'b';
    out.push({ kind: 'astig', eye, level, rel: x.rel, bar: null, advice: level === 'g' ? 'none' : 'astigmatism', who: 'opto_3_6', limit: null });
  }
  for (const eye of VISION_EYES) {
    const x = r.duo?.[eye];
    if (!x) continue;
    const level: FindingLevel = x.corrected === 'equal' ? 'g' : 'b';
    out.push({ kind: 'duo', eye, level, rel: null, bar: null, advice: x.corrected === 'equal' ? 'none' : x.corrected === 'red' ? 'duo_red' : 'duo_green', who: 'opto_3_6', limit: null });
  }
  for (const eye of VISION_EYES) {
    const x = r.amsler?.[eye];
    if (!x) continue;
    const level: FindingLevel = x.issues.length ? 'w' : 'g';
    out.push({ kind: 'amsler', eye, level, rel: null, bar: null, advice: level === 'g' ? 'none' : 'amsler', who: 'amsler_urgent', limit: null });
  }
  if (r.contrast) {
    const x = r.contrast;
    const good = old ? 1.5 : 1.65;
    const border = old ? 1.35 : 1.5;
    const level: FindingLevel = x.lcs >= good - EPS ? 'g' : x.lcs >= border - EPS ? 'b' : 'w';
    out.push({ kind: 'contrast', eye: 'B', level, rel: x.rel, bar: clamp01(x.lcs / 2.1), advice: level === 'g' ? 'none' : 'contrast', who: level === 'w' ? 'ophth_1_3' : 'ophth_6_12', limit: good });
  }
  if (r.color) {
    const x = r.color;
    const l = (v: number): FindingLevel => (v <= 7 ? 'g' : v <= 14 ? 'b' : 'w');
    const both = [l(x.rg), l(x.by)];
    const level: FindingLevel = both.includes('w') ? 'w' : both.includes('b') ? 'b' : 'g';
    out.push({ kind: 'color', eye: 'B', level, rel: x.rel, bar: clamp01(1 - Math.min(Math.max(x.rg, x.by), 40) / 40), advice: level === 'g' ? 'none' : x.rg >= x.by ? 'color_rg' : 'color_by', who: 'ophth_next', limit: 7 });
  }
  return out;
}

export const worstLevel = (f: readonly VisionFinding[]): FindingLevel => (f.some((x) => x.level === 'w') ? 'w' : f.some((x) => x.level === 'b') ? 'b' : 'g');
export const outcomeOf = (level: FindingLevel): VisionOutcome => (level === 'w' ? 'refer' : level === 'b' ? 'borderline' : 'normal');

/** Which tests are complete: per-eye tests need both eyes. */
export function testsDone(r: VisionResults): Record<VisionTest, 'none' | 'partial' | 'done'> {
  const eyes = (x?: Partial<Record<VisionEye, unknown>>) => (x?.R && x?.L ? 'done' : x?.R || x?.L ? 'partial' : 'none');
  return {
    acuity: eyes(r.acuity),
    near: r.near ? 'done' : 'none',
    astig: eyes(r.astig),
    duo: eyes(r.duo),
    amsler: eyes(r.amsler),
    contrast: r.contrast ? 'done' : 'none',
    color: r.color ? 'done' : 'none',
  };
}
