import { describe, expect, it } from 'vitest';
import {
  AUDIOTEST_FREQUENCIES,
  DEFAULT_PROTOCOL,
  NOMINAL_REFERENCE_DBFS,
  interpret,
  levelCeilings,
  nextStimulus,
  outputDbfs,
  protocolIssues,
  summarize,
  testProgress,
  type AudioFrequency,
  type Ear,
  type ScreeningConfig,
  type ScreeningProtocol,
  type Trial,
} from './audiotest.js';
import { nameKey, phoneDigits } from './care.js';

type Truth = Record<Ear, Record<AudioFrequency, number>>;

const flat = (v: number): Record<AudioFrequency, number> => ({ 500: v, 1000: v, 2000: v, 4000: v });
const calibrated = { referenceDbfs: { 500: -100, 1000: -105, 2000: -103, 4000: -102 } as Record<AudioFrequency, number>, maxLevel: 90 };

function config(over: Partial<ScreeningProtocol> = {}, calibration: typeof calibrated | null = calibrated): ScreeningConfig {
  const protocol = { ...DEFAULT_PROTOCOL, ...over };
  return { protocol, ceilings: levelCeilings(protocol, calibration) };
}

/** Runs a whole test against a simulated listener; `answer` decides each response. */
function run(cfg: ScreeningConfig, answer: (s: { ear: Ear; freq: AudioFrequency; level: number | null; catch: boolean }, i: number) => boolean, rand = () => 0.99) {
  const trials: Trial[] = [];
  for (let i = 0; i < 2000; i++) {
    const s = nextStimulus(cfg, trials, rand);
    if (!s) return trials;
    trials.push({ ear: s.ear, freq: s.freq, phase: s.phase, level: s.level, catch: s.catch, heard: answer(s, i) });
  }
  throw new Error('test did not finish');
}

const listener = (truth: Truth) => (s: { ear: Ear; freq: AudioFrequency; level: number | null; catch: boolean }) => !s.catch && s.level !== null && s.level >= truth[s.ear][s.freq];

describe('AUDIOTEST engine', () => {
  it('finds a steady listener’s thresholds exactly, on both ears, and passes normal hearing', () => {
    const cfg = config();
    const truth: Truth = { right: { 500: 15, 1000: 10, 2000: 20, 4000: 25 }, left: { 500: 10, 1000: 15, 2000: 15, 4000: 20 } };
    const trials = run(cfg, listener(truth));
    const sum = summarize(cfg, trials);
    expect(sum.complete).toBe(true);
    expect(sum.reliable).toBe(true);
    for (const ear of ['right', 'left'] as const) for (const f of AUDIOTEST_FREQUENCIES) {
      expect(sum.points[ear][f]).toMatchObject({ status: 'threshold', level: truth[ear][f], reliable: true });
    }
    expect(sum.retest.right).toMatchObject({ ok: true, diff: 0 });
    expect(interpret(sum, cfg.protocol)).toMatchObject({ outcome: 'pass', affected: [], messages: ['passWithin', 'passCheck'] });
    expect(testProgress(cfg, trials)).toEqual({ done: 10, total: 10, ear: null });
  });

  it('describes a high-frequency loss in one ear and recommends a specialist', () => {
    const cfg = config();
    const truth: Truth = { right: { 500: 15, 1000: 20, 2000: 45, 4000: 55 }, left: flat(15) };
    const sum = summarize(cfg, run(cfg, listener(truth)));
    const it = interpret(sum, cfg.protocol);
    expect(it.outcome).toBe('refer');
    expect(it.ears.right).toMatchObject({ elevated: [2000, 4000], pattern: 'high' });
    expect(it.ears.left.pattern).toBe('none');
    expect(it.affected).toEqual([2000, 4000]);
    expect(it.asymmetry).toBe(true);
    expect(it.messages).toEqual(['highFreq', 'speechNoise', 'hearNotUnderstand', 'oneEarRight', 'asymmetry', 'specialist']);
    expect(it.daily).toEqual(['conversation', 'noise', 'tv']);
  });

  it('records no response above the safety ceiling instead of going louder', () => {
    const cfg = config({ maxLevel: 70 });
    const truth: Truth = { right: { 500: 30, 1000: 40, 2000: 60, 4000: 120 }, left: flat(20) };
    const trials = run(cfg, listener(truth));
    expect(Math.max(...trials.map((t) => t.level ?? 0))).toBeLessThanOrEqual(70);
    const sum = summarize(cfg, trials);
    expect(sum.points.right[4000]).toMatchObject({ status: 'no_response', level: null });
    expect(interpret(sum, cfg.protocol).ears.right.pattern).toBe('broad');
  });

  it('flags guessing through silent catch trials and an inconsistent retest', () => {
    const cfg = config({ catchRate: 0.3 });
    let flip = 0;
    const presser = () => true; // presses every time, including silent trials
    const sum = summarize(cfg, run(cfg, presser, () => ((flip = (flip + 1) % 3) === 0 ? 0.1 : 0.9)));
    expect(sum.catchTrials).toBeGreaterThan(0);
    expect(sum.falseResponses).toBeGreaterThan(cfg.protocol.maxFalseResponses);
    expect(interpret(sum, cfg.protocol)).toMatchObject({ outcome: 'unreliable', messages: ['unreliable', 'repeat'] });

    // A listener whose 1000 Hz answer moves by 30 dB between the first test and the retest.
    const cfg2 = config({ catchRate: 0 });
    const truth: Truth = { right: flat(15), left: flat(15) };
    const moody = (s: { ear: Ear; freq: AudioFrequency; level: number | null; catch: boolean; phase?: string }) =>
      s.level !== null && s.level >= (s.freq === 1000 && s.phase === 'retest' ? 45 : truth[s.ear][s.freq]);
    const trials: Trial[] = [];
    for (;;) {
      const s = nextStimulus(cfg2, trials);
      if (!s) break;
      trials.push({ ...s, heard: moody(s) });
    }
    const sum2 = summarize(cfg2, trials);
    expect(sum2.retest.right).toMatchObject({ first: 15, second: 45, diff: 30, ok: false });
    expect(sum2.points.right[1000]!.reliable).toBe(false);
    expect(interpret(sum2, cfg2.protocol).outcome).toBe('unreliable');
  });

  it('counts presses between tones as false responses', () => {
    const cfg = config({ catchRate: 0 });
    const trials = run(cfg, listener({ right: flat(10), left: flat(10) }));
    expect(summarize(cfg, trials, 1).reliable).toBe(true);
    expect(summarize(cfg, trials, 3).reliable).toBe(false);
  });

  it('runs the pass/refer screening method at one level', () => {
    const cfg = config({ method: 'screening', screeningLevel: 25 });
    const truth: Truth = { right: { 500: 20, 1000: 20, 2000: 35, 4000: 25 }, left: flat(10) };
    const trials = run(cfg, listener(truth));
    expect(new Set(trials.map((t) => t.level))).toEqual(new Set([25]));
    const sum = summarize(cfg, trials);
    expect(sum.points.right[2000]).toMatchObject({ status: 'refer', level: 25 });
    expect(sum.points.right[1000]).toMatchObject({ status: 'pass' });
    expect(interpret(sum, cfg.protocol)).toMatchObject({ outcome: 'refer', affected: [2000] });
  });

  it('marks a test stopped early as incomplete', () => {
    const cfg = config();
    const trials = run(cfg, listener({ right: flat(10), left: flat(10) })).slice(0, 12);
    const sum = summarize(cfg, trials);
    expect(sum.complete).toBe(false);
    expect(interpret(sum, cfg.protocol).outcome).toBe('incomplete');
  });
});

describe('AUDIOTEST safety and protocol checks', () => {
  it('keeps output under the digital ceilings, tighter without calibration', () => {
    const p = { ...DEFAULT_PROTOCOL, maxLevel: 90 };
    const unc = levelCeilings(p, null);
    for (const f of AUDIOTEST_FREQUENCIES) {
      expect(unc[f]).toBeLessThanOrEqual(70);
      expect(outputDbfs(unc[f], f, null)).toBeLessThanOrEqual(-20);
      expect(NOMINAL_REFERENCE_DBFS[f] + unc[f]).toBeLessThanOrEqual(-20);
    }
    const cal = levelCeilings(p, calibrated);
    expect(cal[1000]).toBe(90);
    expect(outputDbfs(200, 1000, calibrated)).toBe(-3);
  });

  it('rejects protocols outside the safe limits', () => {
    expect(protocolIssues(DEFAULT_PROTOCOL)).toEqual([]);
    expect(protocolIssues({ ...DEFAULT_PROTOCOL, maxLevel: 100 })).toContain('levels');
    expect(protocolIssues({ ...DEFAULT_PROTOCOL, frequencies: [1000, 1000] })).toContain('frequencies');
    expect(protocolIssues({ ...DEFAULT_PROTOCOL, startLevel: 85 })).toContain('startLevel');
    expect(protocolIssues({ ...DEFAULT_PROTOCOL, catchRate: 0.5 })).toContain('catchRate');
  });
});

describe('patient matching helpers', () => {
  it('matches phone numbers and names written differently', () => {
    expect(phoneDigits('+39 081 555 0142')).toBe('0815550142');
    expect(phoneDigits('0039 333 1234567')).toBe('3331234567');
    expect(phoneDigits('333-123 4567')).toBe('3331234567');
    expect(nameKey('  Nicolò  D’Amato ')).toBe(nameKey('nicolo d amato'));
  });
});
