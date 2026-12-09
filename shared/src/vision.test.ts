import { describe, expect, it } from 'vitest';
import {
  colorSeries,
  COLOR_STEPS,
  CONTRAST_LEVELS,
  contrastGrey,
  contrastSeries,
  etdrsFirstStart,
  etdrsSecondStart,
  etdrsSeries,
  LOGMAR_LEVELS,
  OPTO_DIRS,
  optotypeMm,
  outcomeOf,
  scoreAcuity,
  scoreAmsler,
  scoreAstig,
  scoreColor,
  scoreContrast,
  testsDone,
  visionFindings,
  worstLevel,
  type ColorTrial,
  type LetterTrial,
  type OptoDir,
} from './vision.js';

/** A patient who reads every letter down to `trueLm` and guesses wrong below it. */
function readSeries(available: number, start: number, trueLm: number): LetterTrial[] {
  const trials: LetterTrial[] = [];
  for (let guard = 0; guard < 200; guard++) {
    const step = etdrsSeries(available, start, trials);
    if (step.state !== 'next') return trials;
    const dir: OptoDir = OPTO_DIRS[trials.length % 4]!;
    const sees = LOGMAR_LEVELS[step.level]! >= trueLm - 1e-9;
    trials.push({ level: step.level, dir, answer: sees ? dir : OPTO_DIRS[(trials.length + 1) % 4]! });
  }
  throw new Error('series did not end');
}

describe('VISTATEST engine', () => {
  it('sizes the E at 5 minutes of arc for 10/10', () => {
    // At 2 m, 10/10 (logMAR 0) is about 2,91 mm; 1/10 is ten times larger.
    expect(optotypeMm(0, 2)).toBeCloseTo(2.909, 2);
    expect(optotypeMm(1, 2) / optotypeMm(0, 2)).toBeCloseTo(10, 6);
    expect(LOGMAR_LEVELS[0]).toBe(1);
    expect(LOGMAR_LEVELS[12]).toBe(-0.2);
  });

  it('scores acuity letter by letter and checks it with a second series', () => {
    for (const trueLm of [0.6, 0.3, 0.1, 0]) {
      const a = readSeries(13, etdrsFirstStart(13), trueLm);
      const first = etdrsSeries(13, etdrsFirstStart(13), a);
      expect(first.state).toBe('done');
      const lm1 = first.state === 'done' ? first.result.lm : NaN;
      const b = readSeries(13, etdrsSecondStart(13, lm1), trueLm);
      const res = scoreAcuity(13, 2, [a, b]);
      expect(res).not.toBeNull();
      expect(res!.lm).toBeCloseTo(trueLm, 2);
      expect(res!.rel).toBe('high');
      expect(res!.capped).toBe(false);
    }
  });

  it('restarts from the largest letters when the first level is missed', () => {
    // Starts at 0,5 logMAR; a patient at 0,8 fails it and the series goes back to 1,0.
    const t = readSeries(13, 5, 0.8);
    expect(t.slice(0, 5).every((x) => x.level === 5)).toBe(true);
    expect(t[5]!.level).toBe(0);
    const s = etdrsSeries(13, 5, t);
    expect(s.state === 'done' && s.result.lm).toBeCloseTo(0.8, 2);
  });

  it('marks the result as capped when the screen cannot draw smaller letters', () => {
    const avail = 8; // finest level the screen can draw: 0,3
    const a = readSeries(avail, etdrsFirstStart(avail), -0.1);
    const first = etdrsSeries(avail, etdrsFirstStart(avail), a);
    const b = readSeries(avail, etdrsSecondStart(avail, first.state === 'done' ? first.result.lm : 0), -0.1);
    const res = scoreAcuity(avail, 3, [a, b])!;
    expect(res.capped).toBe(true);
    expect(res.lm).toBeCloseTo(0.3, 2);
  });

  it('refuses answers that do not follow the protocol', () => {
    const a = readSeries(13, 5, 0.2);
    const tampered = a.map((x, i) => (i === 3 ? { ...x, level: 9 } : x));
    expect(etdrsSeries(13, 5, tampered).state).toBe('invalid');
    expect(etdrsSeries(13, 5, [...a, a[0]!]).state).toBe('invalid'); // extra answers after the end
    expect(scoreAcuity(13, 2, [tampered, a])).toBeNull();
  });

  it('runs the contrast staircase and converts to logCS', () => {
    const run = (lastSeen: number) => {
      const t: LetterTrial[] = [];
      for (;;) {
        const s = contrastSeries(t);
        if (s.state !== 'next') return t;
        const sees = s.level <= lastSeen;
        t.push({ level: s.level, dir: 'up', answer: sees ? 'up' : 'down' });
      }
    };
    const res = scoreContrast([run(5), run(5)])!; // last seen: 3,2 %
    expect(res.lcs).toBeCloseTo(Math.log10(100 / 3.2), 2);
    expect(res.rel).toBe('high');
    expect(scoreContrast([run(7), run(7)])!.lcs).toBeCloseTo(2.1, 2);
    expect(CONTRAST_LEVELS).toHaveLength(8);
    expect(contrastGrey(100)).toBe(0);
    expect(contrastGrey(0.8)).toBeGreaterThan(250);
  });

  it('alternates the colour groups and keeps the finest difference seen', () => {
    const run = (rg: number, by: number) => {
      const t: ColorTrial[] = [];
      for (;;) {
        const s = colorSeries(t);
        if (s.state !== 'next') return t;
        const limit = s.axis === 'rg' ? rg : by;
        t.push({ axis: s.axis, level: s.level, correct: COLOR_STEPS[s.level]! >= limit });
      }
    };
    const a = run(7, 3.5);
    expect(a[0]!.axis).toBe('rg');
    expect(a[1]!.axis).toBe('by');
    const res = scoreColor([a, run(7, 3.5)])!;
    expect(res).toMatchObject({ rg: 7, by: 3.5, rel: 'high' });
    expect(colorSeries([{ axis: 'by', level: 0, correct: true }]).state).toBe('invalid');
  });

  it('turns results into findings with age-adjusted references', () => {
    const acuity = (lm: number) => ({ lm, series: [lm, lm] as [number, number], rel: 'high' as const, capped: false, letters: 0, distanceM: 2, available: 13 });
    const f = visionFindings(
      {
        acuity: { R: acuity(0.2), L: acuity(0) },
        near: acuity(0.5),
        astig: { R: scoreAstig('3-9', '3-9'), L: scoreAstig('', '') },
        duo: { R: { corrected: 'equal', uncorrected: null }, L: { corrected: 'red', uncorrected: 'red' } },
        amsler: { R: scoreAmsler([true, true, true], []), L: scoreAmsler([false, true, true], ['c', 'c']) },
      },
      45,
    );
    const by = (kind: string, eye: string) => f.find((x) => x.kind === kind && x.eye === eye)!;
    expect(by('acuity', 'R')).toMatchObject({ level: 'b', advice: 'acuity_mild', limit: 0.1 });
    expect(by('acuity', 'L').level).toBe('g');
    expect(by('acuityDiff', 'B').level).toBe('w');
    expect(by('near', 'B')).toMatchObject({ level: 'w', advice: 'presbyopia' });
    expect(by('astig', 'R').level).toBe('w');
    expect(by('duo', 'L').advice).toBe('duo_red');
    expect(by('amsler', 'L')).toMatchObject({ level: 'w', who: 'amsler_urgent' });
    expect(scoreAmsler([false, true, true], ['c', 'c']).zones).toEqual(['c']);
    expect(outcomeOf(worstLevel(f))).toBe('refer');
    // Over 60 the distance limit is 0,2 logMAR.
    expect(visionFindings({ acuity: { R: acuity(0.2) } }, 70)[0]!.level).toBe('g');
    expect(testsDone({ acuity: { R: acuity(0) } })).toMatchObject({ acuity: 'partial', near: 'none' });
  });
});
