import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, patientBody, PDF, SIGNATURE, type Client, type TestCtx, setup } from './helpers.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

/**
 * The ODIENS contract (Miko, December 2026): the form's offer (€1,500 per hearing aid, VAT 4% included), its boxes
 * (prescription, insurance), the patient's signature on every line on the screen, the PDF, and a new signature after
 * any change.
 */
describe('ODIENS contract', () => {
  let t: TestCtx;
  let anna: Client;
  let federica: Client;
  let catalogue: { id: string; code: string; salePriceCents: number; vatIncluded: boolean; vatRate: number }[];
  beforeAll(async () => {
    t = await setup();
    anna = await login(t.app, 'anna');
    federica = await login(t.app, 'federica');
    catalogue = (await anna.get('/api/centre/catalogue?kind=product')).body.items;
  });
  afterAll(async () => t.close());

  const draft = async (first: string, last: string) => {
    const p = (await anna.post('/api/centre/patients', patientBody(first, last, `+39 333 ${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`, 72))).body.patient;
    await anna.patch(`/api/centre/patients/${p.id}`, { lockVersion: p.lockVersion, addressLine: 'Via Duomo', streetNumber: '4', town: 'Napoli', province: 'NA', postcode: '80138' });
    return (await anna.post('/api/centre/reservations', { patientId: p.id })).body.reservation;
  };

  it('offers the form’s hearing aids at the form’s price', () => {
    const endo = catalogue.find((i) => i.code === 'ODIENS-ENDO');
    const retro = catalogue.find((i) => i.code === 'ODIENS-RETRO');
    expect(endo).toMatchObject({ salePriceCents: 150000, vatIncluded: true, vatRate: 4 });
    expect(retro).toMatchObject({ salePriceCents: 150000, vatIncluded: true, vatRate: 4 });
  });

  it('is signed on every line on the screen, then needs no paper contract; a change needs a new signature', async () => {
    let r = await draft('Rosa', 'Iovine');
    const retro = catalogue.find((i) => i.code === 'ODIENS-RETRO')!;
    r = (await anna.patch(`/api/centre/reservations/${r.id}`, { lockVersion: r.lockVersion, lines: [{ itemId: retro.id, kind: 'hearing_aid', side: 'right', quantity: 1 }, { itemId: retro.id, kind: 'hearing_aid', side: 'left', quantity: 1 }], payment: { method: 'pagodil' } })).body.reservation;
    expect(r.totalCents).toBe(300000); // N. 02 Apparecchi acustici: € 3.000
    const codes = r.checks.map((c: { code: string; field?: string }) => `${c.code}:${c.field ?? ''}`);
    expect(codes).toEqual(expect.arrayContaining(['contract:prescription', 'contract:insurance', 'contract:signature']));
    expect(codes).not.toContain('doc:contract');
    expect(r.contract.requiredSignatures).toEqual(['clause7', 'conditions', 'clauses7and10', 'privacy', 'financing']);

    // Not before the form is complete.
    const all = Object.fromEntries(r.contract.requiredSignatures.map((k: string) => [k, SIGNATURE]));
    const early = await anna.post(`/api/centre/reservations/${r.id}/contract-signatures`, { lockVersion: r.lockVersion, signatures: all });
    expect(early.status).toBe(422);
    r = (await anna.patch(`/api/centre/reservations/${r.id}`, { lockVersion: r.lockVersion, contract: { prescriptionSource: 'televisita', insurance: true, asl: 'ASL Napoli 1 Centro', audioprosthetist: 'Dott. Romano' } })).body.reservation;
    expect(r.contract).toMatchObject({ prescriptionSource: 'televisita', insurance: true, asl: 'ASL Napoli 1 Centro', signedAt: null });

    // Every line must be signed.
    const { financing: _f, ...four } = all;
    expect((await anna.post(`/api/centre/reservations/${r.id}/contract-signatures`, { lockVersion: r.lockVersion, signatures: four })).status).toBe(400);
    const signed = await anna.post(`/api/centre/reservations/${r.id}/contract-signatures`, { lockVersion: r.lockVersion, signatures: all });
    expect(signed.status, JSON.stringify(signed.body)).toBe(200);
    r = signed.body.reservation;
    expect(r.number).toMatch(/^CT-\d{4}-\d{5}$/); // the signed contract carries its number
    expect(r.contract).toMatchObject({ signMethod: 'screen', signedAt: expect.any(String) });
    const after = r.checks.map((c: { code: string; field?: string }) => `${c.code}:${c.field ?? ''}`);
    expect(after).not.toContain('contract:signature');
    expect(after).not.toContain('doc:contract');
    expect(after).not.toContain('doc:consent');

    // The PDF: one page (Miko), for the shop, the patient and head office alike; old "?copy=" links still work.
    const pdf = await t.app.inject({ method: 'GET', url: `/api/centre/reservations/${r.id}/contract.pdf`, headers: { cookie: anna.cookie } });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-disposition']).toContain('-firmata.pdf');
    expect(pdf.rawPayload.toString('latin1')).toMatch(/\/Count 1\b/);
    const old = await t.app.inject({ method: 'GET', url: `/api/centre/reservations/${r.id}/contract.pdf?copy=patient`, headers: { cookie: anna.cookie } });
    expect(old.statusCode).toBe(200);
    expect(old.rawPayload.toString('latin1')).toMatch(/\/Count 1\b/);
    expect((await t.app.inject({ method: 'GET', url: `/api/hq/reservations/${r.id}/contract.pdf`, headers: { cookie: federica.cookie } })).statusCode).toBe(200);

    // The ID documents, then it can be sent without any paper contract.
    const path = `/api/centre/reservations/${r.id}/documents`;
    for (const kind of ['id_front', 'id_back', 'tax_front', 'tax_back']) await anna.upload(path, { name: `${kind}.png`, content: PNG }, { kind });
    r = (await anna.get(`/api/centre/reservations/${r.id}`)).body.reservation;
    expect(r.checks).toEqual([]);

    // A change (paying cash instead) clears the signatures: the customer signs again.
    const ch = await anna.patch(`/api/centre/reservations/${r.id}`, { lockVersion: r.lockVersion, payment: { method: 'cash' } });
    expect(ch.status, JSON.stringify(ch.body)).toBe(200);
    const changed = ch.body.reservation;
    expect(changed.contract.signedAt).toBeNull();
    expect(changed.contract.requiredSignatures).toEqual(['clause7', 'conditions', 'clauses7and10', 'privacy']);
    expect(changed.checks.map((c: { code: string; field?: string }) => `${c.code}:${c.field}`)).toContain('contract:signature');
    const { financing: _x, ...again } = all;
    const re = await anna.post(`/api/centre/reservations/${r.id}/contract-signatures`, { lockVersion: changed.lockVersion, signatures: again });
    expect(re.status, JSON.stringify(re.body)).toBe(200);
    expect(re.body.reservation.number).toBe(r.number);
    const sent = await anna.post(`/api/centre/reservations/${r.id}/submit`, { lockVersion: re.body.reservation.lockVersion });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
  });

  it('can still be signed on paper and uploaded instead', async () => {
    let r = await draft('Ciro', 'Langella');
    const endo = catalogue.find((i) => i.code === 'ODIENS-ENDO')!;
    r = (await anna.patch(`/api/centre/reservations/${r.id}`, { lockVersion: r.lockVersion, lines: [{ itemId: endo.id, kind: 'hearing_aid', side: 'left', quantity: 1 }], payment: { method: 'cash' }, contract: { prescriptionSource: 'cliente', insurance: false } })).body.reservation;
    expect(r.totalCents).toBe(150000); // N. 01 Apparecchio acustico: € 1.500
    const blank = await t.app.inject({ method: 'GET', url: `/api/centre/reservations/${r.id}/contract.pdf`, headers: { cookie: anna.cookie } });
    expect(blank.statusCode).toBe(200);
    expect(blank.headers['content-disposition']).not.toContain('firmata');
    const path = `/api/centre/reservations/${r.id}/documents`;
    await anna.upload(path, { name: 'commissione.pdf', content: PDF }, { kind: 'contract' });
    r = (await anna.get(`/api/centre/reservations/${r.id}`)).body.reservation;
    const codes = r.checks.map((c: { code: string; field?: string }) => `${c.code}:${c.field}`);
    expect(codes).not.toContain('contract:signature');
    expect(codes).toContain('doc:consent'); // on paper, the consent form is still uploaded separately
  });
});
