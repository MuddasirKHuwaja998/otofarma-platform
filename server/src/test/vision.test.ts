import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
  type ColorTrial,
  type LetterTrial,
} from '@oto/shared';
import { login, type Client, type TestCtx, setup } from './helpers.js';

const SETUP = { pxPerMm: 6, calibrated: true, distanceM: 2, correction: 'glasses', checks: { brightness: true, light: true, nightMode: false, measured: true }, screen: { w: 1280, h: 800, dpr: 2 } };

function read(available: number, start: number, trueLm: number): LetterTrial[] {
  const t: LetterTrial[] = [];
  for (;;) {
    const s = etdrsSeries(available, start, t);
    if (s.state !== 'next') return t;
    t.push({ level: s.level, dir: 'up', answer: LOGMAR_LEVELS[s.level]! >= trueLm - 1e-9 ? 'up' : 'left' });
  }
}
function acuity(available: number, trueLm: number): [LetterTrial[], LetterTrial[]] {
  const a = read(available, etdrsFirstStart(available), trueLm);
  const f = etdrsSeries(available, etdrsFirstStart(available), a);
  return [a, read(available, etdrsSecondStart(available, f.state === 'done' ? f.result.lm : 0.5), trueLm)];
}

/**
 * VISTATEST: a facility runs the vision screening for one of its patients; the server recomputes every score from
 * the answers, refuses answers that break the protocol, and head office's clinical team sees the completed ones.
 */
describe('VISTATEST vision screening', () => {
  let t: TestCtx;
  let admin: Client;
  let anna: Client;
  let bruno: Client;
  let valeria: Client;
  let patientId: string;
  let id: string;

  beforeAll(async () => {
    t = await setup({ DEMO_MODE: 'false' });
    admin = await login(t.app, 'admin');
    const shopA = (await admin.post('/api/locations', { name: 'Farmacia Vomero', town: 'Napoli', province: 'NA' })).body.id;
    const shopB = (await admin.post('/api/locations', { name: 'Farmacia Prati', town: 'Roma', province: 'RM' })).body.id;
    const mk = async (name: string, email: string, role: string, scopeKind: string, scopeId: string | null) => {
      expect((await admin.post('/api/admin/users', { name, email, password: 'Facility2027!x', assignment: { role, scopeKind, scopeId } })).status).toBe(200);
    };
    await mk('Anna Vomero', 'anna.vomero@demo.otofarma.test', 'centre_staff', 'location', shopA);
    await mk('Bruno Prati', 'bruno.prati.v@demo.otofarma.test', 'centre_staff', 'location', shopB);
    await mk('Valeria Clinica', 'valeria.v@demo.otofarma.test', 'hq_clinical', 'all', null);
    anna = await login(t.app, 'anna.vomero', 'Facility2027!x');
    bruno = await login(t.app, 'bruno.prati.v', 'Facility2027!x');
    valeria = await login(t.app, 'valeria.v', 'Facility2027!x');
    patientId = (await anna.post('/api/centre/patients', { firstName: 'Maria', lastName: 'Verdi', phone: '+39 333 765 4321', age: 66, consent: { privacy: true, health: true } })).body.patient.id;
  });
  afterAll(async () => t.close());

  it('starts a screening in trial mode and needs the screen set up before a test', async () => {
    const r = await anna.post('/api/centre/vision', { patientId });
    expect(r.status).toBe(201);
    expect(r.body.screening).toMatchObject({ status: 'in_progress', trial: true, number: expect.stringMatching(/^VS-\d{4}-\d{5}$/), can: { edit: true, complete: false } });
    id = r.body.screening.id;
    // Starting again picks up the open one.
    expect((await anna.post('/api/centre/vision', { patientId })).body.screening.id).toBe(id);
    // Another facility cannot see the patient or the screening.
    expect((await bruno.post('/api/centre/vision', { patientId })).status).toBe(404);
    expect((await bruno.get(`/api/centre/vision/${id}`)).status).toBe(404);

    const avail = availableLevels(SETUP.pxPerMm, 2, 2);
    expect((await anna.post(`/api/centre/vision/${id}/tests`, { test: 'acuity', eye: 'R', distanceM: 2, available: avail, series: acuity(avail, 0) })).status).toBe(422);
    expect((await anna.put(`/api/centre/vision/${id}/setup`, { ...SETUP, distanceM: 5 })).status).toBe(400);
    expect((await anna.put(`/api/centre/vision/${id}/setup`, SETUP)).status).toBe(200);
  });

  it('recomputes every score from the answers and refuses tampered ones', async () => {
    const avail = availableLevels(SETUP.pxPerMm, 2, 2);
    const right = acuity(avail, 0.1);
    let r = await anna.post(`/api/centre/vision/${id}/tests`, { test: 'acuity', eye: 'R', distanceM: 2, available: avail, series: right });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.screening.results.acuity.R).toMatchObject({ lm: 0.1, rel: 'high', distanceM: 2 });

    // A changed answer level, a wrong count of drawable levels or another distance are refused.
    const bad = right.map((s) => s.map((x, i) => (i === 2 ? { ...x, level: 11 } : x))) as [LetterTrial[], LetterTrial[]];
    expect((await anna.post(`/api/centre/vision/${id}/tests`, { test: 'acuity', eye: 'L', distanceM: 2, available: avail, series: bad })).status).toBe(400);
    expect((await anna.post(`/api/centre/vision/${id}/tests`, { test: 'acuity', eye: 'L', distanceM: 2, available: avail - 1, series: acuity(avail - 1, 0.1) })).status).toBe(400);
    expect((await anna.post(`/api/centre/vision/${id}/tests`, { test: 'acuity', eye: 'L', distanceM: 3, available: avail, series: acuity(avail, 0.1) })).status).toBe(400);

    r = await anna.post(`/api/centre/vision/${id}/tests`, { test: 'acuity', eye: 'L', distanceM: 2, available: avail, series: acuity(avail, 0.4) });
    expect(r.body.screening.done.acuity).toBe('done');
    const nearAvail = availableLevels(SETUP.pxPerMm, NEAR_DISTANCE, 2);
    expect((await anna.post(`/api/centre/vision/${id}/tests`, { test: 'near', available: nearAvail, series: acuity(nearAvail, 0.2) })).status).toBe(200);
    expect((await anna.post(`/api/centre/vision/${id}/tests`, { test: 'astig', eye: 'R', answers: ['3-9', '3-9'] })).status).toBe(200);
    expect((await anna.post(`/api/centre/vision/${id}/tests`, { test: 'duo', eye: 'R', corrected: 'red', uncorrected: null })).status).toBe(200);
    expect((await anna.post(`/api/centre/vision/${id}/tests`, { test: 'amsler', eye: 'L', answers: [true, false, true], zones: ['ul'] })).status).toBe(200);

    const run = (last: number) => {
      const out: LetterTrial[] = [];
      for (;;) {
        const s = contrastSeries(out);
        if (s.state !== 'next') return out;
        out.push({ level: s.level, dir: 'down', answer: s.level <= last ? 'down' : 'up' });
      }
    };
    expect((await anna.post(`/api/centre/vision/${id}/tests`, { test: 'contrast', series: [run(5), run(5)] })).status).toBe(200);
    const col = () => {
      const out: ColorTrial[] = [];
      for (;;) {
        const s = colorSeries(out);
        if (s.state !== 'next') return out;
        out.push({ axis: s.axis, level: s.level, correct: COLOR_STEPS[s.level]! >= 5 });
      }
    };
    r = await anna.post(`/api/centre/vision/${id}/tests`, { test: 'color', series: [col(), col()] });
    expect(r.body.screening.results.color).toMatchObject({ rg: 5, by: 5 });

    // 66 years old: the distance limit is 0,2 logMAR, so 0,1 is normal and 0,4 is to look into.
    const f = r.body.screening.findings as { kind: string; eye: string; level: string; advice: string }[];
    expect(f.find((x) => x.kind === 'acuity' && x.eye === 'R')!.level).toBe('g');
    expect(f.find((x) => x.kind === 'acuity' && x.eye === 'L')!.level).toBe('w');
    expect(f.find((x) => x.kind === 'amsler' && x.eye === 'L')!.advice).toBe('amsler');
    expect(r.body.screening.outcome).toBe('refer');
  });

  it('completes, locks, and shows the result to the clinical team only', async () => {
    const done = await anna.post(`/api/centre/vision/${id}/complete`, {});
    expect(done.body.screening).toMatchObject({ status: 'completed', outcome: 'refer', can: { edit: false } });
    expect((await anna.post(`/api/centre/vision/${id}/tests`, { test: 'duo', eye: 'L', corrected: 'equal', uncorrected: null })).status).toBe(422);
    expect((await anna.get(`/api/centre/patients/${patientId}`)).body.vision[0]).toMatchObject({ id, outcome: 'refer' });

    const list = await valeria.get('/api/hq/vision?outcome=refer');
    expect(list.body.items.map((x: { id: string }) => x.id)).toContain(id);
    expect(list.body.approval.approved).toBe(false);
    expect((await valeria.get(`/api/hq/vision/${id}`)).body.screening.can.edit).toBe(false);
    expect((await anna.get('/api/hq/vision')).status).toBe(403);

    // Approval for patient use: clinical team only; new screenings are then no longer trial.
    expect((await anna.put('/api/hq/vision/approval', { approved: true })).status).toBe(403);
    expect((await valeria.put('/api/hq/vision/approval', { approved: true })).status).toBe(200);
    const p2 = (await anna.post('/api/centre/patients', { firstName: 'Luigi', lastName: 'Bianchi', phone: '+39 333 765 0000', age: 50, consent: { privacy: true, health: true } })).body.patient.id;
    expect((await anna.post('/api/centre/vision', { patientId: p2 })).body.screening.trial).toBe(false);
    await valeria.put('/api/hq/vision/approval', { approved: false });
  });

  it('ships demo screenings for the demo facility', async () => {
    const demo = await login(t.app, 'anna');
    const items = (await demo.get('/api/centre/vision')).body.items as { status: string; outcome: string | null }[];
    expect(items.map((x) => x.status).sort()).toEqual(['completed', 'completed', 'in_progress']);
    expect(items.filter((x) => x.outcome).map((x) => x.outcome).sort()).toEqual(['normal', 'refer']);
  });
});
