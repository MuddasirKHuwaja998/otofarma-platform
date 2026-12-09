import { eq, sql } from 'drizzle-orm';
import {
  availableLevels,
  COLOR_STEPS,
  colorSeries,
  contrastSeries,
  etdrsFirstStart,
  etdrsSecondStart,
  etdrsSeries,
  LOGMAR_LEVELS,
  NEAR_DISTANCE,
  OPTO_DIRS,
  outcomeOf,
  scoreAcuity,
  scoreAmsler,
  scoreAstig,
  scoreColor,
  scoreContrast,
  visionFindings,
  worstLevel,
  type ColorTrial,
  type LetterTrial,
  type VisionResults,
} from '@oto/shared';
import type { Tx } from './client.js';
import { patients, visionScreenings } from './schema.js';

/** A small deterministic random source, so the demo is the same on every reset. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}

function letters(available: number, start: number, trueLm: number, rand: () => number, step = etdrsSeries): LetterTrial[] {
  const t: LetterTrial[] = [];
  for (let g = 0; g < 300; g++) {
    const s = step(available, start, t);
    if (s.state !== 'next') return t;
    const dir = OPTO_DIRS[Math.floor(rand() * 4)]!;
    const sees = LOGMAR_LEVELS[s.level]! >= trueLm - 1e-9 || rand() < 0.08;
    t.push({ level: s.level, dir, answer: sees ? dir : OPTO_DIRS[(OPTO_DIRS.indexOf(dir) + 1) % 4]! });
  }
  throw new Error('demo series did not end');
}

function acuity(available: number, distanceM: number, trueLm: number, rand: () => number) {
  const a = letters(available, etdrsFirstStart(available), trueLm, rand);
  const first = etdrsSeries(available, etdrsFirstStart(available), a);
  const b = letters(available, etdrsSecondStart(available, first.state === 'done' ? first.result.lm : 0.5), trueLm, rand);
  return { trials: [a, b] as [LetterTrial[], LetterTrial[]], result: scoreAcuity(available, distanceM, [a, b])! };
}

function contrast(lastSeen: number, rand: () => number) {
  const run = () => {
    const t: LetterTrial[] = [];
    for (;;) {
      const s = contrastSeries(t);
      if (s.state !== 'next') return t;
      const dir = OPTO_DIRS[Math.floor(rand() * 4)]!;
      t.push({ level: s.level, dir, answer: s.level <= lastSeen ? dir : OPTO_DIRS[(OPTO_DIRS.indexOf(dir) + 2) % 4]! });
    }
  };
  const series: [LetterTrial[], LetterTrial[]] = [run(), run()];
  return { trials: series, result: scoreContrast(series)! };
}

function color(rg: number, by: number) {
  const run = () => {
    const t: ColorTrial[] = [];
    for (;;) {
      const s = colorSeries(t);
      if (s.state !== 'next') return t;
      t.push({ axis: s.axis, level: s.level, correct: COLOR_STEPS[s.level]! >= (s.axis === 'rg' ? rg : by) });
    }
  };
  const series: [ColorTrial[], ColorTrial[]] = [run(), run()];
  return { trials: series, result: scoreColor(series)! };
}

const SETUP = { pxPerMm: 6.2, calibrated: true, distanceM: 2, correction: 'glasses', checks: { brightness: true, light: true, nightMode: true, measured: true }, screen: { w: 1280, h: 800, dpr: 2 } };

/** Demo VISTATEST screenings at Farmacia San Gennaro: one normal, one to look into (Amsler), one in progress. */
export async function seedVisionDemo(tx: Tx, c: { shopId: string; anna: string; year: string; at: (n: number, hour?: number) => Date }) {
  const avail = availableLevels(SETUP.pxPerMm, SETUP.distanceM, SETUP.screen.dpr);
  const availNear = availableLevels(SETUP.pxPerMm, NEAR_DISTANCE, SETUP.screen.dpr);
  const seq = async () => Number(((await tx.execute(sql`select nextval('vision_number_seq') as n`)).rows[0] as { n: string }).n);
  const find = async (first: string) => (await tx.select().from(patients).where(eq(patients.firstName, first)))[0]!;

  const make = async (first: string, daysAgo: number, plan: { R: number; L: number; near: number; contrast: number; color: [number, number]; astig: string; amslerL: boolean }, complete: boolean) => {
    const p = await find(first);
    const rand = rng(first.length * 97 + daysAgo);
    const aR = acuity(avail, 2, plan.R, rand);
    const aL = acuity(avail, 2, plan.L, rand);
    const near = acuity(availNear, NEAR_DISTANCE, plan.near, rand);
    const ct = contrast(plan.contrast, rand);
    const co = color(plan.color[0], plan.color[1]);
    const results: VisionResults = {
      acuity: { R: aR.result, L: aL.result },
      near: near.result,
      astig: { R: scoreAstig(plan.astig as never, plan.astig as never), L: scoreAstig('', '') },
      duo: { R: { corrected: 'equal', uncorrected: null }, L: { corrected: 'equal', uncorrected: null } },
      amsler: { R: scoreAmsler([true, true, true], []), L: plan.amslerL ? scoreAmsler([false, true, false], ['c']) : scoreAmsler([true, true, true], []) },
      contrast: ct.result,
      color: co.result,
    };
    if (!complete) {
      delete results.near;
      delete results.astig;
      delete results.duo;
      delete results.amsler;
      delete results.contrast;
      delete results.color;
    }
    const trials = { acuity: { R: aR.trials, L: aL.trials }, ...(complete ? { near: near.trials, contrast: ct.trials, color: co.trials } : {}) };
    const findings = visionFindings(results, p.age);
    await tx.insert(visionScreenings).values({
      number: `VS-${c.year}-${String(await seq()).padStart(5, '0')}`,
      patientId: p.id,
      locationId: c.shopId,
      operatorId: c.anna,
      trial: true,
      status: complete ? 'completed' : 'in_progress',
      setup: SETUP,
      trials,
      results: results as Record<string, unknown>,
      findings: complete ? findings : null,
      outcome: complete ? outcomeOf(worstLevel(findings)) : null,
      startedAt: c.at(-daysAgo, 10),
      completedAt: complete ? c.at(-daysAgo, 10) : null,
      createdAt: c.at(-daysAgo, 10),
      updatedAt: c.at(-daysAgo, 10),
    });
  };

  await make('Antonio', 12, { R: 0.1, L: 0.1, near: 0.1, contrast: 6, color: [5, 3.5], astig: '', amslerL: false }, true);
  await make('Giuseppe', 9, { R: 0.3, L: 0.2, near: 0.5, contrast: 4, color: [7, 5], astig: '3-9', amslerL: true }, true);
  await make('Vincenzo', 0, { R: 0.1, L: 0.1, near: 0.2, contrast: 6, color: [5, 5], astig: '', amslerL: false }, false);
}
