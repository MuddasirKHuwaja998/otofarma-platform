import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { computeCodiceFiscale } from '@oto/shared';
import { login, patientBody, PDF, type Client, type TestCtx, setup } from './helpers.js';

/**
 * Miko, December 2026: the patient's details complete and right (codice fiscale worked out from them), the form
 * signed on the screen or on paper, and nothing goes further until both are done.
 */
describe('patient identity, codice fiscale and signed form', () => {
  let t: TestCtx;
  let anna: Client;
  beforeAll(async () => {
    t = await setup();
    anna = await login(t.app, 'anna');
  });
  afterAll(async () => t.close());

  it('finds places of birth, comuni and countries, as they were on the date of birth', async () => {
    const napoli = (await anna.get('/api/places/birth?q=napo&date=1950-05-01')).body.items;
    expect(napoli[0]).toMatchObject({ code: 'F839', name: 'Napoli', province: 'NA', label: 'Napoli (NA)' });
    const pk = (await anna.get('/api/places/birth?q=pakis')).body.items;
    expect(pk[0]).toMatchObject({ code: 'Z236', country: 'PK', province: null });
    expect((await anna.get('/api/places/birth?q=giugliano')).body.items[0].code).toBe('E054');
  });

  it('refuses a codice fiscale that does not match the details, and says what it should be', async () => {
    const body = patientBody('Giulia', 'Ferri', '+39 333 909 1001', 45);
    const wrong = await anna.post('/api/centre/patients', { ...body, taxCode: body.taxCode.slice(0, 15) + (body.taxCode[15] === 'A' ? 'B' : 'A') });
    expect(wrong.status).toBe(400);
    const other = await anna.post('/api/centre/patients', { ...body, taxCode: computeCodiceFiscale({ lastName: 'Ferri', firstName: 'Giulia', sex: 'F', birthDate: '1970-02-02', placeCode: 'F839' }) });
    expect(other.status).toBe(400);
    expect(other.body.error.code).toBe('tax_code_mismatch');
    expect(other.body.error.details.expected).toBe(body.taxCode);
    // A place that did not exist on the date of birth, a date in the future: refused.
    expect((await anna.post('/api/centre/patients', { ...body, birthPlaceCode: 'Q999' })).status).toBe(400);
    expect((await anna.post('/api/centre/patients', { ...body, birthDate: '2099-01-01' })).status).toBe(400);
    // A scribble that is not a signature: refused.
    expect((await anna.post('/api/centre/patients', { ...body, signature: { method: 'screen', strokes: { width: 600, height: 200, strokes: [[[10, 10], [12, 12]]] } } })).status).toBe(400);
    const ok = await anna.post('/api/centre/patients', body);
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    // The same codice fiscale twice in a shop is the same person, even with "register anyway".
    const again = await anna.post('/api/centre/patients', { ...body, firstName: 'Giulia', phone: '+39 333 000 0000', confirmNew: true });
    expect(again.status).toBe(409);
    expect(again.body.error.details.blocking).toBe(true);
  });

  it('signed on paper: no test until the scan is uploaded; the PDF has the box to sign', async () => {
    const body = patientBody('Pietro', 'Galli', '+39 333 909 2002', 68, { signature: 'paper' });
    const r = await anna.post('/api/centre/patients', body);
    expect(r.status).toBe(201);
    expect(r.body.patient).toMatchObject({ ready: false, missing: ['signature'] });
    const id = r.body.patient.id;
    const blocked = await anna.post('/api/centre/screenings', { patientId: id, calibrationId: null });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('patient_not_ready');
    expect((await anna.post('/api/centre/vision', { patientId: id })).status).toBe(409);
    expect((await anna.post('/api/centre/reservations', { patientId: id })).status).toBe(409);

    const pdf = await t.app.inject({ method: 'GET', url: `/api/centre/patients/${id}/form.pdf`, headers: { cookie: anna.cookie } });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');

    const up = await anna.upload(`/api/centre/patients/${id}/signed-form`, { name: 'scan.pdf', content: PDF });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect(up.body.patient).toMatchObject({ ready: true, form: { method: 'paper' } });
    const file = (await anna.get(`/api/centre/patients/${id}`)).body.patient;
    expect(file.formScan.url).toContain('/signed-form');
    expect((await anna.post('/api/centre/screenings', { patientId: id, calibrationId: null })).status).toBe(201);
  });

  it('a change to the identity needs a new signature, and the codice fiscale must follow', async () => {
    const r = await anna.post('/api/centre/patients', patientBody('Sofia', 'Marra', '+39 333 909 3003', 52));
    const p = r.body.patient;
    expect(p.ready).toBe(true);
    // Correct the date of birth without the codice fiscale: refused.
    expect((await anna.patch(`/api/centre/patients/${p.id}`, { lockVersion: p.lockVersion, birthDate: '1974-03-09' })).status).toBe(400);
    const cf = computeCodiceFiscale({ lastName: 'Marra', firstName: 'Sofia', sex: 'F', birthDate: '1974-03-09', placeCode: 'F839' })!;
    const fixed = await anna.patch(`/api/centre/patients/${p.id}`, { lockVersion: p.lockVersion, birthDate: '1974-03-09', taxCode: cf });
    expect(fixed.status, JSON.stringify(fixed.body)).toBe(200);
    expect(fixed.body.signAgain).toBe(true);
    expect(fixed.body.patient.missing).toEqual(['signature']);
    // Other details (phone, address) do not need a new signature.
    const phone = await anna.patch(`/api/centre/patients/${p.id}`, { lockVersion: fixed.body.patient.lockVersion, phone: '+39 333 909 3004' });
    expect(phone.body.signAgain).toBe(false);
    const signed = await anna.post(`/api/centre/patients/${p.id}/signature`, { strokes: patientBody('a', 'b', '1', 1).signature.strokes });
    expect(signed.status, JSON.stringify(signed.body)).toBe(200);
    expect(signed.body.patient.ready).toBe(true);
    const pdf = await t.app.inject({ method: 'GET', url: `/api/centre/patients/${p.id}/form.pdf`, headers: { cookie: anna.cookie } });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-disposition']).toContain('firmata');
  });

  it('a signature that slid past the edge of the pad is kept on the edge, not refused, and the PDF is made', async () => {
    // A finger that leaves the box keeps drawing (pointer capture): points below zero and past the width arrive.
    const wild = { width: 600, height: 200, strokes: [Array.from({ length: 50 }, (_, i) => [-40 + i * 15, 100 + Math.round(Math.sin(i / 3) * 160)] as [number, number])] };
    const body = { ...patientBody('Rita', 'Pagano', '+39 333 909 4004', 61), signature: { method: 'screen', strokes: wild } };
    const r = await anna.post('/api/centre/patients', body);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.patient.ready).toBe(true);
    const pdf = await t.app.inject({ method: 'GET', url: `/api/centre/patients/${r.body.patient.id}/form.pdf`, headers: { cookie: anna.cookie } });
    expect(pdf.statusCode).toBe(200);
    // A scribble that is not a signature is still refused, with the field named.
    const dot = { width: 600, height: 200, strokes: [[[10, 10], [11, 11]] as [number, number][]] };
    const bad = await anna.post('/api/centre/patients', { ...patientBody('Rita', 'Paganello', '+39 333 909 4005', 61), signature: { method: 'screen', strokes: dot } });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fields ?? {}).some((k) => k.startsWith('signature'))).toBe(true);
  });
});
