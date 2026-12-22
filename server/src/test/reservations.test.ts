import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, PDF, type Client, type TestCtx, setup, patientBody } from './helpers.js';

/** Smallest valid-looking PNG header followed by filler: enough for the type check. */
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);

/**
 * Phase 2, step 2: a facility reserves hearing aids at the official price, photographs the documents and sends
 * the contract; head office's contracts office checks it, asks for what is missing, approves it and follows the
 * order to delivery. Each facility sees only its own reservations.
 */
describe('hearing-aid reservations and the contracts office', () => {
  let t: TestCtx;
  let admin: Client;
  let anna: Client; // manager of Farmacia Toledo
  let piero: Client; // staff of Farmacia Toledo: no discounts
  let bruno: Client; // staff of another facility
  let federica: Client; // head-office contracts office
  let marco: Client; // deal manager: nothing to do with reservations
  const item: Record<string, string> = {};
  let patientId: string;
  let resId: string;
  let lock: number;
  let number: string;

  beforeAll(async () => {
    t = await setup({ DEMO_MODE: 'false' });
    admin = await login(t.app, 'admin');
    marco = await login(t.app, 'marco');
    const shopA = (await admin.post('/api/locations', { name: 'Farmacia Toledo', town: 'Napoli', province: 'NA' })).body.id;
    const shopB = (await admin.post('/api/locations', { name: 'Ottica Prati', town: 'Roma', province: 'RM' })).body.id;
    const mk = async (name: string, email: string, role: string, scopeKind: string, scopeId: string | null) => {
      const r = await admin.post('/api/admin/users', { name, email, password: 'Facility2027!x', assignment: { role, scopeKind, scopeId } });
      expect(r.status).toBe(200);
    };
    await mk('Anna Russo', 'anna.toledo@demo.otofarma.test', 'centre_manager', 'location', shopA);
    await mk('Piero Sale', 'piero.toledo@demo.otofarma.test', 'centre_staff', 'location', shopA);
    await mk('Bruno Gallo', 'bruno.prati@demo.otofarma.test', 'centre_staff', 'location', shopB);
    await mk('Federica Contratti', 'federica.ct@demo.otofarma.test', 'hq_contracts', 'all', null);
    anna = await login(t.app, 'anna.toledo', 'Facility2027!x');
    piero = await login(t.app, 'piero.toledo', 'Facility2027!x');
    bruno = await login(t.app, 'bruno.prati', 'Facility2027!x');
    federica = await login(t.app, 'federica.ct', 'Facility2027!x');

    const add = async (key: string, body: Record<string, unknown>) => {
      const r = await admin.post('/api/items', { kind: 'product', ...body });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      item[key] = r.body.id;
    };
    await add('diva', { name: 'Test DIVA RIC', category: 'hearing_aids', salePriceCents: 85000, vatIncluded: false, vatRate: 4, brand: 'Otofarma', model: 'DIVA RIC', technologyLevel: 'Essential' });
    await add('kit', { name: 'Test DIVA Kit', category: 'hearing_aids', unit: 'kit', salePriceCents: 350000, vatIncluded: false, vatRate: 4 });
    await add('dome', { name: 'Test Dome', category: 'hearing_accessories', salePriceCents: 300, vatIncluded: true });
    await add('gone', { name: 'Test Old Model', category: 'hearing_aids', salePriceCents: 50000, vatIncluded: true, availability: 'unavailable' });
    await add('noprice', { name: 'Test New Model', category: 'hearing_aids' });

    const p = await anna.post('/api/centre/patients', { ...patientBody('Mario', 'Rossi', '+39 333 123 4567', 71) });
    patientId = p.body.patient.id;
  });
  afterAll(async () => t.close());

  it('prices the hearing aids from the official list and keeps that price', async () => {
    const r = await anna.post('/api/centre/reservations', { patientId });
    expect(r.status).toBe(201);
    expect(r.body.reservation).toMatchObject({ status: 'draft', number: null, totalCents: 0, can: { edit: true, discount: true, submit: true, deleteDraft: true } });
    resId = r.body.reservation.id;
    lock = r.body.reservation.lockVersion;

    // Another facility, and head-office staff without the role, cannot reserve for this patient.
    expect((await bruno.post('/api/centre/reservations', { patientId })).status).toBe(404);
    expect((await marco.get('/api/centre/reservations')).status).toBe(403);

    const bad = async (lines: unknown[], code: string) => {
      const x = await anna.patch(`/api/centre/reservations/${resId}`, { lockVersion: lock, lines });
      expect(x.status).toBe(400);
      expect(x.body.error.fields.lines).toBe(code);
    };
    await bad([{ itemId: item.diva, kind: 'hearing_aid', side: 'right', quantity: 1 }, { itemId: item.diva, kind: 'hearing_aid', side: 'right', quantity: 1 }], 'side_twice');
    await bad([{ itemId: item.kit, kind: 'hearing_aid', side: 'both', quantity: 1 }, { itemId: item.diva, kind: 'hearing_aid', side: 'left', quantity: 1 }], 'side_twice');
    await bad([{ itemId: item.diva, kind: 'hearing_aid', quantity: 1 }], 'side');
    await bad([{ itemId: item.gone, kind: 'hearing_aid', side: 'right', quantity: 1 }], 'unavailable');
    await bad([{ itemId: item.noprice, kind: 'hearing_aid', side: 'right', quantity: 1 }], 'no_price');
    await bad([{ itemId: item.dome, kind: 'hearing_aid', side: 'right', quantity: 1 }], 'wrong_kind');

    const ok = await anna.patch(`/api/centre/reservations/${resId}`, {
      lockVersion: lock,
      lines: [
        { itemId: item.diva, kind: 'hearing_aid', side: 'right', quantity: 1 },
        { itemId: item.diva, kind: 'hearing_aid', side: 'left', quantity: 1 },
        { itemId: item.dome, kind: 'accessory', quantity: 4 },
      ],
    });
    expect(ok.status).toBe(200);
    // 850 € + 4% VAT each, plus 4 domes at 3 € with VAT included.
    expect(ok.body.reservation).toMatchObject({ subtotalCents: 88400 * 2 + 1200, totalCents: 178000 });
    expect(ok.body.reservation.lines[0]).toMatchObject({ side: 'right', brand: 'Otofarma', model: 'DIVA RIC', technologyLevel: 'Essential', unitCents: 88400 });
    lock = ok.body.reservation.lockVersion;

    // A stale screen is refused.
    expect((await anna.patch(`/api/centre/reservations/${resId}`, { lockVersion: lock - 1, notes: 'x' })).status).toBe(409);

    // Only the manager gives a discount, always with a reason, never above the total.
    expect((await piero.patch(`/api/centre/reservations/${resId}`, { lockVersion: lock, discount: { cents: 5000, reason: 'Cliente storico' } })).status).toBe(403);
    expect((await anna.patch(`/api/centre/reservations/${resId}`, { lockVersion: lock, discount: { cents: 5000 } })).status).toBe(400);
    expect((await anna.patch(`/api/centre/reservations/${resId}`, { lockVersion: lock, discount: { cents: 999_999, reason: 'Troppo' } })).status).toBe(400);
    const disc = await anna.patch(`/api/centre/reservations/${resId}`, { lockVersion: lock, discount: { cents: 8000, reason: 'Cliente storico' } });
    expect(disc.body.reservation).toMatchObject({ discountCents: 8000, totalCents: 170000, discountReason: 'Cliente storico', discountByName: 'Anna Russo' });
    lock = disc.body.reservation.lockVersion;

    // Head office raises the list price: the line already on the reservation keeps its price.
    expect((await admin.patch(`/api/items/${item.diva}`, { salePriceCents: 99000 })).status).toBe(200);
    const again = await anna.patch(`/api/centre/reservations/${resId}`, {
      lockVersion: lock,
      lines: [
        { itemId: item.diva, kind: 'hearing_aid', side: 'right', quantity: 1 },
        { itemId: item.diva, kind: 'hearing_aid', side: 'left', quantity: 1 },
        { itemId: item.dome, kind: 'accessory', quantity: 4 },
      ],
    });
    expect(again.body.reservation.lines[0].unitCents).toBe(88400);
    lock = again.body.reservation.lockVersion;
  });

  it('says what is missing before sending, then sends with the documents', async () => {
    const first = await anna.post(`/api/centre/reservations/${resId}/submit`, { lockVersion: lock });
    expect(first.status).toBe(422);
    const codes = first.body.error.details.map((d: { code: string; field?: string }) => `${d.code}:${d.field ?? ''}`);
    // Identity and codice fiscale were complete from registration; the address is what the contract still needs.
    expect(codes).toEqual(expect.arrayContaining(['patient:addressLine', 'payment:method', 'contract:prescription', 'contract:insurance', 'contract:signature', 'doc:id_front', 'doc:consent']));
    expect(codes).not.toContain('patient:taxCode');

    const pd = (await anna.get(`/api/centre/patients/${patientId}`)).body.patient;
    const up = await anna.patch(`/api/centre/patients/${patientId}`, {
      lockVersion: pd.lockVersion,
      addressLine: 'Via Toledo',
      streetNumber: '12',
      town: 'Napoli',
      province: 'na',
      postcode: '80134',
    });
    expect(up.status, JSON.stringify(up.body)).toBe(200);

    const pay = await anna.patch(`/api/centre/reservations/${resId}`, { lockVersion: lock, payment: { method: 'installments', financingProvider: 'Finanziaria', installmentsCount: 10, installmentCents: 15000, initialDepositCents: 20000 }, contract: { prescriptionSource: 'televisita', insurance: true } });
    expect(pay.body.reservation.payment).toMatchObject({ method: 'installments', installmentsCount: 10, financingStatus: 'not_requested', balanceCents: 170000 });
    lock = pay.body.reservation.lockVersion;

    // Only photos and PDFs, and never an infected file.
    const path = `/api/centre/reservations/${resId}/documents`;
    expect((await anna.upload(path, { name: 'x.exe', content: Buffer.from('MZ...') }, { kind: 'id_front' })).status).toBe(400);
    const eicar = Buffer.concat([PDF, Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')]);
    expect((await anna.upload(path, { name: 'c.pdf', content: eicar }, { kind: 'contract' })).status).toBe(422);
    // Another facility cannot upload to it.
    expect((await bruno.upload(path, { name: 'c.pdf', content: PDF }, { kind: 'contract' })).status).toBe(404);

    expect((await anna.upload(path, { name: 'c1.pdf', content: PDF }, { kind: 'contract' })).status).toBe(201);
    expect((await anna.upload(path, { name: 'c2.jpg', content: JPG }, { kind: 'contract', width: '1600', height: '2200' })).status).toBe(201);
    for (const kind of ['id_front', 'id_back', 'tax_front', 'tax_back']) expect((await anna.upload(path, { name: `${kind}.png`, content: PNG }, { kind, width: '1600', height: '1000', quality: kind === 'id_back' ? 'blurry' : '' })).status).toBe(201);
    // A single-page document is replaced, not added.
    expect((await anna.upload(path, { name: 'tax_back.jpg', content: JPG }, { kind: 'tax_back' })).status).toBe(201);
    expect((await anna.upload(path, { name: 'consent.pdf', content: PDF }, { kind: 'consent' })).status).toBe(201);

    const view = (await anna.get(`/api/centre/reservations/${resId}`)).body.reservation;
    expect(view.documents.filter((d: { kind: string }) => d.kind === 'contract').map((d: { page: number }) => d.page)).toEqual([1, 2]);
    expect(view.documents.filter((d: { kind: string }) => d.kind === 'tax_back')).toHaveLength(1);
    expect(view.documents.find((d: { kind: string }) => d.kind === 'id_back').qualityFlags).toEqual(['blurry']);
    expect(view.checks).toEqual([]);
    expect(view.requiredDocs).not.toContain('prescription'); // prescription from the televisit: nothing to upload

    // The customer brought a prescription: it must be uploaded before the contract is sent (Miko), every page.
    const withRx = (await anna.patch(`/api/centre/reservations/${resId}`, { lockVersion: view.lockVersion, contract: { prescriptionSource: 'cliente' } })).body.reservation;
    expect(withRx.requiredDocs).toContain('prescription');
    expect(withRx.checks).toEqual([{ code: 'doc', field: 'prescription' }]);
    const early = await anna.post(`/api/centre/reservations/${resId}/submit`, { lockVersion: withRx.lockVersion });
    expect(early.status).toBe(422);
    expect(early.body.error.details).toEqual([{ code: 'doc', field: 'prescription' }]);
    expect((await anna.upload(path, { name: 'rx-1.jpg', content: JPG }, { kind: 'prescription', width: '1600', height: '2200' })).status).toBe(201);
    expect((await anna.upload(path, { name: 'rx-2.pdf', content: PDF }, { kind: 'prescription' })).status).toBe(201);
    const ready = (await anna.get(`/api/centre/reservations/${resId}`)).body.reservation;
    expect(ready.documents.filter((d: { kind: string }) => d.kind === 'prescription').map((d: { page: number }) => d.page)).toEqual([1, 2]);
    expect(ready.checks).toEqual([]);

    const sent = await anna.post(`/api/centre/reservations/${resId}/submit`, { lockVersion: ready.lockVersion });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    expect(sent.body.reservation).toMatchObject({ status: 'submitted', number: expect.stringMatching(/^CT-\d{4}-\d{5}$/), can: { edit: false, cancel: true } });
    expect(sent.body.reservation.patientSnapshot).toMatchObject({ taxCode: patientBody('Mario', 'Rossi', '', 71).taxCode, province: 'NA' });
    number = sent.body.reservation.number;
    lock = sent.body.reservation.lockVersion;

    // Locked once sent.
    expect((await anna.patch(`/api/centre/reservations/${resId}`, { lockVersion: lock, notes: 'x' })).status).toBe(422);
    expect((await anna.upload(path, { name: 'c.pdf', content: PDF }, { kind: 'other' })).status).toBe(422);

    // The contracts office is told.
    const n = (await federica.get('/api/notifications')).body.items;
    expect(n.some((x: { kind: string; params: { number: string } }) => x.kind === 'reservation_submitted' && x.params.number === number)).toBe(true);
    expect((await anna.get('/api/centre/reservations?view=review')).body.items.map((x: { id: string }) => x.id)).toContain(resId);
  });

  it('lets the contracts office check documents, ask for a new one and approve', async () => {
    // Facilities and other head-office staff see nothing of it.
    expect((await bruno.get(`/api/centre/reservations/${resId}`)).status).toBe(404);
    expect((await marco.get(`/api/hq/reservations/${resId}`)).status).toBe(403);
    // Finance opens the contract behind a commission: read-only, no identity documents, no actions, no file access.
    const lorenzo = await login(t.app, 'lorenzo');
    const fin = await lorenzo.get(`/api/hq/reservations/${resId}`);
    expect(fin.status).toBe(200);
    expect(fin.body.reservation.documents).toEqual([]);
    expect(fin.body.reservation.can).toMatchObject({ review: false, hqCancel: false, payment: false, advance: [] });
    expect((await lorenzo.get(`/api/hq/reservations/${resId}/contract.pdf`)).status).toBe(200);
    expect((await lorenzo.get('/api/hq/reservations')).status).toBe(403);
    const someDoc = (await federica.get(`/api/hq/reservations/${resId}`)).body.reservation.documents[0];
    expect((await lorenzo.get(`/api/reservation-documents/${someDoc.id}`)).status).toBe(404);

    const list = await federica.get('/api/hq/reservations');
    expect(list.body.items.map((x: { id: string }) => x.id)).toContain(resId);
    expect(list.body.counts.submitted).toBeGreaterThanOrEqual(1);
    expect((await federica.get(`/api/hq/reservations?q=${number}`)).body.items).toHaveLength(1);

    let r = (await federica.get(`/api/hq/reservations/${resId}`)).body.reservation;
    expect(r.can).toMatchObject({ review: true, edit: false });
    const idBack = r.documents.find((d: { kind: string }) => d.kind === 'id_back');

    // Documents are served only to the facility and the contracts office, never cached.
    const file = await federica.get(idBack.url);
    expect(file.status).toBe(200);
    expect(file.headers['cache-control']).toBe('private, no-store');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect((await anna.get(idBack.url)).status).toBe(200);
    expect((await bruno.get(idBack.url)).status).toBe(404);
    expect((await marco.get(idBack.url)).status).toBe(404);

    // Rejecting needs a reason, and checking a document starts the verification.
    expect((await federica.post(`/api/hq/reservations/${resId}/documents/${idBack.id}/review`, { status: 'rejected' })).status).toBe(400);
    r = (await federica.post(`/api/hq/reservations/${resId}/documents/${idBack.id}/review`, { status: 'rejected', note: 'Sfocata' })).body.reservation;
    expect(r.status).toBe('under_review');

    // Not approved while a document is rejected.
    expect((await federica.post(`/api/hq/reservations/${resId}/action`, { lockVersion: r.lockVersion, action: 'approve' })).status).toBe(422);
    expect((await federica.post(`/api/hq/reservations/${resId}/action`, { lockVersion: r.lockVersion, action: 'request_docs' })).status).toBe(400);
    r = (await federica.post(`/api/hq/reservations/${resId}/action`, { lockVersion: r.lockVersion, action: 'request_docs', message: 'Rifai la foto del retro del documento.' })).body.reservation;
    expect(r.status).toBe('docs_required');
    expect((await anna.get('/api/notifications')).body.items.some((x: { kind: string }) => x.kind === 'reservation_docs_required')).toBe(true);

    // The facility sees what to fix, replaces the photo and sends it again with the same number.
    let mine = (await anna.get(`/api/centre/reservations/${resId}`)).body.reservation;
    expect(mine).toMatchObject({ requestMessage: 'Rifai la foto del retro del documento.', can: { edit: true, submit: true } });
    expect(mine.checks).toEqual(expect.arrayContaining([{ code: 'doc_rejected', field: 'id_back' }]));
    expect((await anna.post(`/api/centre/reservations/${resId}/submit`, { lockVersion: mine.lockVersion })).status).toBe(422);
    expect((await anna.upload(`/api/centre/reservations/${resId}/documents`, { name: 'id_back.jpg', content: JPG }, { kind: 'id_back', replace: idBack.id })).status).toBe(201);
    mine = (await anna.get(`/api/centre/reservations/${resId}`)).body.reservation;
    expect(mine.checks).toEqual([]);
    const resent = await anna.post(`/api/centre/reservations/${resId}/submit`, { lockVersion: mine.lockVersion });
    expect(resent.body.reservation).toMatchObject({ status: 'submitted', number, requestMessage: null });

    r = (await federica.get(`/api/hq/reservations/${resId}`)).body.reservation;
    r = (await federica.post(`/api/hq/reservations/${resId}/action`, { lockVersion: r.lockVersion, action: 'approve' })).body.reservation;
    expect(r.status).toBe('approved');
    expect(r.documents.every((d: { reviewStatus: string }) => d.reviewStatus === 'accepted')).toBe(true);
    expect(r.can.advance).toEqual(['payment_pending', 'in_production']);

    // Only the next steps, in order.
    expect((await federica.post(`/api/hq/reservations/${resId}/action`, { lockVersion: r.lockVersion, action: 'advance', to: 'shipped' })).status).toBe(422);
    for (const to of ['in_production', 'ready_to_ship', 'shipped', 'ready_for_delivery']) {
      const x = await federica.post(`/api/hq/reservations/${resId}/action`, { lockVersion: r.lockVersion, action: 'advance', to, ...(to === 'shipped' ? { carrier: 'BRT', tracking: 'TRK123', expectedDeliveryOn: '2027-01-10' } : {}) });
      expect(x.status, JSON.stringify(x.body)).toBe(200);
      r = x.body.reservation;
    }
    expect(r).toMatchObject({ status: 'ready_for_delivery', shipping: { carrier: 'BRT', tracking: 'TRK123', expectedDeliveryOn: '2027-01-10' } });

    // Payment follow-up by head office.
    const paid = await federica.post(`/api/hq/reservations/${resId}/action`, { lockVersion: r.lockVersion, action: 'payment', financingStatus: 'approved', depositReceivedCents: 20000, paymentStatus: 'deposit' });
    expect(paid.body.reservation.payment).toMatchObject({ financingStatus: 'approved', depositReceivedCents: 20000, balanceCents: 150000, status: 'deposit' });

    // Head office cannot mark it delivered: handing it over is the facility's step.
    expect(r.can.advance).toEqual([]);
    expect((await federica.post(`/api/hq/reservations/${resId}/action`, { lockVersion: paid.body.reservation.lockVersion, action: 'advance', to: 'delivered' })).status).toBe(422);

    // The facility hands the hearing aids over: the signed receipt comes first (head office's default).
    mine = (await anna.get(`/api/centre/reservations/${resId}`)).body.reservation;
    expect(mine.can).toMatchObject({ confirmDelivery: true, deliveryDocs: true, receipt: true });
    expect(mine.delivery).toMatchObject({ stage: 'ready', receiptRequired: true, documents: [] });
    const noReceipt = await anna.post(`/api/centre/reservations/${resId}/delivered`, { lockVersion: mine.lockVersion });
    expect(noReceipt.status).toBe(422);
    expect(noReceipt.body.error.details[0].code).toBe('delivery_receipt');
    const receipt = await anna.get(`/api/reservations/${resId}/delivery-receipt`);
    expect(receipt.status).toBe(200);
    expect(receipt.headers['content-type']).toBe('application/pdf');
    expect(receipt.raw.subarray(0, 4).toString()).toBe('%PDF');
    expect((await bruno.get(`/api/reservations/${resId}/delivery-receipt`)).status).toBe(404);
    expect((await anna.upload(`/api/centre/reservations/${resId}/delivery-documents`, { name: 'r.jpg', content: JPG }, { width: '1500', height: '2000' })).status).toBe(201);
    mine = (await anna.get(`/api/centre/reservations/${resId}`)).body.reservation;
    expect(mine.delivery.documents).toHaveLength(1);
    // The receipt is not mixed with the contract documents.
    expect(mine.documents.some((d: { kind: string }) => d.kind === 'delivery')).toBe(false);
    expect((await anna.post(`/api/centre/reservations/${resId}/delivered`, { lockVersion: mine.lockVersion, deliveredOn: '2099-01-01' })).status).toBe(400);
    expect((await anna.post(`/api/centre/reservations/${resId}/delivered`, { lockVersion: mine.lockVersion, deliveredOn: '2000-01-01' })).status).toBe(400);
    const done = await anna.post(`/api/centre/reservations/${resId}/delivered`, { lockVersion: mine.lockVersion, note: 'Consegnati con la custodia' });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.reservation).toMatchObject({ status: 'delivered', can: { cancel: false, deleteDeliveryDocs: false }, delivery: { stage: 'delivered', confirmedByName: 'Anna Russo' } });
    expect(done.body.reservation.deliveredAt).toBeTruthy();
    expect(done.body.reservation.delivery.deliveredOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // The kept receipt cannot be removed after the delivery.
    expect((await anna.del(`/api/centre/reservations/${resId}/delivery-documents/${mine.delivery.documents[0].id}`)).status).toBe(422);
    expect(done.body.reservation.events.map((e: { toStatus: string | null }) => e.toStatus).filter(Boolean)).toEqual(
      expect.arrayContaining(['draft', 'submitted', 'under_review', 'docs_required', 'approved', 'in_production', 'shipped', 'ready_for_delivery', 'delivered']),
    );

    const dash = (await anna.get('/api/centre/dashboard')).body;
    expect(dash.can.reservations).toBe(true);
    expect(dash.stats).toMatchObject({ reservations: 1, delivered: 1, sold: 2, deliveredDevices: 2, awaitingDevices: 0 });
  });

  it('deletes drafts never sent, cancels with a reason and lets head office choose the required documents', async () => {
    const d = (await anna.post('/api/centre/reservations', { patientId })).body.reservation;
    expect((await bruno.del(`/api/centre/reservations/${d.id}`)).status).toBe(404);
    expect((await anna.del(`/api/centre/reservations/${d.id}`)).status).toBe(200);
    expect((await anna.get(`/api/centre/reservations/${d.id}`)).status).toBe(404);

    const c = (await anna.post('/api/centre/reservations', { patientId })).body.reservation;
    expect((await anna.post(`/api/centre/reservations/${c.id}/cancel`, { reason: '' })).status).toBe(400);
    const cancelled = await anna.post(`/api/centre/reservations/${c.id}/cancel`, { reason: 'Il paziente ci ripensa' });
    expect(cancelled.body.reservation).toMatchObject({ status: 'cancelled', cancelReason: 'Il paziente ci ripensa' });

    // Required documents: only head office changes them; "other" is never required.
    expect((await anna.put('/api/reservations/settings', { requiredDocs: ['contract'] })).status).toBe(403);
    // The prescription is not on this list: it is required by the contract itself when the customer brought one.
    const s = await federica.put('/api/reservations/settings', { requiredDocs: ['contract', 'id_front', 'ear_right', 'prescription', 'other'] });
    expect(s.body).toEqual({ requiredDocs: ['contract', 'id_front', 'ear_right'], deliveryReceiptRequired: true });
    const fresh = (await anna.post('/api/centre/reservations', { patientId })).body.reservation;
    expect(fresh.requiredDocs).toEqual(['contract', 'id_front', 'ear_right']);
    await federica.put('/api/reservations/settings', { requiredDocs: ['contract', 'id_front', 'id_back', 'tax_front', 'tax_back', 'consent'] });
  });

  it('ships demo reservations at every stage for the demo facility', async () => {
    const demoAnna = await login(t.app, 'anna');
    const demoFederica = await login(t.app, 'federica');
    const mine = (await demoAnna.get('/api/centre/reservations')).body;
    // Today's work at every stage, plus a year of past sales for the register and the charts.
    expect(new Set(mine.items.map((x: { status: string }) => x.status))).toEqual(new Set(['delivered', 'docs_required', 'draft', 'ready_for_delivery', 'submitted', 'in_production', 'shipped', 'payment_pending', 'cancelled']));
    expect(mine.counts).toMatchObject({ action: 2, review: 1, progress: 4, done: 14, all: 21 });
    const desk = (await demoFederica.get('/api/hq/reservations?status=all')).body.items.filter((x: { location: { name: string } }) => x.location.name === 'Farmacia San Gennaro');
    expect(desk).toHaveLength(20); // drafts stay with the facility
    const one = (await demoFederica.get(`/api/hq/reservations/${desk.find((x: { status: string }) => x.status === 'submitted').id}`)).body.reservation;
    expect(one.checks).toEqual([]);
    const png = await demoFederica.get(one.documents.find((d: { kind: string }) => d.kind === 'id_front').url);
    expect(png.raw.subarray(1, 4).toString()).toBe('PNG');
    const pdf = await demoFederica.get(one.documents.find((d: { kind: string }) => d.kind === 'contract').url);
    expect(pdf.raw.subarray(0, 4).toString()).toBe('%PDF');
  });
});
