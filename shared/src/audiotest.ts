/**
 * AUDIOTEST: the pure-tone screening engine shared by the web app (which runs the test) and the
 * server (which recomputes every result from the recorded trials, so a stored result always
 * matches what the patient actually answered).
 *
 * Everything clinical here is configurable: the protocol (levels, steps, frequencies, pass limit)
 * is stored by head office and must be approved by Otofarma Holding's clinical team before the
 * test is used with patients. Until then the platform runs it in a marked trial mode.
 */

export const AUDIOTEST_FREQUENCIES = [500, 1000, 2000, 4000] as const;
export type AudioFrequency = (typeof AUDIOTEST_FREQUENCIES)[number];

export const EARS = ['right', 'left'] as const;
export type Ear = (typeof EARS)[number];

export const SCREENING_METHODS = ['threshold', 'screening'] as const;
export type ScreeningMethod = (typeof SCREENING_METHODS)[number];

export const SCREENING_STATUSES = ['in_progress', 'completed', 'abandoned'] as const;
export type ScreeningStatus = (typeof SCREENING_STATUSES)[number];

export const SCREENING_OUTCOMES = ['pass', 'refer', 'incomplete', 'unreliable'] as const;
export type ScreeningOutcome = (typeof SCREENING_OUTCOMES)[number];

export const SCREENING_MODES = ['calibrated', 'uncalibrated'] as const;
export type ScreeningMode = (typeof SCREENING_MODES)[number];

export const POINT_STATUSES = ['threshold', 'no_response', 'incomplete', 'pass', 'refer', 'not_tested'] as const;
export type PointStatus = (typeof POINT_STATUSES)[number];

/** Classic hearing-level bands used as the chart's reference ranges (dB HL, upper bound included). */
export const HEARING_BANDS = [
  { id: 'normal', from: -10, to: 25 },
  { id: 'mild', from: 26, to: 40 },
  { id: 'moderate', from: 41, to: 55 },
  { id: 'moderately_severe', from: 56, to: 70 },
  { id: 'severe', from: 71, to: 90 },
  { id: 'profound', from: 91, to: 120 },
] as const;
export type HearingBand = (typeof HEARING_BANDS)[number]['id'];

export interface ScreeningProtocol {
  method: ScreeningMethod;
  /** Frequencies in the order they are tested. */
  frequencies: AudioFrequency[];
  /** Ears in the order they are tested. */
  ears: Ear[];
  startLevel: number;
  minLevel: number;
  maxLevel: number;
  /** dB down after a response. */
  stepDown: number;
  /** dB up after no response (once a first response has been given). */
  stepUp: number;
  /** Level presented by the screening (pass/refer) method. */
  screeningLevel: number;
  /** Thresholds at or below this are within the expected range. */
  passLimit: number;
  maxTrialsPerPoint: number;
  /** Test 1000 Hz again at the end of each ear and compare (threshold method). */
  retest: boolean;
  retestTolerance: number;
  /** Share of silent "catch" trials used to spot guessing (0 = none). */
  catchRate: number;
  maxFalseResponses: number;
  toneMs: number;
  pulsed: boolean;
  /** How long after the tone ends a press still counts as a response. */
  responseWindowMs: number;
  gapMinMs: number;
  gapMaxMs: number;
}

/** Starting values, to be reviewed and approved by the clinical team before patient use. */
export const DEFAULT_PROTOCOL: ScreeningProtocol = {
  method: 'threshold',
  frequencies: [1000, 2000, 4000, 500],
  ears: ['right', 'left'],
  startLevel: 40,
  minLevel: 0,
  maxLevel: 80,
  stepDown: 10,
  stepUp: 5,
  screeningLevel: 25,
  passLimit: 25,
  maxTrialsPerPoint: 16,
  retest: true,
  retestTolerance: 10,
  catchRate: 0.1,
  maxFalseResponses: 2,
  toneMs: 1000,
  pulsed: true,
  responseWindowMs: 1500,
  gapMinMs: 1400,
  gapMaxMs: 3200,
};

/** Hard limits no protocol may exceed. */
export const PROTOCOL_LIMITS = { minLevel: -10, maxLevel: 90 } as const;

/** Problems with a protocol, as stable keys (empty when it is usable). */
export function protocolIssues(p: ScreeningProtocol): string[] {
  const issues: string[] = [];
  const freqs = new Set(p.frequencies);
  if (!p.frequencies.length || freqs.size !== p.frequencies.length || p.frequencies.some((f) => !AUDIOTEST_FREQUENCIES.includes(f))) issues.push('frequencies');
  if (!p.ears.length || new Set(p.ears).size !== p.ears.length) issues.push('ears');
  if (p.minLevel < PROTOCOL_LIMITS.minLevel || p.maxLevel > PROTOCOL_LIMITS.maxLevel || p.minLevel >= p.maxLevel) issues.push('levels');
  if (p.startLevel < p.minLevel || p.startLevel > p.maxLevel) issues.push('startLevel');
  if (p.screeningLevel < p.minLevel || p.screeningLevel > p.maxLevel) issues.push('screeningLevel');
  if (p.stepDown <= 0 || p.stepUp <= 0 || p.stepDown > 20 || p.stepUp > 20) issues.push('steps');
  if (p.maxTrialsPerPoint < 4 || p.maxTrialsPerPoint > 40) issues.push('maxTrials');
  if (p.catchRate < 0 || p.catchRate > 0.3) issues.push('catchRate');
  if (p.toneMs < 200 || p.toneMs > 3000 || p.responseWindowMs < 500 || p.gapMinMs < 500 || p.gapMaxMs < p.gapMinMs) issues.push('timing');
  return issues;
}

// ---------------------------------------------------------------------------
// Calibration: how a level in the protocol becomes a digital output level.

/**
 * Digital level (dBFS) that corresponds to 0 dB HL for an approximate consumer set-up at full volume.
 * Used only without a validated calibration profile: results are then relative, never dB HL.
 */
export const NOMINAL_REFERENCE_DBFS: Record<AudioFrequency, number> = { 500: -88, 1000: -95, 2000: -93, 4000: -92 };
/** Ceiling for uncalibrated testing, in relative dB, and the digital output ceilings. */
export const UNCALIBRATED_MAX_LEVEL = 70;
export const MAX_OUTPUT_DBFS = -3;
export const UNCALIBRATED_MAX_OUTPUT_DBFS = -20;

export interface CalibrationRef {
  /** dBFS that produces 0 dB HL at each frequency with the validated headphones and volume. */
  referenceDbfs: Record<AudioFrequency, number>;
  maxLevel: number;
}

/** The highest level that may be presented at each frequency, given the protocol and the calibration. */
export function levelCeilings(protocol: ScreeningProtocol, calibration: CalibrationRef | null): Record<AudioFrequency, number> {
  const out = {} as Record<AudioFrequency, number>;
  for (const f of AUDIOTEST_FREQUENCIES) {
    const ref = calibration ? calibration.referenceDbfs[f] : NOMINAL_REFERENCE_DBFS[f];
    const outputCap = (calibration ? MAX_OUTPUT_DBFS : UNCALIBRATED_MAX_OUTPUT_DBFS) - ref;
    const cap = Math.min(protocol.maxLevel, calibration ? calibration.maxLevel : UNCALIBRATED_MAX_LEVEL, outputCap);
    // Keep the ceiling on the protocol's step grid below the cap.
    out[f] = Math.max(protocol.minLevel, Math.floor(cap / 5) * 5);
  }
  return out;
}

/** Digital output level for a presentation, never above the safety ceiling. */
export function outputDbfs(level: number, freq: AudioFrequency, calibration: CalibrationRef | null): number {
  const ref = calibration ? calibration.referenceDbfs[freq] : NOMINAL_REFERENCE_DBFS[freq];
  return Math.min(ref + level, calibration ? MAX_OUTPUT_DBFS : UNCALIBRATED_MAX_OUTPUT_DBFS);
}

// ---------------------------------------------------------------------------
// The test itself

export interface ScreeningConfig {
  protocol: ScreeningProtocol;
  ceilings: Record<AudioFrequency, number>;
}

export type TrialPhase = 'main' | 'retest';

export interface Trial {
  ear: Ear;
  freq: AudioFrequency;
  phase: TrialPhase;
  /** dB presented; null for a silent catch trial. */
  level: number | null;
  catch: boolean;
  heard: boolean;
}

export interface PointKey {
  ear: Ear;
  freq: AudioFrequency;
  phase: TrialPhase;
}

export interface PointState {
  done: boolean;
  status: PointStatus;
  level: number | null;
  next: number | null;
  trials: number;
}

const sameKey = (t: PointKey, k: PointKey) => t.ear === k.ear && t.freq === k.freq && t.phase === k.phase;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Every point in the order the test visits them. */
export function testPoints(protocol: ScreeningProtocol): PointKey[] {
  const out: PointKey[] = [];
  for (const ear of protocol.ears) {
    for (const freq of protocol.frequencies) out.push({ ear, freq, phase: 'main' });
    if (protocol.method === 'threshold' && protocol.retest && protocol.frequencies.includes(1000)) out.push({ ear, freq: 1000, phase: 'retest' });
  }
  return out;
}

/** Where one point stands, derived only from its trials (so the server reaches the same answer). */
export function pointState(cfg: ScreeningConfig, trials: Trial[], key: PointKey): PointState {
  const p = cfg.protocol;
  const max = Math.min(p.maxLevel, cfg.ceilings[key.freq]);
  const min = p.minLevel;
  const own = trials.filter((t) => !t.catch && t.level !== null && sameKey(t, key));

  if (p.method === 'screening') {
    const level = clamp(p.screeningLevel, min, max);
    const hits = own.filter((t) => t.heard).length;
    const misses = own.length - hits;
    if (hits >= 2) return { done: true, status: 'pass', level, next: null, trials: own.length };
    if (misses >= 2) return { done: true, status: 'refer', level, next: null, trials: own.length };
    return { done: false, status: 'incomplete', level: null, next: level, trials: own.length };
  }

  let start = p.startLevel;
  if (key.phase === 'retest') {
    const first = pointState(cfg, trials, { ...key, phase: 'main' });
    start = first.level !== null ? first.level + 10 : p.startLevel;
  }
  start = clamp(start, min, max);

  const ascending = new Map<number, { n: number; hits: number }>();
  let seenHit = false;
  let prev: Trial | null = null;
  let minHits = 0;
  let maxMisses = 0;
  let n = 0;
  for (const t of own) {
    n++;
    const level = t.level!;
    const isAscending = seenHit && prev !== null && !prev.heard;
    if (isAscending) {
      const a = ascending.get(level) ?? { n: 0, hits: 0 };
      a.n++;
      if (t.heard) a.hits++;
      ascending.set(level, a);
      if (a.hits >= 2) return { done: true, status: 'threshold', level, next: null, trials: n };
    }
    if (t.heard && level <= min) minHits++;
    if (!t.heard && level >= max) maxMisses++;
    if (t.heard) seenHit = true;
    prev = t;
    if (minHits >= 2) return { done: true, status: 'threshold', level: min, next: null, trials: n };
    if (!seenHit && maxMisses >= 2) return { done: true, status: 'no_response', level: null, next: null, trials: n };
    if (n >= p.maxTrialsPerPoint) return { done: true, status: 'incomplete', level: null, next: null, trials: n };
  }
  let next = start;
  if (prev) {
    const level = prev.level!;
    if (prev.heard) next = level - p.stepDown;
    else if (seenHit) next = level + p.stepUp;
    else next = level + Math.max(10, p.stepUp * 2);
  }
  return { done: false, status: 'incomplete', level: null, next: clamp(next, min, max), trials: n };
}

export interface Stimulus extends PointKey {
  level: number | null;
  catch: boolean;
}

/** The next presentation, or null when the test is over. `rand` decides catch trials. */
export function nextStimulus(cfg: ScreeningConfig, trials: Trial[], rand: () => number = Math.random): Stimulus | null {
  for (const key of testPoints(cfg.protocol)) {
    const st = pointState(cfg, trials, key);
    if (st.done) continue;
    const last = trials[trials.length - 1];
    if (st.trials > 0 && cfg.protocol.catchRate > 0 && !last?.catch && rand() < cfg.protocol.catchRate) {
      return { ...key, level: null, catch: true };
    }
    return { ...key, level: st.next, catch: false };
  }
  return null;
}

export function testProgress(cfg: ScreeningConfig, trials: Trial[]): { done: number; total: number; ear: Ear | null } {
  const points = testPoints(cfg.protocol);
  let done = 0;
  let ear: Ear | null = null;
  for (const key of points) {
    if (pointState(cfg, trials, key).done) done++;
    else if (!ear) ear = key.ear;
  }
  return { done, total: points.length, ear };
}

// ---------------------------------------------------------------------------
// Results

export interface PointResult {
  status: PointStatus;
  level: number | null;
  reliable: boolean;
}

export interface RetestResult {
  first: number | null;
  second: number | null;
  diff: number | null;
  ok: boolean;
}

export interface ScreeningSummary {
  method: ScreeningMethod;
  points: Record<Ear, Partial<Record<AudioFrequency, PointResult>>>;
  retest: Partial<Record<Ear, RetestResult>>;
  catchTrials: number;
  falseResponses: number;
  complete: boolean;
  reliable: boolean;
}

/** The result of a test, computed only from its trials and any presses between tones. */
export function summarize(cfg: ScreeningConfig, trials: Trial[], extraPresses = 0): ScreeningSummary {
  const p = cfg.protocol;
  const points = { right: {}, left: {} } as ScreeningSummary['points'];
  const retest: ScreeningSummary['retest'] = {};
  let complete = true;
  let retestsOk = true;
  for (const ear of p.ears) {
    for (const freq of p.frequencies) {
      const main = pointState(cfg, trials, { ear, freq, phase: 'main' });
      const result: PointResult = { status: main.done ? main.status : 'incomplete', level: main.done ? main.level : null, reliable: true };
      if (!main.done || main.status === 'incomplete') complete = false;
      if (freq === 1000 && p.method === 'threshold' && p.retest) {
        const again = pointState(cfg, trials, { ear, freq, phase: 'retest' });
        if (!again.done || again.status === 'incomplete') complete = false;
        const first = result.status === 'threshold' ? result.level : null;
        const second = again.done && again.status === 'threshold' ? again.level : null;
        const diff = first !== null && second !== null ? Math.abs(first - second) : null;
        const ok = diff === null ? first === null && second === null : diff <= p.retestTolerance;
        retest[ear] = { first, second, diff, ok };
        if (!ok) {
          retestsOk = false;
          result.reliable = false;
        }
        if (ok && first !== null && second !== null) result.level = Math.min(first, second);
      }
      points[ear][freq] = result;
    }
  }
  const catches = trials.filter((t) => t.catch);
  const falseResponses = catches.filter((t) => t.heard).length + Math.max(0, extraPresses);
  return {
    method: p.method,
    points,
    retest,
    catchTrials: catches.length,
    falseResponses,
    complete,
    reliable: retestsOk && falseResponses <= p.maxFalseResponses,
  };
}

// ---------------------------------------------------------------------------
// Interpretation (default rules; wording and limits to be approved by the clinical team)

export type EarPattern = 'none' | 'high' | 'low' | 'broad';

export interface Interpretation {
  outcome: ScreeningOutcome;
  ears: Record<Ear, { elevated: AudioFrequency[]; pattern: EarPattern; tested: boolean }>;
  /** Frequencies outside the expected range in at least one ear. */
  affected: AudioFrequency[];
  asymmetry: boolean;
  /** Message keys, in reading order. */
  messages: string[];
  /** Everyday situations that may be harder, as keys. */
  daily: string[];
}

const LOW: AudioFrequency[] = [500, 1000];
const HIGH: AudioFrequency[] = [2000, 4000];

export function isElevated(r: PointResult | undefined, passLimit: number): boolean {
  if (!r) return false;
  if (r.status === 'refer' || r.status === 'no_response') return true;
  return r.status === 'threshold' && r.level !== null && r.level > passLimit;
}

function patternOf(elevated: AudioFrequency[]): EarPattern {
  if (!elevated.length) return 'none';
  const low = elevated.some((f) => LOW.includes(f));
  const high = elevated.some((f) => HIGH.includes(f));
  if (low && high) return 'broad';
  return high ? 'high' : 'low';
}

export function interpret(summary: ScreeningSummary, protocol: ScreeningProtocol): Interpretation {
  const ears = {} as Interpretation['ears'];
  for (const ear of EARS) {
    const tested = protocol.ears.includes(ear);
    const elevated = tested ? protocol.frequencies.filter((f) => isElevated(summary.points[ear][f], protocol.passLimit)) : [];
    ears[ear] = { elevated: [...elevated].sort((a, b) => a - b), pattern: patternOf(elevated), tested };
  }
  const affected = AUDIOTEST_FREQUENCIES.filter((f) => ears.right.elevated.includes(f) || ears.left.elevated.includes(f));

  let asymmetry = false;
  if (summary.method === 'threshold' && protocol.ears.length === 2) {
    let gaps = 0;
    for (const f of protocol.frequencies) {
      const r = summary.points.right[f];
      const l = summary.points.left[f];
      const rv = r?.status === 'no_response' ? protocol.maxLevel + 5 : r?.level;
      const lv = l?.status === 'no_response' ? protocol.maxLevel + 5 : l?.level;
      if (rv != null && lv != null && Math.abs(rv - lv) >= 15) gaps++;
    }
    asymmetry = gaps >= 2;
  }

  if (!summary.complete) return { outcome: 'incomplete', ears, affected, asymmetry: false, messages: ['incomplete', 'repeat'], daily: [] };
  if (!summary.reliable) return { outcome: 'unreliable', ears, affected, asymmetry: false, messages: ['unreliable', 'repeat'], daily: [] };
  if (!affected.length) return { outcome: 'pass', ears, affected, asymmetry: false, messages: ['passWithin', 'passCheck'], daily: [] };

  const patterns = new Set([ears.right.pattern, ears.left.pattern].filter((x) => x !== 'none'));
  const messages: string[] = [];
  if (patterns.has('broad') || (patterns.has('high') && patterns.has('low'))) messages.push('broad');
  else if (patterns.has('high')) messages.push('highFreq');
  else messages.push('lowFreq');
  if (affected.some((f) => HIGH.includes(f))) messages.push('speechNoise', 'hearNotUnderstand');
  const elevatedEars = EARS.filter((e) => ears[e].elevated.length > 0);
  if (elevatedEars.length === 1 && protocol.ears.length === 2) messages.push(elevatedEars[0] === 'right' ? 'oneEarRight' : 'oneEarLeft');
  if (asymmetry) messages.push('asymmetry');
  messages.push('specialist');

  const daily: string[] = [];
  if (affected.some((f) => f >= 1000)) daily.push('conversation');
  if (affected.some((f) => HIGH.includes(f))) daily.push('noise');
  daily.push('tv');
  if (affected.some((f) => LOW.includes(f))) daily.push('quietVoices');
  return { outcome: 'refer', ears, affected, asymmetry, messages, daily };
}

/** The reference band a level falls into (for the chart's legend). */
export function bandFor(level: number): HearingBand {
  return HEARING_BANDS.find((b) => level <= b.to)?.id ?? 'profound';
}
