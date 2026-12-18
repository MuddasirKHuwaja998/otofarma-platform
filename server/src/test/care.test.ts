import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nextStimulus, type AudioFrequency, type Ear, type ScreeningConfig, type Trial } from '@oto/shared';
import { login, type Client, type TestCtx, setup, patientBody } from './helpers.js';

/**
 * Phase 2, step 1: an affiliated facility registers a patient (with consent), runs AUDIOTEST,
 * and hands the result to the head-office teleaudiology desk. Each facility sees only its own
 * patients; head office's clinical staff see the whole network and set the protocol.
 */
describe('patients, AUDIOTEST and teleaudiology', () => {
  let t: TestCtx;
  let admin: Client;
  let anna: Client; // manager of the Napoli facility
  let bruno: Client; // staff of the Roma facility
  let valeria: Client; // head-office clinical lead
  let marco: Client; // deal manager: nothing to do with patients
  let shopA: string;
  let shopB: string;
  let patientId: string;
  let screeningId: string;
  let consultId: string;

  beforeAll(async () => {
    t = await setup({ DEMO_MODE: 'false' });
    admin = await login(t.app, 'admin');
    marco = await login(t.app, 'marco');
    shopA = (await admin.post('/api/locations', { name: 'Farmacia Toledo', town: 'Napoli', province: 'NA' })).body.id;
    shopB = (await admin.post('/api/locations', { name: 'Ottica Prati', town: 'Roma', province: 'RM' })).body.id;
    const mk = async (name: string, email: string, role: string, scopeKind: string, scopeId: string | null) => {
      const r = await admin.post('/api/admin/users', { name, email, password: 'Facility2027!x', assignment: { role, scopeKind, scopeId } });
      expect(r.status).toBe(200);
    };
    await mk('Anna Russo', 'anna.toledo@demo.otofarma.test', 'centre_manager', 'location', shopA);
    await mk('Bruno Gallo', 'bruno.prati@demo.otofarma.test', 'centre_staff', 'location', shopB);
    await mk('Dott.ssa Valeria Conte', 'valeria.clinica@demo.otofarma.test', 'hq_clinical', 'all', null);
    anna = await login(t.app, 'anna.toledo', 'Facility2027!x');
    bruno = await login(t.app, 'bruno.prati', 'Facility2027!x');
    valeria = await login(t.app, 'valeria.clinica', 'Facility2027!x');
  });
  afterAll(async () => t.close());

  /** Plays a whole test with a simulated listener and returns the answers. */
  function play(cfg: ScreeningConfig, truth: Record<Ear, Record<AudioFrequency, number>>): Trial[] {
    const trials: Trial[] = [];
    let i = 0;
    for (;;) {
      const s = nextStimulus(cfg, trials, () => ((i++ % 7) === 3 ? 0.01 : 0.99));
      if (!s) return trials;
      trials.push({ ...s, heard: !s.catch && s.level !== null && s.level >= truth[s.ear][s.freq] });
    }
  }
  const checks = { headphones: 'ok', noise: { status: 'quiet', levelDbfs: -62 }, quietConfirmed: true, volumeConfirmed: true };

  it('registers a patient only with consent, spots possible duplicates and keeps each facility apart', async () => {
    const base = patientBody('Mario', 'Rossi', '+39 333 123 4567', 71);
    const { consent: _consent, ...noConsent } = base;
    expect((await anna.post('/api/centre/patients', noConsent)).status).toBe(400); // no consent
    expect((await anna.post('/api/centre/patients', { ...base, consent: { privacy: true, health: false } })).status).toBe(400);
    const r = await anna.post('/api/centre/patients', base);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.patient).toMatchObject({ code: expect.stringMatching(/^PZ-\d{6}$/), firstName: 'Mario', age: 71, consent: { version: '2026-12' }, ready: true, missing: [], form: { method: 'screen' }, birthPlace: 'Napoli (NA)' });
    expect(r.body.patient.consent.healthAt).toBeTruthy();
    patientId = r.body.patient.id;

    // Same phone written differently: the operator is asked first.
    const check = await anna.post('/api/centre/patients/check', { firstName: 'Maria', lastName: 'Bianchi', phone: '3331234567' });
    expect(check.body.matches).toHaveLength(1);
    expect(check.body.matches[0]).toMatchObject({ id: patientId, samePhone: true });
    const dup = await anna.post('/api/centre/patients', { ...patientBody('mario', 'ROSSI', '081 000 000', 70) });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('duplicate');
    expect(dup.body.error.details.matches[0].id).toBe(patientId);
    const forced = await anna.post('/api/centre/patients', { ...patientBody('Mario', 'Rossi', '081 000 000', 40), confirmNew: true });
    expect(forced.status).toBe(201);

    expect((await anna.get('/api/centre/patients?q=rossi mario')).body.items).toHaveLength(2);
    expect((await anna.get('/api/centre/patients?q=4567')).body.items.map((p: { id: string }) => p.id)).toEqual([patientId]);

    // Another facility and head-office deal staff see nothing of it.
    expect((await bruno.get('/api/centre/patients')).body.items).toHaveLength(0);
    expect((await bruno.get(`/api/centre/patients/${patientId}`)).status).toBe(404);
    expect((await marco.get('/api/centre/patients')).status).toBe(403);

    // Registered and signed: version 2.
    const upd = await anna.patch(`/api/centre/patients/${patientId}`, { lockVersion: 2, taxCode: 'rssmra55a01f839x', email: 'mario@example.test' });
    expect(upd.status).toBe(400); // invalid tax code
    const ok = await anna.patch(`/api/centre/patients/${patientId}`, { lockVersion: 2, email: 'mario@example.test', town: 'Napoli', province: 'na' });
    expect(ok.status).toBe(200);
    expect(ok.body.patient).toMatchObject({ email: 'mario@example.test', province: 'NA', lockVersion: 3, ready: true });
    expect((await anna.patch(`/api/centre/patients/${patientId}`, { lockVersion: 1, notes: 'x' })).status).toBe(409);
  });

  it('runs AUDIOTEST in marked trial mode until the protocol is approved, and recomputes the result', async () => {
    const setupRes = await anna.get('/api/centre/audiotest/setup');
    expect(setupRes.body.protocol).toMatchObject({ version: 1, approved: false });
    expect(setupRes.body.calibrations).toEqual([]);

    const start = await anna.post('/api/centre/screenings', { patientId, calibrationId: null });
    expect(start.status).toBe(201);
    const s = start.body.screening;
    expect(s).toMatchObject({ status: 'in_progress', mode: 'uncalibrated', trial: true, number: expect.stringMatching(/^AT-\d{4}-\d{5}$/) });
    const cfg = s.config as ScreeningConfig;
    for (const f of [500, 1000, 2000, 4000] as const) expect(cfg.ceilings[f]).toBeLessThanOrEqual(70);
    screeningId = s.id;

    const truth = { right: { 500: 15, 1000: 20, 2000: 45, 4000: 55 }, left: { 500: 15, 1000: 15, 2000: 20, 4000: 25 } } as Record<Ear, Record<AudioFrequency, number>>;
    const trials = play(cfg, truth);

    // Answers that do not follow the protocol are refused.
    const tampered = trials.map((x, i) => (i === 3 && !x.catch ? { ...x, level: (x.level ?? 0) + 5 } : x));
    expect((await anna.post(`/api/centre/screenings/${screeningId}/complete`, { trials: tampered, checks })).status).toBe(400);
    // Another facility cannot touch it.
    expect((await bruno.post(`/api/centre/screenings/${screeningId}/complete`, { trials, checks })).status).toBe(404);

    const done = await anna.post(`/api/centre/screenings/${screeningId}/complete`, { trials, checks });
    expect(done.status).toBe(200);
    const sc = done.body.screening;
    expect(sc).toMatchObject({ status: 'completed', outcome: 'refer', patient: { id: patientId }, location: { name: 'Farmacia Toledo' } });
    expect(sc.summary.points.right['4000']).toMatchObject({ status: 'threshold', level: 55 });
    expect(sc.interpretation).toMatchObject({ affected: [2000, 4000], ears: { right: { pattern: 'high' } } });
    expect((await anna.post(`/api/centre/screenings/${screeningId}/complete`, { trials, checks })).status).toBe(422);

    // A test stopped half way is kept apart from the results.
    const second = (await anna.post('/api/centre/screenings', { patientId, calibrationId: null, repeatOf: screeningId })).body.screening;
    expect((await anna.post(`/api/centre/screenings/${second.id}/abandon`)).status).toBe(200);
    const list = (await anna.get('/api/centre/screenings')).body.items;
    expect(list.map((x: { id: string }) => x.id)).toEqual([screeningId]);

    const dash = (await anna.get('/api/centre/dashboard')).body;
    expect(dash).toMatchObject({ can: { patients: true, audiotest: true, tele: true }, protocol: { approved: false }, stats: { screenings: 1, screeningsMonth: 1, patients: 2, reservations: 0, sold: 0, commissionsAccrued: 0, commissionsExpected: 0 } });
    expect(dash.recentScreenings[0].id).toBe(screeningId);
  });

  it('sends the patient to teleaudiology and lets the head-office desk schedule, run and report it', async () => {
    expect((await anna.post('/api/centre/tele', { patientId, screeningId, kind: 'appointment', consent: true })).status).toBe(400); // no slot
    expect((await anna.post('/api/centre/tele', { patientId, screeningId, kind: 'immediate' })).status).toBe(400); // no consent
    const r = await anna.post('/api/centre/tele', { patientId, screeningId, kind: 'immediate', consent: true, notes: 'Paziente presente in negozio' });
    expect(r.status).toBe(201);
    expect(r.body.consult).toMatchObject({ status: 'requested', kind: 'immediate', number: expect.stringMatching(/^TA-\d{4}-\d{5}$/), screening: { id: screeningId }, report: null });
    expect(r.body.consult.patient.teleConsentAt).toBeTruthy();
    consultId = r.body.consult.id;
    const again = await anna.post('/api/centre/tele', { patientId, kind: 'immediate', consent: true });
    expect(again.status).toBe(422);
    expect(again.body.error.details[0].code).toBe('tele_open');

    // The desk is told, sees the request first and the screening that came with it.
    const notes = (await valeria.get('/api/notifications')).body;
    const list = Array.isArray(notes) ? notes : notes.items;
    expect(list.some((n: { kind: string }) => n.kind === 'tele_requested_now')).toBe(true);
    const desk = (await valeria.get(`/api/hq/tele?locationId=${shopA}`)).body;
    expect(desk.counts).toMatchObject({ requested: 1, open: 1 });
    expect(desk.items[0]).toMatchObject({ id: consultId, location: { name: 'Farmacia Toledo' }, hasScreening: true });
    expect((await anna.get('/api/hq/tele')).status).toBe(403);
    expect((await valeria.get(`/api/hq/tele/${consultId}`)).body.consult.screening.outcome).toBe('refer');

    let lock = r.body.consult.lockVersion;
    const when = new Date(Date.now() + 3600_000).toISOString();
    expect((await valeria.post(`/api/hq/tele/${consultId}/update`, { lockVersion: lock, action: 'schedule', scheduledAt: when, joinUrl: 'http://meet.example.test/x' })).status).toBe(400);
    let u = await valeria.post(`/api/hq/tele/${consultId}/update`, { lockVersion: lock, action: 'schedule', scheduledAt: when, specialistName: 'Dott.ssa Valeria Conte', joinUrl: 'https://meet.example.test/ta-1' });
    expect(u.status).toBe(200);
    lock = u.body.consult.lockVersion;
    const annaNotes = (await anna.get('/api/notifications')).body;
    expect((Array.isArray(annaNotes) ? annaNotes : annaNotes.items).some((n: { kind: string }) => n.kind === 'tele_scheduled')).toBe(true);
    const seen = (await anna.get(`/api/centre/tele/${consultId}`)).body.consult;
    expect(seen).toMatchObject({ status: 'scheduled', joinUrl: 'https://meet.example.test/ta-1', specialistName: 'Dott.ssa Valeria Conte' });

    expect((await valeria.post(`/api/hq/tele/${consultId}/update`, { lockVersion: lock, action: 'complete' })).status).toBe(400); // no report
    u = await valeria.post(`/api/hq/tele/${consultId}/update`, { lockVersion: lock, action: 'start' });
    lock = u.body.consult.lockVersion;
    u = await valeria.post(`/api/hq/tele/${consultId}/update`, { lockVersion: lock, action: 'complete', report: 'Ipoacusia neurosensoriale sulle frequenze acute a destra. Si consiglia valutazione protesica.' });
    expect(u.body.consult.status).toBe('completed');
    const after = (await anna.get(`/api/centre/tele/${consultId}`)).body.consult;
    expect(after.report).toContain('Ipoacusia');
    expect((await anna.post(`/api/centre/tele/${consultId}/cancel`, { reason: 'Non serve più' })).status).toBe(422);
    expect((await anna.get('/api/centre/tele?view=done')).body.items).toHaveLength(1);
    expect((await anna.get('/api/centre/dashboard')).body.stats).toMatchObject({ teleCompleted: 1, teleOpen: 0 });
  });

  it('lets head office monitor screenings network-wide, with every access recorded', async () => {
    const hq = (await valeria.get(`/api/hq/screenings?locationId=${shopA}`)).body;
    expect(hq.totals).toMatchObject({ total: 1, refer: 1, trial: 1 });
    expect(hq.byLocation[0]).toMatchObject({ name: 'Farmacia Toledo', n: 1, refer: 1 });
    expect((await anna.get('/api/hq/screenings')).status).toBe(403);
    expect((await valeria.get(`/api/hq/screenings/${screeningId}`)).status).toBe(200);
    const audit = (await admin.get('/api/admin/audit?limit=200')).body;
    const events = (Array.isArray(audit) ? audit : audit.items).map((e: { action: string }) => e.action);
    for (const a of ['patient.created', 'screening.completed', 'tele.requested', 'tele.complete', 'patient.record_viewed']) expect(events).toContain(a);
  });

  it('lets the clinical lead approve the protocol and add a validated headphone profile', async () => {
    expect((await anna.get('/api/hq/clinical')).status).toBe(403);
    expect((await admin.get('/api/hq/clinical')).status).toBe(403);
    const before = (await valeria.get('/api/hq/clinical')).body;
    expect(before.protocols).toHaveLength(1);
    expect(before.protocols[0]).toMatchObject({ version: 1, active: true, approvedAt: null });
    expect(before.protocols[0].screenings).toBeGreaterThanOrEqual(2);

    const bad = await valeria.post('/api/hq/clinical/protocols', { config: { ...before.defaults, maxLevel: 100 } });
    expect(bad.status).toBe(400);
    const v2 = await valeria.post('/api/hq/clinical/protocols', { config: { ...before.defaults, passLimit: 20, catchRate: 0.05 }, notes: 'Limite 20 dB su indicazione del team' });
    expect(v2.status).toBe(201);
    expect(v2.body.version).toBe(2);
    expect((await valeria.post(`/api/hq/clinical/protocols/${v2.body.id}/activate`)).status).toBe(200);
    expect((await anna.get('/api/centre/audiotest/setup')).body.protocol).toMatchObject({ version: 2, approved: false });
    expect((await valeria.post(`/api/hq/clinical/protocols/${v2.body.id}/approve`, { approvedByName: 'Dott.ssa Valeria Conte, audiologa' })).status).toBe(400); // no confirm
    expect((await valeria.post(`/api/hq/clinical/protocols/${v2.body.id}/approve`, { approvedByName: 'Dott.ssa Valeria Conte, audiologa', confirm: true })).status).toBe(200);
    expect((await valeria.post(`/api/hq/clinical/protocols/${v2.body.id}/approve`, { approvedByName: 'Altro', confirm: true })).status).toBe(422);

    const ref = { '500': -100, '1000': -106, '2000': -104, '4000': -101 };
    const cal = await valeria.post('/api/hq/clinical/calibrations', { name: 'Cuffia studio 1', headphoneModel: 'Sennheiser HDA 300', referenceDbfs: ref, maxLevel: 80, validatedByName: 'Tecnico audiometrista', validatedOn: '2026-12-01', validUntil: '2099-12-01', volumeInstruction: 'Volume del tablet al 100%' });
    expect(cal.status).toBe(201);
    const expired = await valeria.post('/api/hq/clinical/calibrations', { name: 'Vecchia cuffia', headphoneModel: 'X', referenceDbfs: ref, maxLevel: 80, validUntil: '2020-01-01' });
    const setupNow = (await anna.get('/api/centre/audiotest/setup')).body;
    expect(setupNow.protocol).toMatchObject({ version: 2, approved: true });
    expect(setupNow.calibrations.map((c: { id: string }) => c.id)).toEqual([cal.body.id]);
    expect((await anna.post('/api/centre/screenings', { patientId, calibrationId: expired.body.id })).status).toBe(400);
    const s = (await anna.post('/api/centre/screenings', { patientId, calibrationId: cal.body.id })).body.screening;
    expect(s).toMatchObject({ mode: 'calibrated', trial: false, calibration: { headphoneModel: 'Sennheiser HDA 300' } });
    expect(s.config.protocol.passLimit).toBe(20);
    expect(s.config.ceilings['1000']).toBe(80);
  });

  it('gives the clinical role to people with full access', async () => {
    const r = await admin.post('/api/admin/users', { name: 'Direzione', email: 'direzione@demo.otofarma.test', password: 'Direzione2027!x', preset: 'full' });
    expect(r.status).toBe(200);
    const boss = await login(t.app, 'direzione', 'Direzione2027!x');
    const session = (await boss.get('/api/auth/session')).body;
    expect(session.permissions).toEqual(expect.arrayContaining(['clinical.view', 'clinical.manage', 'tele.manage', 'deal.close']));
  });
});
