import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, PDF, type Client, type TestCtx, setup } from './helpers.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);

/**
 * Phase 2, step 3: the sales register (module 04) and the deliveries (module 05). Both come from the reservations:
 * head office records the serial numbers and dates, the facility hands the hearing aids over with the signed
 * receipt, and the register counts only confirmed sales. Each facility sees only its own.
 */
describe('sales register and deliveries', () => {
  let t: TestCtx;
  let admin: Client;
  let anna: Client; // manager of Farmacia Toledo
  let piero: Client; // staff of Farmacia Toledo: no exports
  let bruno: Client; // manager of Ottica Prati
  let federica: Client; // head-office contracts office
  let marco: Client; // deal manager: no access
  const item: Record<string, string> = {};
  let shopA: string;
  let shopB: string;
  const sale: Record<string, { id: string; number: string }> = {};

  /** A reservation sent by a facility, with everything head office needs. */
  async function send(c: Client, first: string, last: string, lines: unknown[], payment: Record<string, unknown>) {
    const p = (await c.post('/api/centre/patients', { firstName: first, lastName: last, phone: `+39 333 ${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`, age: 70, consent: { privacy: true, health: true } })).body.patient;
    const up = await c.patch(`/api/centre/patients/${p.id}`, { lockVersion: p.lockVersion, birthDate: '1955-04-03', birthPlace: 'Napoli', taxCode: 'RSSMRA55D03F839I', addressLine: 'Via Toledo', streetNumber: '12', town: 'Napoli', province: 'NA', postcode: '80134' });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    let r = (await c.post('/api/centre/reservations', { patientId: p.id })).body.reservation;
    r = (await c.patch(`/api/centre/reservations/${r.id}`, { lockVersion: r.lockVersion, lines, payment })).body.reservation;
    const path = `/api/centre/reservations/${r.id}/documents`;
    await c.upload(path, { name: 'c.pdf', content: PDF }, { kind: 'contract' });
    await c.upload(path, { name: 'consent.pdf', content: PDF }, { kind: 'consent' });
    for (const kind of ['id_front', 'id_back', 'tax_front', 'tax_back']) await c.upload(path, { name: `${kind}.png`, content: PNG }, { kind });
    r = (await c.get(`/api/centre/reservations/${r.id}`)).body.reservation;
    expect(r.checks).toEqual([]);
    const sent = await c.post(`/api/centre/reservations/${r.id}/submit`, { lockVersion: r.lockVersion });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    return { id: sent.body.reservation.id as string, number: sent.body.reservation.number as string };
  }

  /** Head office moves a reservation on, one step at a time. */
  async function act(id: string, body: Record<string, unknown>) {
    const r = (await federica.get(`/api/hq/reservations/${id}`)).body.reservation;
    const x = await federica.post(`/api/hq/reservations/${id}/action`, { lockVersion: r.lockVersion, ...body });
    return x;
  }
  async function approveTo(id: string, to: string[]) {
    expect((await act(id, { action: 'approve' })).status).toBe(200);
    for (const s of to) expect((await act(id, { action: 'advance', to: s, ...(s === 'shipped' ? { carrier: 'BRT', tracking: 'TRK1', expectedDeliveryOn: '2026-01-15' } : {}) })).status).toBe(200);
  }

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
    await mk('Anna Russo', 'anna.s@demo.otofarma.test', 'centre_manager', 'location', shopA);
    await mk('Piero Sale', 'piero.s@demo.otofarma.test', 'centre_staff', 'location', shopA);
    await mk('Bruno Gallo', 'bruno.s@demo.otofarma.test', 'centre_manager', 'location', shopB);
    await mk('Federica Contratti', 'federica.s@demo.otofarma.test', 'hq_contracts', 'all', null);
    anna = await login(t.app, 'anna.s', 'Facility2027!x');
    piero = await login(t.app, 'piero.s', 'Facility2027!x');
    bruno = await login(t.app, 'bruno.s', 'Facility2027!x');
    federica = await login(t.app, 'federica.s', 'Facility2027!x');
    const add = async (key: string, body: Record<string, unknown>) => {
      const r = await admin.post('/api/items', { kind: 'product', ...body });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      item[key] = r.body.id;
    };
    await add('diva', { name: 'Test DIVA RIC', category: 'hearing_aids', salePriceCents: 100000, vatIncluded: true, brand: 'Otofarma', model: 'DIVA RIC' });
    await add('dea', { name: 'Test DEA RIC', category: 'hearing_aids', salePriceCents: 300000, vatIncluded: true, brand: 'Otofarma', model: 'DEA RIC' });
    await add('kit', { name: 'Test DIVA Kit', category: 'hearing_aids', unit: 'kit', salePriceCents: 350000, vatIncluded: true });
    await add('dome', { name: 'Test Dome', category: 'hearing_accessories', salePriceCents: 300, vatIncluded: true });

    const pair = (k: string) => [
      { itemId: item[k], kind: 'hearing_aid', side: 'right', quantity: 1 },
      { itemId: item[k], kind: 'hearing_aid', side: 'left', quantity: 1 },
    ];
    // Toledo: a pair of DIVA (delivered later), a kit on its way, a single DEA still being checked, one cancelled.
    sale.pair = await send(anna, 'Mario', 'Rossi', [...pair('diva'), { itemId: item.dome, kind: 'accessory', quantity: 4 }], { method: 'cash', depositReceivedCents: 50000, status: 'deposit' });
    sale.kit = await send(anna, 'Lucia', 'Bianchi', [{ itemId: item.kit, kind: 'hearing_aid', side: 'both', quantity: 1 }], { method: 'bank_transfer' });
    sale.single = await send(anna, 'Carlo', 'Verdi', [{ itemId: item.dea, kind: 'hearing_aid', side: 'right', quantity: 1 }], { method: 'cheque' });
    sale.gone = await send(anna, 'Rita', 'Neri', pair('dea'), { method: 'cash' });
    // Prati: one confirmed sale.
    sale.prati = await send(bruno, 'Giulio', 'Conti', pair('dea'), { method: 'cash', depositReceivedCents: 600000, status: 'paid' });

    await approveTo(sale.pair.id, ['in_production', 'ready_to_ship', 'shipped', 'ready_for_delivery']);
    await approveTo(sale.kit.id, ['in_production']);
    await approveTo(sale.prati.id, []);
    expect((await act(sale.gone.id, { action: 'approve' })).status).toBe(200);
    expect((await act(sale.gone.id, { action: 'cancel', message: 'Il paziente ha rinunciato' })).status).toBe(200);
  });
  afterAll(async () => t.close());

  it('lets head office record serial numbers, carrier and the expected date', async () => {
    const r = (await federica.get(`/api/hq/reservations/${sale.kit.id}`)).body.reservation;
    expect(r.can.deliveryDetails).toBe(true);
    expect(r.delivery.productionStartedAt).toBeTruthy();
    const kitLine = r.lines.find((l: { side: string }) => l.side === 'both');
    // A serial must look like one; nothing to change is refused.
    expect((await act(sale.kit.id, { action: 'details', serials: [{ lineId: kitLine.id, right: '<x>' }] })).status).toBe(400);
    expect((await act(sale.kit.id, { action: 'details' })).status).toBe(422);
    const ok = await act(sale.kit.id, { action: 'details', serials: [{ lineId: kitLine.id, right: 'SN-R-0001', left: 'SN-L-0002' }], expectedDeliveryOn: '2026-01-10' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.reservation.lines.find((l: { id: string }) => l.id === kitLine.id)).toMatchObject({ serialRight: 'SN-R-0001', serialLeft: 'SN-L-0002' });
    expect(ok.body.reservation.status).toBe('in_production');
    expect(ok.body.reservation.events.at(-1)).toMatchObject({ kind: 'details', toStatus: null });
    // The expected date is past: the delivery is late.
    expect(ok.body.reservation.delivery.delayed).toBe(true);
    // The facility is told the new date.
    const n = (await anna.get('/api/notifications')).body.items;
    expect(n.some((x: { kind: string; params: { date: string } }) => x.kind === 'reservation_delivery_date' && x.params.date === '2026-01-10')).toBe(true);

    // A right-ear hearing aid takes no left serial.
    const pair = (await federica.get(`/api/hq/reservations/${sale.pair.id}`)).body.reservation;
    const right = pair.lines.find((l: { side: string }) => l.side === 'right');
    const left = pair.lines.find((l: { side: string }) => l.side === 'left');
    expect((await act(sale.pair.id, { action: 'details', serials: [{ lineId: right.id, left: 'SN-1234' }] })).status).toBe(400);
    expect((await act(sale.pair.id, { action: 'details', serials: [{ lineId: right.id, right: 'SN-R-7781' }, { lineId: left.id, left: 'SN-L-7782' }] })).status).toBe(200);
    expect(pair.shipping.shippedAt).toBeTruthy();

    // Not before approval, and the facility cannot do it.
    expect((await act(sale.single.id, { action: 'details', expectedDeliveryOn: '2027-01-01' })).status).toBe(422);
    expect((await anna.post(`/api/hq/reservations/${sale.kit.id}/action`, { lockVersion: 1, action: 'details', expectedDeliveryOn: '2027-01-01' })).status).toBe(403);
  });

  it('keeps reservations, confirmed sales and cancelled contracts apart in the register', async () => {
    const reg = (await anna.get('/api/centre/sales')).body;
    expect(reg.items.map((x: { number: string }) => x.number).sort()).toEqual([sale.pair.number, sale.kit.number, sale.single.number, sale.gone.number].sort());
    // Confirmed: the DIVA pair (2 × 1000 € + 4 domes at 3 €) and the kit (3500 €, two hearing aids).
    expect(reg.summary).toMatchObject({ confirmed: 2, devices: 4, revenueCents: 200000 + 1200 + 350000, averageCents: Math.round((201200 + 350000) / 2), reserved: 1, reservedCents: 300000, cancelled: 1, total: 4 });
    const row = (n: string) => reg.items.find((x: { number: string }) => x.number === n);
    expect(row(sale.pair.number)).toMatchObject({ stage: 'confirmed', delivery: 'ready', devices: 2, ear: 'both', accessories: 4, paymentMethod: 'cash', paymentStatus: 'deposit', models: ['DIVA RIC'] });
    // The demo network agreement applies here too: the manager sees the estimated commission, shop staff do not.
    expect(row(sale.pair.number).commissionCents).toBeGreaterThan(0);
    expect(reg.showCommission).toBe(true);
    const staffView = (await piero.get('/api/centre/sales')).body;
    expect(staffView.showCommission).toBe(false);
    expect(staffView.items.every((x: { commissionCents: number | null }) => x.commissionCents === null)).toBe(true);
    expect(row(sale.kit.number)).toMatchObject({ stage: 'confirmed', delivery: 'in_production', devices: 2, ear: 'both', delayed: true });
    expect(row(sale.single.number)).toMatchObject({ stage: 'reserved', delivery: null, devices: 1, ear: 'right' });
    expect(row(sale.gone.number)).toMatchObject({ stage: 'cancelled', delivery: null });
    expect(reg.models).toEqual(['DEA RIC', 'DIVA RIC', 'Test DIVA Kit']);
    expect(reg.performance.monthly).toHaveLength(12);
    expect(reg.performance.years[0]).toMatchObject({ contracts: 2, devices: 4, revenueCents: 551200 });
    expect(reg.canExport).toBe(true);

    // Filters
    const q = async (qs: string) => (await anna.get(`/api/centre/sales?${qs}`)).body.items.map((x: { number: string }) => x.number).sort();
    expect(await q('stage=confirmed')).toEqual([sale.pair.number, sale.kit.number].sort());
    expect(await q('stage=reserved')).toEqual([sale.single.number]);
    expect(await q('model=DEA%20RIC')).toEqual([sale.single.number, sale.gone.number].sort());
    expect(await q('payment=deposit')).toEqual([sale.pair.number]);
    expect(await q('delivery=delayed')).toEqual([sale.kit.number]);
    expect(await q('delivery=ready')).toEqual([sale.pair.number]);
    expect(await q('q=bianchi')).toEqual([sale.kit.number]);
    expect(await q(`q=${sale.single.number}`)).toEqual([sale.single.number]);
    expect(await q('from=2099-01-01')).toEqual([]);
    expect((await anna.get('/api/centre/sales?from=2099-01-01')).body.summary).toMatchObject({ confirmed: 0, revenueCents: 0, averageCents: 0 });

    // Each facility sees only its own; other head-office staff see nothing.
    expect((await bruno.get('/api/centre/sales')).body.items.map((x: { number: string }) => x.number)).toEqual([sale.prati.number]);
    expect((await marco.get('/api/centre/sales')).status).toBe(403);
    expect((await marco.get('/api/hq/sales')).status).toBe(403);
    expect((await anna.get('/api/hq/sales')).status).toBe(403);
  });

  it('shows head office the whole network, facility by facility', async () => {
    const hq = (await federica.get('/api/hq/sales')).body;
    // The network total is the sum of the facilities (the demo facility is in the network too).
    const sum = (k: 'confirmed' | 'devices' | 'revenueCents') => hq.facilities.reduce((n: number, f: Record<string, number>) => n + f[k]!, 0);
    expect(hq.summary).toMatchObject({ confirmed: sum('confirmed'), devices: sum('devices'), revenueCents: sum('revenueCents') });
    expect(hq.items.map((x: { location: { id: string } }) => x.location.id)).toEqual(expect.arrayContaining([shopA, shopB]));
    const toledo = hq.facilities.find((f: { location: { id: string } }) => f.location.id === shopA);
    const prati = hq.facilities.find((f: { location: { id: string } }) => f.location.id === shopB);
    expect(toledo).toMatchObject({ confirmed: 2, devices: 4, revenueCents: 551200, reserved: 1, cancelled: 1, delayed: 1 });
    expect(prati).toMatchObject({ confirmed: 1, devices: 2, revenueCents: 600000 });
    // Pick one facility: the figures follow, the facility table still lists all.
    const one = (await federica.get(`/api/hq/sales?locationId=${shopB}`)).body;
    expect(one.items.map((x: { number: string }) => x.number)).toEqual([sale.prati.number]);
    expect(one.summary.revenueCents).toBe(600000);
    expect(one.facilities.length).toBe(hq.facilities.length);
    expect(hq.canExport).toBe(true);
  });

  it('exports the register as Excel and PDF, only for those allowed', async () => {
    const x = await anna.get('/api/centre/sales/export?format=xlsx&lang=it&stage=confirmed');
    expect(x.status).toBe(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    expect(String(x.headers['content-disposition'])).toMatch(/registro-vendite-.*\.xlsx/);
    expect(x.raw.subarray(0, 2).toString()).toBe('PK');
    const pdf = await anna.get('/api/centre/sales/export?format=pdf&lang=en');
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.raw.subarray(0, 4).toString()).toBe('%PDF');
    // Staff can look at the register but not download it.
    expect((await piero.get('/api/centre/sales')).body.canExport).toBe(false);
    expect((await piero.get('/api/centre/sales/export?format=xlsx')).status).toBe(403);
    // Head office, for the network or one facility.
    expect((await federica.get('/api/hq/sales/export?format=xlsx')).status).toBe(200);
    expect((await federica.get(`/api/hq/sales/export?format=pdf&locationId=${shopA}`)).status).toBe(200);
    expect((await marco.get('/api/hq/sales/export?format=xlsx')).status).toBe(403);
    // Every download is in the audit log.
    const log = (await admin.get('/api/admin/audit?entityType=reservation&limit=200')).body;
    expect(JSON.stringify(log)).toContain('sales.exported');
  });

  it('counts hearing aids at each delivery stage and lists what to hand over', async () => {
    const d = (await anna.get('/api/centre/deliveries')).body;
    expect(d.items.map((x: { number: string }) => x.number)).toEqual([sale.pair.number]);
    expect(d.counts).toMatchObject({ ready: { devices: 2, contracts: 1 }, in_production: { devices: 2, contracts: 1 }, delayed: { devices: 2, contracts: 1 }, delivered: { devices: 0, contracts: 0 } });
    const row = d.items[0];
    expect(row).toMatchObject({ stage: 'ready', ear: 'both', receiptPages: 0, carrier: 'BRT', tracking: 'TRK1' });
    expect(row.devices.map((x: { serialRight: string | null; serialLeft: string | null }) => x.serialRight ?? x.serialLeft)).toEqual(['SN-R-7781', 'SN-L-7782']);
    expect((await anna.get('/api/centre/deliveries?view=transit')).body.items.map((x: { number: string }) => x.number)).toEqual([sale.kit.number]);
    expect((await anna.get('/api/centre/deliveries?view=delayed')).body.items.map((x: { number: string }) => x.number)).toEqual([sale.kit.number]);
    expect((await bruno.get('/api/centre/deliveries?view=all')).body.items.map((x: { number: string }) => x.number)).toEqual([sale.prati.number]);
    const hq = (await federica.get('/api/hq/deliveries?view=all')).body;
    const ours = hq.items.filter((x: { location: { id: string } }) => x.location.id === shopA || x.location.id === shopB);
    expect(ours.map((x: { number: string }) => x.number).sort()).toEqual([sale.pair.number, sale.kit.number, sale.prati.number].sort());
    expect((await federica.get(`/api/hq/deliveries?view=all&locationId=${shopB}`)).body.items).toHaveLength(1);
  });

  it('confirms the delivery with the signed receipt, which updates the sales record at once', async () => {
    let r = (await anna.get(`/api/centre/reservations/${sale.pair.id}`)).body.reservation;
    // Pages of the receipt: added, replaced, removed while not delivered.
    const up = await anna.upload(`/api/centre/reservations/${sale.pair.id}/delivery-documents`, { name: 'r1.jpg', content: JPG });
    expect(up.status).toBe(201);
    expect((await anna.upload(`/api/centre/reservations/${sale.pair.id}/delivery-documents`, { name: 'r1b.jpg', content: JPG }, { replace: up.body.id })).status).toBe(201);
    const page2 = await anna.upload(`/api/centre/reservations/${sale.pair.id}/delivery-documents`, { name: 'r2.pdf', content: PDF });
    expect((await anna.del(`/api/centre/reservations/${sale.pair.id}/delivery-documents/${page2.body.id}`)).status).toBe(200);
    expect((await bruno.upload(`/api/centre/reservations/${sale.pair.id}/delivery-documents`, { name: 'r.jpg', content: JPG })).status).toBe(404);
    // Not before the hearing aids are at the facility.
    expect((await anna.upload(`/api/centre/reservations/${sale.kit.id}/delivery-documents`, { name: 'r.jpg', content: JPG })).status).toBe(422);
    r = (await anna.get(`/api/centre/reservations/${sale.pair.id}`)).body.reservation;
    expect(r.delivery.documents.map((d: { page: number }) => d.page)).toEqual([1]);

    // Head office and the facility can open the receipt; it carries the serial numbers.
    expect((await federica.get(`/api/reservations/${sale.pair.id}/delivery-receipt?lang=en`)).status).toBe(200);
    expect((await anna.get(`/api/reservations/${sale.kit.id}/delivery-receipt`)).status).toBe(422);

    const today = new Date().toISOString().slice(0, 10);
    const done = await anna.post(`/api/centre/reservations/${sale.pair.id}/delivered`, { lockVersion: r.lockVersion, deliveredOn: today });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.reservation.delivery.deliveredOn).toBe(today);

    const reg = (await anna.get('/api/centre/sales')).body;
    expect(reg.items.find((x: { number: string }) => x.number === sale.pair.number)).toMatchObject({ delivery: 'delivered', deliveredOn: today });
    expect(reg.summary.delivered).toBe(1);
    const d = (await anna.get('/api/centre/deliveries?view=delivered')).body;
    expect(d.items[0]).toMatchObject({ number: sale.pair.number, receiptPages: 1, deliveredOn: today });
    expect(d.counts.delivered).toEqual({ devices: 2, contracts: 1 });
    // Head office is told.
    expect((await federica.get('/api/notifications')).body.items.some((x: { kind: string }) => x.kind === 'reservation_delivered')).toBe(true);
  });

  it('ships a year of demo sales with serial numbers, receipts and one late delivery', async () => {
    const demoAnna = await login(t.app, 'anna');
    const reg = (await demoAnna.get('/api/centre/sales')).body;
    expect(reg.summary.confirmed).toBe(17); // 13 delivered, ready, in production, shipped, payment pending
    expect(reg.summary).toMatchObject({ reserved: 2, cancelled: 1, delivered: 13 });
    expect(reg.performance.years.length).toBe(2);
    const d = (await demoAnna.get('/api/centre/deliveries?view=all')).body;
    expect(d.counts.delayed.contracts).toBe(1);
    expect(d.counts.ready.contracts).toBe(1);
    const ready = (await demoAnna.get('/api/centre/deliveries')).body.items[0];
    expect(ready.devices.every((x: { serialRight: string | null; serialLeft: string | null }) => x.serialRight || x.serialLeft)).toBe(true);
    expect((await demoAnna.get('/api/centre/deliveries?view=delivered')).body.items.every((x: { receiptPages: number }) => x.receiptPages === 1)).toBe(true);
    // The receipt prints for the ready one.
    expect((await demoAnna.get(`/api/reservations/${ready.id}/delivery-receipt`)).status).toBe(200);
  });

  it('lets head office stop asking for the receipt', async () => {
    expect((await anna.put('/api/reservations/settings', { requiredDocs: ['contract'], deliveryReceiptRequired: false })).status).toBe(403);
    const s = await federica.put('/api/reservations/settings', { requiredDocs: ['contract', 'id_front', 'id_back', 'tax_front', 'tax_back', 'consent'], deliveryReceiptRequired: false });
    expect(s.body.deliveryReceiptRequired).toBe(false);
    expect((await anna.get('/api/reservations/settings')).body.deliveryReceiptRequired).toBe(false);
    for (const to of ['ready_to_ship', 'shipped', 'ready_for_delivery']) expect((await act(sale.kit.id, { action: 'advance', to })).status).toBe(200);
    const r = (await anna.get(`/api/centre/reservations/${sale.kit.id}`)).body.reservation;
    expect(r.delivery.receiptRequired).toBe(false);
    expect((await anna.post(`/api/centre/reservations/${sale.kit.id}/delivered`, { lockVersion: r.lockVersion })).status).toBe(200);
    await federica.put('/api/reservations/settings', { requiredDocs: ['contract', 'id_front', 'id_back', 'tax_front', 'tax_back', 'consent'], deliveryReceiptRequired: true });
    const dash = (await anna.get('/api/centre/dashboard')).body;
    expect(dash.stats).toMatchObject({ sold: 4, deliveredDevices: 4, awaitingDevices: 0 });
  });
});
