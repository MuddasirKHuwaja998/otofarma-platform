import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkStep, exampleValues, formSteps, personValues, screenPerson, type ScreenValues } from '@oto/shared/screening';
import { eq } from 'drizzle-orm';
import { appointments, checkups } from '../db/schema.js';
import { login, type Client, type TestCtx, setup, patientBody } from './helpers.js';

/** Miko's example answers for a form, after the same checks the shop's screens make. */
function answers(id: string, birthDate: string, sex: 'M' | 'F'): ScreenValues {
  const p = screenPerson(birthDate, sex, new Date().toISOString().slice(0, 10))!;
  let v: ScreenValues = { ...exampleValues(id)!, ...personValues(id, p) };
  formSteps(id)!.forEach((_, i) => (v = checkStep(id, i, v).values));
  return v;
}

/**
 * Screening 112: a shop runs Miko's check-up by areas for one of its patients. The server keeps the patient's age and
 * sex of the day, offers only the tests that suit the patient, works every result out again from the answers, charges
 * €20 per area with a test done, and head office's clinical team sees the completed check-ups and their report.
 */
describe('Screening 112', () => {
  let t: TestCtx;
  let admin: Client;
  let anna: Client;
  let bruno: Client;
  let valeria: Client;
  let patientId: string;
  let birthDate: string;
  let id: string;
  let lorenzo: Client;
  /** Screening 112 areas already in head office's totals (the demo has a few). */
  let areasBefore: number;

  beforeAll(async () => {
    t = await setup({ DEMO_MODE: 'false' });
    admin = await login(t.app, 'admin');
    const shopA = (await admin.post('/api/locations', { name: 'Farmacia Vomero', town: 'Napoli', province: 'NA' })).body.id;
    const shopB = (await admin.post('/api/locations', { name: 'Farmacia Prati', town: 'Roma', province: 'RM' })).body.id;
    const mk = async (name: string, email: string, role: string, scopeKind: string, scopeId: string | null) => {
      expect((await admin.post('/api/admin/users', { name, email, password: 'Facility2027!x', assignment: { role, scopeKind, scopeId } })).status).toBe(200);
    };
    await mk('Anna Vomero', 'anna.vomero@demo.otofarma.test', 'centre_staff', 'location', shopA);
    await mk('Bruno Prati', 'bruno.prati.c@demo.otofarma.test', 'centre_staff', 'location', shopB);
    await mk('Valeria Clinica', 'valeria.c@demo.otofarma.test', 'hq_clinical', 'all', null);
    await mk('Lorenzo Conti', 'lorenzo.c@demo.otofarma.test', 'hq_finance', 'all', null);
    anna = await login(t.app, 'anna.vomero', 'Facility2027!x');
    bruno = await login(t.app, 'bruno.prati.c', 'Facility2027!x');
    valeria = await login(t.app, 'valeria.c', 'Facility2027!x');
    lorenzo = await login(t.app, 'lorenzo.c', 'Facility2027!x');
    areasBefore = (await lorenzo.get('/api/hq/telemed/summary')).body.totals.areas;
    const body = patientBody('Mario', 'Rossi', '+39 333 111 2222', 67);
    birthDate = body.birthDate;
    patientId = (await anna.post('/api/centre/patients', body)).body.patient.id;
  });
  afterAll(async () => t.close());

  it('starts a check-up in trial mode with the patient’s age and sex of the day', async () => {
    const r = await anna.post('/api/centre/checkups', { patientId });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.checkup).toMatchObject({ status: 'open', trial: true, engine: 'Rev.05', number: expect.stringMatching(/^SC-\d{4}-\d{5}$/), person: { sex: 'M' }, tests: [] });
    expect(r.body.checkup.person.age).toBeGreaterThanOrEqual(66);
    id = r.body.checkup.id;
    // Starting again picks up the open one; another shop cannot see it.
    expect((await anna.post('/api/centre/checkups', { patientId })).body.checkup.id).toBe(id);
    expect((await bruno.post('/api/centre/checkups', { patientId })).status).toBe(404);
    expect((await bruno.get(`/api/centre/checkups/${id}`)).status).toBe(404);
  });

  it('offers only tests that suit the patient and keeps them in Miko’s order', async () => {
    expect((await anna.put(`/api/centre/checkups/${id}/tests`, { tests: ['O08'] })).status).toBe(422); // women only
    expect((await anna.put(`/api/centre/checkups/${id}/tests`, { tests: ['U08'] })).status).toBe(422); // newborns
    expect((await anna.put(`/api/centre/checkups/${id}/tests`, { tests: ['ZZZ'] })).status).toBe(422);
    const r = await anna.put(`/api/centre/checkups/${id}/tests`, { tests: ['C03', 'U01', 'C02', 'V01', 'U02', 'M01'] });
    expect(r.status).toBe(200);
    expect(r.body.checkup.tests).toEqual(['U01', 'U02', 'V01', 'M01', 'C02', 'C03']);
    expect(r.body.checkup.pending).toHaveLength(6);
  });

  it('works every result out again from the answers', async () => {
    // A form: the screen's age and sex are ignored, the result is Miko's.
    let r = await anna.post(`/api/centre/checkups/${id}/results/C03`, { kind: 'form', values: { tc: '202', hdl: '51,0' } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.checkup.results.C03.result).toMatchObject({ value: '151,0', unit: 'mg/dL' });
    // Wrong or missing answers, and Miko's exclusions, are refused with the field.
    r = await anna.post(`/api/centre/checkups/${id}/results/C02`, { kind: 'form', values: { pulse: '500', rhythm: 0, palp: 0 } });
    expect(r.status).toBe(400);
    expect(r.body.error.fields.pulse).toMatch(/tra 1 e 300/);
    expect((await anna.post(`/api/centre/checkups/${id}/results/C03`, { kind: 'form', values: { tc: '40', hdl: '51' } })).status).toBe(400);
    // A test not chosen, or answered the wrong way, is refused.
    expect((await anna.post(`/api/centre/checkups/${id}/results/M03`, { kind: 'form', values: {} })).status).toBe(422);
    expect((await anna.post(`/api/centre/checkups/${id}/results/U01`, { kind: 'form', values: {} })).status).toBe(422);

    const m01 = answers('M01', birthDate, 'M');
    r = await anna.post(`/api/centre/checkups/${id}/results/M01`, { kind: 'form', values: { ...m01, age: 20, sex: 'F' } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.checkup.results.M01.result.values).toMatchObject({ sex: 'M' });
    expect(r.body.checkup.results.M01.result.values.age).toBeGreaterThanOrEqual(66);

    // The questionnaire, the listening test and the symbol test.
    r = await anna.post(`/api/centre/checkups/${id}/results/U01`, { kind: 'quiz', answers: [0, 2, 4, 0, 2, 4, 0, 2, 4, 0] });
    expect(r.body.checkup.results.U01.result).toMatchObject({ value: '18', unit: '/ 40' });
    const log = ['123', '456', '789', '012', '345', '678'].map((target, i) => ({ target, input: i === 2 ? '–' : target, repeats: 0 }));
    expect((await anna.post(`/api/centre/checkups/${id}/results/U02`, { kind: 'digits', length: 6, log: log.slice(0, 4) })).status).toBe(400);
    r = await anna.post(`/api/centre/checkups/${id}/results/U02`, { kind: 'digits', length: 6, log });
    expect(r.body.checkup.results.U02.result).toMatchObject({ value: '5', unit: '/ 6' });
    const run = { dist: 200, px: 189, calibrated: true, signature: '1280_2_100_landscape', log: [0, 1, 2, 3, 0, 1].map((target) => ({ target, v: target })) };
    r = await anna.post(`/api/centre/checkups/${id}/results/V01`, { kind: 'eye', run: { ...run, eye: 'Destro' } });
    expect(r.body.checkup.results.V01.result).toMatchObject({ value: '6', eye: 'Destro' });
    r = await anna.post(`/api/centre/checkups/${id}/results/V01`, { kind: 'eye', run: { ...run, eye: 'Sinistro' } });
    expect(r.body.checkup.results.V01.result.eyes).toMatchObject({ Destro: { score: '6' }, Sinistro: { score: '6' } });
    expect(r.body.checkup.pending).toEqual(['C02']);
  });

  it('charges €20 for each area with a test done, once', async () => {
    const r = await anna.get(`/api/centre/checkups/${id}`);
    const areas = r.body.checkup.charges.areas;
    expect(areas.map((c: { area: string }) => c.area)).toEqual(['ear', 'eye', 'met', 'heart']);
    expect(areas.every((c: { amountCents: number; service: string; status: string }) => c.amountCents === 2000 && c.service === 'checkup_area' && c.status === 'due')).toBe(true);
    const list = await anna.get('/api/centre/telemed/charges?view=due');
    expect(list.body.items.filter((c: { checkupId: string }) => c.checkupId === id)).toHaveLength(4);
    // A doctor's consultation can be added to the check-up (+€29), once.
    const consult = await anna.post(`/api/centre/telemed/charges/${areas[0].id}/consult`, {});
    expect(consult.status).toBe(200);
    expect((await anna.get(`/api/centre/checkups/${id}`)).body.checkup.charges.consult).toMatchObject({ amountCents: 2900 });
  });

  it('removes an area’s charge when its only test is redone before it is paid', async () => {
    let r = await anna.put(`/api/centre/checkups/${id}/tests`, { tests: ['U01', 'U02', 'V01', 'M01', 'C02', 'C03', 'M07'] });
    expect(r.body.checkup.tests).toContain('M07');
    // Tests already done cannot be dropped from the check-up.
    r = await anna.put(`/api/centre/checkups/${id}/tests`, { tests: ['M07', 'C02'] });
    expect(r.body.checkup.tests).toEqual(['U01', 'U02', 'V01', 'M01', 'C02', 'C03', 'M07']);
    r = await anna.post(`/api/centre/checkups/${id}/results/M07`, { kind: 'form', values: answers('M07', birthDate, 'M') });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.checkup.charges.areas.map((c: { area: string }) => c.area)).toContain('kidney');
    r = await anna.del(`/api/centre/checkups/${id}/results/M07`);
    expect(r.body.checkup.results.M07).toBeUndefined();
    expect(r.body.checkup.charges.areas.map((c: { area: string }) => c.area)).not.toContain('kidney');
  });

  it('keeps exams and documents attached to the check-up, within Miko’s limits (5 files, 20 pages)', async () => {
    const pdf = (n: number) => ({ name: `referto-${n}.pdf`, content: Buffer.from(`%PDF-1.4\n% documento ${n}\n%%EOF\n`) });
    const png = { name: 'foto.png', content: Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG\r\n\x1a\n'), Buffer.alloc(64, 1)]) };
    const test = (await anna.get(`/api/centre/checkups/${id}`)).body.checkup.tests[0] as string;
    let r = await anna.upload(`/api/centre/checkups/${id}/files`, pdf(1), { scope: '', pages: '3', name: 'Esami del sangue.pdf' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.checkup.files).toEqual([expect.objectContaining({ scope: null, name: 'Esami del sangue.pdf', mime: 'application/pdf', pages: 3, addedByName: 'Anna Vomero' })]);
    r = await anna.upload(`/api/centre/checkups/${id}/files`, png, { scope: test, pages: '1', name: 'foto.png' });
    expect(r.status).toBe(200);
    expect(r.body.checkup.files[1]).toMatchObject({ scope: test, mime: 'image/png', pages: 1 });
    // The same document twice, a test not in the check-up, a file that is not PDF / JPG / PNG, too many pages.
    expect((await anna.upload(`/api/centre/checkups/${id}/files`, pdf(1), { scope: '', pages: '3' })).body.error.details[0].code).toBe('file_duplicate');
    expect((await anna.upload(`/api/centre/checkups/${id}/files`, pdf(2), { scope: 'Z99', pages: '1' })).status).toBe(400);
    expect((await anna.upload(`/api/centre/checkups/${id}/files`, { name: 'x.txt', content: Buffer.from('hello') }, { scope: '', pages: '1' })).status).toBe(400);
    expect((await anna.upload(`/api/centre/checkups/${id}/files`, pdf(3), { scope: '', pages: '17' })).body.error.details[0].code).toBe('pages_max');
    for (const n of [4, 5, 6]) expect((await anna.upload(`/api/centre/checkups/${id}/files`, pdf(n), { scope: '', pages: '1' })).status).toBe(200);
    expect((await anna.upload(`/api/centre/checkups/${id}/files`, pdf(7), { scope: '', pages: '1' })).body.error.details[0].code).toBe('files_max');
    const files = (await anna.get(`/api/centre/checkups/${id}`)).body.checkup.files as { id: string; name: string }[];
    expect(files).toHaveLength(5);
    // The original comes back as it was; another shop cannot see it.
    const got = await anna.get(`/api/centre/checkups/${id}/files/${files[0]!.id}`);
    expect(got.status).toBe(200);
    expect(String(got.headers['content-type'])).toMatch(/application\/pdf/);
    expect(got.raw.equals(pdf(1).content)).toBe(true);
    expect((await bruno.get(`/api/centre/checkups/${id}/files/${files[0]!.id}`)).status).toBe(404);
    // Removing frees the place.
    for (const f of files.slice(2)) expect((await anna.del(`/api/centre/checkups/${id}/files/${f.id}`)).status).toBe(200);
    expect((await anna.get(`/api/centre/checkups/${id}`)).body.checkup.files).toHaveLength(2);
  });

  it('cannot be cancelled once tests are done; closing it leaves the rest out and closes today’s appointment', async () => {
    // The patient had booked Screening 112 in the Agenda for today (written straight in, whatever the shop's hours now).
    const startsAt = new Date(Date.now() + 5 * 60_000);
    const [{ locationId }] = (await t.handle.db.select({ locationId: checkups.locationId }).from(checkups).where(eq(checkups.id, id))) as [{ locationId: string }];
    const [appt] = await t.handle.db
      .insert(appointments)
      .values({ locationId, service: 'checkup', startsAt, endsAt: new Date(startsAt.getTime() + 3600_000), patientId, firstName: 'Mario', lastName: 'Rossi', phone: '+39 333 111 2222', source: 'staff' })
      .returning();
    expect((await anna.post(`/api/centre/checkups/${id}/cancel`, {})).status).toBe(422);
    let r = await anna.post(`/api/centre/checkups/${id}/skip`, { testId: 'C02', skipped: true });
    expect(r.status).toBe(200);
    expect(r.body.checkup.skipped).toEqual(['C02']);
    r = await anna.post(`/api/centre/checkups/${id}/complete`, {});
    expect(r.status).toBe(200);
    expect(r.body.checkup).toMatchObject({ status: 'completed', can: { edit: false } });
    expect(r.body.checkup.skipped).toEqual(expect.arrayContaining(['C02', 'M07']));
    const [after] = await t.handle.db.select({ status: appointments.status }).from(appointments).where(eq(appointments.id, appt!.id));
    expect(after?.status).toBe('done');
    expect((await anna.post(`/api/centre/checkups/${id}/results/C02`, { kind: 'form', values: { pulse: '72', rhythm: 0, palp: 0 } })).status).toBe(422);
  });

  it('prints the report for the doctor', async () => {
    const r = await anna.get(`/api/centre/checkups/${id}/report.pdf`);
    expect(r.status).toBe(200);
    expect(String(r.headers['content-type'])).toMatch(/pdf/);
    expect(r.raw.subarray(0, 4).toString()).toBe('%PDF');
    expect(r.raw.length).toBeGreaterThan(5000);
  });

  it('keeps the documents once the check-up is closed, and shows them to head office', async () => {
    const files = (await anna.get(`/api/centre/checkups/${id}`)).body.checkup.files as { id: string }[];
    expect(files).toHaveLength(2);
    const more = { name: 'tardi.pdf', content: Buffer.from('%PDF-1.4\n% tardi\n%%EOF\n') };
    expect((await anna.upload(`/api/centre/checkups/${id}/files`, more, { scope: '', pages: '1' })).status).toBe(422);
    expect((await anna.del(`/api/centre/checkups/${id}/files/${files[0]!.id}`)).status).toBe(422);
    const hq = await valeria.get(`/api/hq/checkups/${id}/files/${files[0]!.id}`);
    expect(hq.status).toBe(200);
    expect(hq.raw.subarray(0, 4).toString()).toBe('%PDF');
    expect((await valeria.get(`/api/hq/checkups/${id}`)).body.checkup.files).toHaveLength(2);
    expect((await lorenzo.get(`/api/hq/checkups/${id}/files/${files[0]!.id}`)).status).toBe(403);
  });

  it('lets head office’s clinical team see completed check-ups, and approve Screening 112', async () => {
    let r = await valeria.get('/api/hq/checkups');
    expect(r.status).toBe(200);
    expect(r.body.items.map((x: { id: string }) => x.id)).toContain(id);
    expect(r.body.approval.approved).toBe(false);
    r = await valeria.get(`/api/hq/checkups/${id}`);
    expect(r.body.checkup).toMatchObject({ number: expect.any(String), charges: null, can: { edit: false } });
    expect((await valeria.get(`/api/hq/checkups/${id}/report.pdf`)).status).toBe(200);
    expect((await anna.get('/api/hq/checkups')).status).toBe(403);
    // The clinical team approves Screening 112 for patients; a shop cannot.
    expect((await anna.put('/api/hq/checkups/approval', { approved: true })).status).toBe(403);
    expect((await valeria.put('/api/hq/checkups/approval', { approved: true })).status).toBe(200);
    const next = await anna.post('/api/centre/checkups', { patientId });
    expect(next.body.checkup).toMatchObject({ trial: false, status: 'open' });
    // A check-up opened by mistake can be cancelled.
    expect((await anna.post(`/api/centre/checkups/${next.body.checkup.id}/cancel`, { reason: 'Aperto per errore' })).body.checkup.status).toBe('cancelled');
  });

  it('tells the clinical team when a check-up closes with a red warning', async () => {
    const c = (await anna.post('/api/centre/checkups', { patientId })).body.checkup;
    await anna.put(`/api/centre/checkups/${c.id}/tests`, { tests: ['C01'] });
    const r = await anna.post(`/api/centre/checkups/${c.id}/results/C01`, { kind: 'form', values: { sys1: '186', dia1: '96', sys2: '182', dia2: '94' } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.checkup.results.C01.alert).toBe(true);
    expect((await anna.post(`/api/centre/checkups/${c.id}/complete`, {})).status).toBe(200);
    const items = (await valeria.get('/api/notifications')).body.items as { kind: string; link: string; params: { count: number } }[];
    const n = items.find((x) => x.kind === 'checkup_alert' && x.link === `/hq/screening112/${c.id}`);
    expect(n?.params.count).toBe(1);
    // The shop that closed it is not notified of its own check-up.
    expect(((await anna.get('/api/notifications')).body.items as { kind: string }[]).some((x) => x.kind === 'checkup_alert')).toBe(false);
  });

  it('shows the check-ups in the patient’s file and the area charges in head office’s totals', async () => {
    const p = await anna.get(`/api/centre/patients/${patientId}`);
    expect(p.body.checkups.map((c: { id: string }) => c.id)).toContain(id);
    const s = await lorenzo.get('/api/hq/telemed/summary');
    expect(s.status).toBe(200);
    // Four areas in the first check-up, one (heart) in the one with the warning.
    expect(s.body.totals.areas).toBe(areasBefore + 5);
  });
});
