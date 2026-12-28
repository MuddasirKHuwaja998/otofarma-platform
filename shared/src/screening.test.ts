import { describe, expect, it } from 'vitest';
import {
  areaSummary,
  arrangeTests,
  chartOf,
  checkStep,
  computeDigits,
  computeEye,
  computeForm,
  computeQuiz,
  digitsNext,
  exampleValues,
  formSteps,
  glyphPx,
  personValues,
  quizOf,
  readingOf,
  SCREEN_AREAS,
  SCREEN_TESTS,
  ScreenInputError,
  screenPerson,
  shownFields,
  startValues,
  suits,
  suitableTests,
  whyNot,
  type ScreenPerson,
  type ScreenResult,
  type ScreenValues,
} from './screening/index.js';

const today = '2026-12-22';
const man = screenPerson('1959-12-01', 'M', today)!;
const woman = screenPerson('1992-06-14', 'F', today)!;
const woman50 = screenPerson('1976-03-10', 'F', today)!;
const newborn = screenPerson('2026-12-20', 'M', today)!;
const baby = screenPerson('2025-02-16', 'F', today)!;
const school = screenPerson('2017-09-03', 'M', today)!;
const people: [string, ScreenPerson][] = [
  ['man', man],
  ['woman', woman],
  ['woman50', woman50],
  ['newborn', newborn],
  ['baby', baby],
  ['school', school],
];

/** Miko's example answers for a test, run through the same checks as the shop's screens. */
function exampleAnswers(id: string, p: ScreenPerson): ScreenValues {
  let v: ScreenValues = { ...exampleValues(id)!, ...personValues(id, p) };
  formSteps(id)!.forEach((_, i) => {
    v = checkStep(id, i, v).values;
  });
  return v;
}

describe('Screening 112 engine', () => {
  it('has Miko’s 112 tests in 16 areas', () => {
    expect(SCREEN_TESTS).toHaveLength(112);
    expect(SCREEN_AREAS).toHaveLength(16);
    expect(new Set(SCREEN_TESTS.map((t) => t.area)).size).toBe(16);
    expect(SCREEN_TESTS.filter((t) => t.runner === 'quiz').map((t) => t.id)).toEqual(['U01', 'U05', 'G04']);
    expect(SCREEN_TESTS.filter((t) => t.runner === 'digits').map((t) => t.id)).toEqual(['U02']);
    expect(SCREEN_TESTS.filter((t) => t.runner === 'eye').map((t) => t.id)).toEqual(['V01', 'V02']);
  });

  it('works out age, months and days of life like Miko’s patient card', () => {
    expect(man).toMatchObject({ age: 67, sex: 'M' });
    expect(newborn).toMatchObject({ age: 0, daysOld: 2, monthsOld: 0 });
    expect(baby).toMatchObject({ age: 1, monthsOld: 22 });
    expect(screenPerson('2026-02-31', 'F', today)).toBeNull();
  });

  it('computes every form test from its example answers, with a reading and a chart', () => {
    const forms = SCREEN_TESTS.filter((t) => t.runner === 'form');
    expect(forms).toHaveLength(106);
    for (const t of forms) {
      const hit = people.find(([, p]) => suits(t.id, p));
      expect(hit, t.id).toBeTruthy();
      const [, p] = hit!;
      const r = computeForm(t.id, exampleAnswers(t.id, p), p);
      expect(r.value, t.id).toBeDefined();
      expect(r.label, t.id).toBeTruthy();
      expect(readingOf(t.id, r)?.summary, t.id).toBeTruthy();
      expect(chartOf(t.id, r)?.rows.length, t.id).toBeGreaterThan(0);
    }
  });

  it('keeps the patient card’s age and sex whatever the screen sends', () => {
    const v = exampleAnswers('M01', man);
    const r = computeForm('M01', { ...v, age: 30, sex: 'F' }, man);
    expect(r.values?.age).toBe(67);
    expect(r.values?.sex).toBe('M');
  });

  it('refuses missing or out-of-range answers and Miko’s exclusions', () => {
    const v = exampleAnswers('C03', man);
    expect(() => computeForm('C03', { ...v, hdl: '' }, man)).toThrow(ScreenInputError);
    expect(() => computeForm('C03', { ...v, tc: 40, hdl: 51 }, man)).toThrow(/superiore all’HDL/);
    const step = checkStep('C03', 0, { tc: '202,5', hdl: 'abc' });
    expect(step.values.tc).toBe(202.5);
    expect(step.errors.hdl).toMatch(/Usa un numero tra 1 e 400 mg\/dL/);
  });

  it('refuses a test that does not suit the patient', () => {
    expect(whyNot('M04', school)).toBe('Percorso per adulti');
    expect(whyNot('O08', man)).toMatch(/femminile/);
    expect(() => computeForm('U08', {}, man)).toThrow(/pediatrico/);
    expect(suitableTests('eye', newborn).every((id) => SCREEN_TESTS.find((t) => t.id === id)!.child)).toBe(true);
  });

  it('reuses answers given in an earlier test of the same check-up', () => {
    const m03 = computeForm('M03', exampleAnswers('M03', man), man);
    const s = startValues('M01', man, { M03: m03 });
    expect(s.reusedFrom).toEqual(['M03']);
    expect(s.values.height).toBe(m03.values!.height);
  });

  it('hides fields that depend on other answers', () => {
    const steps = formSteps('UR2')!;
    expect(shownFields(steps[0]!.fields, { leak: 0 }).map((f) => f.key)).toEqual(['leak']);
    expect(shownFields(steps[0]!.fields, { leak: 1 }).length).toBe(5);
  });

  it('scores the questionnaires', () => {
    expect(quizOf('G04')!.options).toHaveLength(2);
    expect(computeQuiz('U01', [0, 2, 4, 0, 2, 4, 0, 2, 4, 0]).value).toBe('18');
    // U05 lists its attempts like Miko's app: "Questionario demo · Rev. 00", then "Prova n · time → score / 100".
    const n = quizOf('U05')!.questions.length;
    const first = computeQuiz('U05', Array(n).fill(2), null, '11:06');
    expect(first.rows.slice(-2)).toEqual([['Questionario demo', 'Rev. 00'], ['Prova 1 · 11:06', `${first.value} / 100`]]);
    const again = computeQuiz('U05', Array(n).fill(4), first, '11:20');
    expect(again.history).toEqual([['11:06', first.value], ['11:20', again.value]]);
    expect(again.rows.slice(-3)).toEqual([['Questionario demo', 'Rev. 00'], ['Prova 1 · 11:06', `${first.value} / 100`], ['Prova 2 · 11:20', `${again.value} / 100`]]);
    expect(computeQuiz('U01', Array(10).fill(0), null, '11:06').history).toBeUndefined();
    expect(() => computeQuiz('U01', [0, 2])).toThrow();
    expect(() => computeQuiz('U01', [0, 2, 4, 0, 2, 4, 0, 2, 4, 3])).toThrow();
  });

  it('scores digits in noise and works the levels out again from the answers', () => {
    const log = ['123', '456', '789', '012', '345', '678'].map((target, i) => ({ target, input: i === 2 ? '–' : i === 4 ? '999' : target, repeats: i === 0 ? 1 : 0 }));
    const r = computeDigits(log, 6);
    expect(r.value).toBe('4');
    expect(r.rows[1]).toEqual(['Terna 1 · 6 dB SNR', '123 / 123 ✓']);
    expect(r.rows[3]![0]).toBe('Terna 3 · 2 dB SNR');
    expect(r.rows[4]![0]).toBe('Terna 4 · 4 dB SNR');
    expect(digitsNext(-8, true)).toBe(-8);
    expect(() => computeDigits(log.slice(0, 5), 6)).toThrow();
    expect(readingOf('U02', r)?.summary).toMatch(/4 terne su 6/);
  });

  it('scores the symbol tests per eye and lists both eyes when tested alike', () => {
    const run = { dist: 200, px: 189, calibrated: true, signature: '390_3_100_portrait-primary', log: [0, 1, 2, 3, 0, 1].map((target, i) => ({ target, v: i === 5 ? 4 : target })) };
    const right = computeEye('V01', { ...run, eye: 'Destro' });
    expect(right.value).toBe('5');
    const both = computeEye('V01', { ...run, eye: 'Sinistro' }, right);
    expect(both.eyes?.Destro?.score).toBe('5');
    expect(both.rows.map((r) => r[0])).toContain('Destro · ultima prova');
    expect(() => computeEye('V02', { ...run, eye: 'Destro' })).toThrow();
    expect(glyphPx(189, 40, 1.4)).toBeCloseTo(55.25, 1);
  });

  it('sums up an area with two results or more', () => {
    const done: Record<string, ScreenResult> = {};
    for (const id of ['C02', 'C03']) done[id] = computeForm(id, exampleAnswers(id, man), man);
    const s = areaSummary('heart', done);
    expect(s?.facts).toMatch(/Polso/);
    expect(s?.question).toBeTruthy();
  });

  it('keeps tests in Miko’s order', () => {
    expect(arrangeTests(['C03', 'U01', 'C02'])).toEqual(['U01', 'C02', 'C03']);
  });
});
