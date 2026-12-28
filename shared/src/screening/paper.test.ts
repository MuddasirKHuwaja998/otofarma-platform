import { describe, expect, it } from 'vitest';
import { paperDay, paperFileName, paperPayload, paperSerial, paperTime } from './paper.js';

const base = {
  number: 'SC-2026-00012',
  completed: true,
  tests: ['U01', 'C01', 'C02'],
  results: {
    U01: { result: { value: '14', label: 'Punti' }, doneAt: '2026-12-28T10:06:00.000Z' },
    C01: { result: { value: '183,5 / 95,0' }, doneAt: '2026-07-01T22:30:00.000Z' },
  },
  person: { age: 65, sex: 'F', daysOld: 23_800, monthsOld: 789 },
  patient: { firstName: 'Carmela', lastName: "De Luca-D'Amico", birthDate: '1961-03-15', sex: 'F', code: 'PZ-000002', birthPlace: 'Torre del Greco (NA)' },
};

describe('Screening 112 report (Miko’s makePaper)', () => {
  it('turns the check-up number into the digits of his barcode', () => {
    expect(paperSerial('SC-2026-00012')).toBe('26000012');
    expect(paperSerial('SC-2027-1234567')).toBe('271234567');
    expect(paperSerial('X')).toBe('00000000');
  });

  it('gives days and times as in Italy (summer and winter time, past midnight)', () => {
    expect(paperTime('2026-12-28T10:06:00.000Z')).toBe('11:06');
    expect(paperTime('2026-07-01T22:30:00.000Z')).toBe('00:30');
    expect(paperDay('2026-07-01T22:30:00.000Z')).toBe('02/07/2026');
  });

  it('a finished check-up: his final report, with the tests not done and the patient', () => {
    const p = paperPayload(base, new Date('2026-12-28T15:05:00.000Z'));
    expect(p.ids).toEqual(['U01', 'C01']);
    expect(p.results.U01).toEqual({ value: '14', label: 'Punti', at: '11:06', date: '28/12/2026', example: false });
    expect(p.created).toBe('28/12/2026 · 16:05');
    expect(p.context).toMatchObject({ final: true, ids: ['U01', 'C01'], skipped: ['C02'], files: [], session: '26000012' });
    expect(p.context.person).toMatchObject({ name: 'Carmela', surname: "De Luca-D'Amico", fullName: "Carmela De Luca-D'Amico", birth: '15/03/1961', sex: 'F', city: 'Torre del Greco (NA)', code: 'PZ-000002', age: 65, monthsOld: 789 });
  });

  it('an open check-up: his summary of the tests done, none listed as not done', () => {
    const p = paperPayload({ ...base, completed: false });
    expect(p.context.final).toBe(false);
    expect(p.context.skipped).toEqual([]);
  });

  it('copes with a patient without birth date or sex', () => {
    const p = paperPayload({ ...base, person: null, patient: { ...base.patient, birthDate: null, sex: null, birthPlace: null } });
    expect(p.context.person).toMatchObject({ birth: '', sex: '', city: '' });
  });

  it('names the file like his app, with the patient', () => {
    const now = new Date('2026-12-28T15:05:00.000Z');
    expect(paperFileName(base, now)).toBe('Otofarma_Percorso_De_Luca_D_Amico_Carmela_28-12-2026.pdf');
    expect(paperFileName({ ...base, completed: false, patient: { ...base.patient, firstName: '', lastName: '' } }, now)).toBe('Otofarma_Cumulativo_26000012_28-12-2026.pdf');
  });
});
