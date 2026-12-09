import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, PDF, type Client, type TestCtx, setup } from './helpers.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);

/**
 * Phase 2, step 4: commissions (module 06). Head office's finance office sets the agreements; every contract gets
 * its commissions from them, estimated until the eligibility condition is met and frozen from then on; head office
 * approves, adjusts and pays; facilities only read their own.
 */
describe('commissions', () => {
  let t: TestCtx;
  let admin: Client;
  let anna: Client; // manager, shop A
  let piero: Client; // staff, shop A: no earnings
  let bruno: Client; // manager, shop B
  let federica: Client; // contracts office: no commissions
  let lorenzo: Client; // finance office
  let marco: Client; // deal manager: nothing here
  const item: Record<string, string> = {};
  let shopA: string;
  let shopB: string;
  let today: string;
  const sale: Record<string, { id: string; number: string }> = {};
  const rule: Record<string, { id: string; lockVersion: number }> = {};

  async function send(c: Client, first: string, last: string, lines: unknown[]) {
    const p = (await c.post('/api/centre/patients', { firstName: first, lastName: last, phone: `+39 333 ${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`, age: 70, consent: { privacy: true, health: true } })).body.patient;
    await c.patch(`/api/centre/patients/${p.id}`, { lockVersion: p.lockVersion, birthDate: '1955-04-03', birthPlace: 'Napoli', taxCode: 'RSSMRA55D03F839I', addressLine: 'Via Toledo', streetNumber: '12', town: 'Napoli', province: 'NA', postcode: '80134' });
    let r = (await c.post('/api/centre/reservations', { patientId: p.id })).body.reservation;
    r = (await c.patch(`/api/centre/reservations/${r.id}`, { lockVersion: r.lockVersion, lines, payment: { method: 'cash' } })).body.reservation;
    const path = `/api/centre/reservations/${r.id}/documents`;
    await c.upload(path, { name: 'c.pdf', content: PDF }, { kind: 'contract' });
    await c.upload(path, { name: 'consent.pdf', content: PDF }, { kind: 'consent' });
    for (const kind of ['id_front', 'id_back', 'tax_front', 'tax_back']) await c.upload(path, { name: `${kind}.png`, content: PNG }, { kind });
    r = (await c.get(`/api/centre/reservations/${r.id}`)).body.reservation;
    const sent = await c.post(`/api/centre/reservations/${r.id}/submit`, { lockVersion: r.lockVersion });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    return { id: sent.body.reservation.id as string, number: sent.body.reservation.number as string };
  }
  async function act(id: string, body: Record<string, unknown>) {
    const r = (await federica.get(`/api/hq/reservations/${id}`)).body.reservation;
    return federica.post(`/api/hq/reservations/${id}/action`, { lockVersion: r.lockVersion, ...body });
  }
  const pair = (k: string) => [
    { itemId: item[k], kind: 'hearing_aid', side: 'right', quantity: 1 },
    { itemId: item[k], kind: 'hearing_aid', side: 'left', quantity: 1 },
  ];
  /** The commissions of one contract, as head office sees them. */
  async function ofContract(number: string) {
    const items = (await lorenzo.get(`/api/hq/commissions?q=${number}`)).body.items as { id: string; number: string | null; kind: string; status: string; amountCents: number; units: number; rule: { name: string } | null; lockVersion: number; accruedOn: string | null }[];
    return items.sort((a, b) => (a.rule?.name ?? '').localeCompare(b.rule?.name ?? ''));
  }
  const ruleBody = (over: Record<string, unknown>) => ({ name: 'Rule', kind: 'percent', value: 1000, base: 'net', products: 'hearing_aids', eligibility: 'delivered', promo: false, active: true, ...over });
  async function createRule(key: string, body: Record<string, unknown>) {
    const res = await lorenzo.post('/api/hq/commission-rules', ruleBody(body));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    rule[key] = { id: res.body.rule.id, lockVersion: res.body.rule.lockVersion };
    return res.body;
  }
  async function editRule(key: string, body: Record<string, unknown>) {
    const res = await lorenzo.patch(`/api/hq/commission-rules/${rule[key]!.id}`, { ...ruleBody(body), lockVersion: rule[key]!.lockVersion });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    rule[key]!.lockVersion = res.body.rule.lockVersion;
    return res.body;
  }

  beforeAll(async () => {
    t = await setup({ DEMO_MODE: 'false' });
    admin = await login(t.app, 'admin');
    marco = await login(t.app, 'marco');
    shopA = (await admin.post('/api/locations', { name: 'Farmacia Provvigioni', town: 'Napoli', province: 'NA' })).body.id;
    shopB = (await admin.post('/api/locations', { name: 'Ottica Accordi', town: 'Salerno', province: 'SA' })).body.id;
    const mk = async (name: string, email: string, role: string, scopeKind: string, scopeId: string | null) => {
      const r = await admin.post('/api/admin/users', { name, email, password: 'Facility2027!x', assignment: { role, scopeKind, scopeId } });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    };
    await mk('Anna Provvigioni', 'anna.c@demo.otofarma.test', 'centre_manager', 'location', shopA);
    await mk('Piero Banco', 'piero.c@demo.otofarma.test', 'centre_staff', 'location', shopA);
    await mk('Bruno Accordi', 'bruno.c@demo.otofarma.test', 'centre_manager', 'location', shopB);
    await mk('Federica Contratti', 'federica.c@demo.otofarma.test', 'hq_contracts', 'all', null);
    await mk('Lorenzo Finanza', 'lorenzo.c@demo.otofarma.test', 'hq_finance', 'all', null);
    anna = await login(t.app, 'anna.c', 'Facility2027!x');
    piero = await login(t.app, 'piero.c', 'Facility2027!x');
    bruno = await login(t.app, 'bruno.c', 'Facility2027!x');
    federica = await login(t.app, 'federica.c', 'Facility2027!x');
    lorenzo = await login(t.app, 'lorenzo.c', 'Facility2027!x');
    const add = async (key: string, body: Record<string, unknown>) => {
      const r = await admin.post('/api/items', { kind: 'product', vatIncluded: true, ...body });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      item[key] = r.body.id;
    };
    // Prices "VAT included": the net value takes out 4% on hearing aids and 22% on accessories.
    await add('diva', { name: 'Prov DIVA RIC', category: 'hearing_aids', salePriceCents: 100000, model: 'DIVA RIC' });
    await add('dea', { name: 'Prov DEA RIC', category: 'hearing_aids', salePriceCents: 300000, model: 'DEA RIC' });
    await add('dome', { name: 'Prov Dome', category: 'hearing_accessories', salePriceCents: 300 });

    sale.a1 = await send(anna, 'Mario', 'Rossi', [...pair('diva'), { itemId: item.dome, kind: 'accessory', quantity: 4 }]);
    sale.a2 = await send(anna, 'Carlo', 'Verdi', [{ itemId: item.dea, kind: 'hearing_aid', side: 'right', quantity: 1 }]);
    sale.b1 = await send(bruno, 'Giulio', 'Conti', pair('dea'));
    expect((await act(sale.a1.id, { action: 'approve' })).status).toBe(200);
    for (const s of ['in_production', 'ready_to_ship', 'shipped', 'ready_for_delivery']) expect((await act(sale.a1.id, { action: 'advance', to: s })).status).toBe(200);
    expect((await act(sale.b1.id, { action: 'approve' })).status).toBe(200);
  });
  afterAll(async () => t.close());

  it('ships a year of demo commissions: agreements, approvals, payments and this month to approve', async () => {
    const fin = await login(t.app, 'lorenzo');
    const hq = (await fin.get('/api/hq/commissions')).body;
    expect(hq.summary.paidCents).toBeGreaterThan(0);
    expect(hq.summary.awaitingCents).toBeGreaterThan(0);
    expect(hq.counts.toApprove).toBeGreaterThanOrEqual(1);
    expect(hq.performance.monthly).toHaveLength(12);
    const rules = (await fin.get('/api/hq/commission-rules')).body.items;
    expect(rules.map((r: { name: string }) => r.name)).toEqual(expect.arrayContaining(['Accordo standard di rete – apparecchi acustici', 'Accordo Farmacia San Gennaro', 'Promo autunno DEA 2']));
    expect(rules.find((r: { name: string }) => r.name.startsWith('Accordo 2025')).active).toBe(false);
    const shop = (await (await login(t.app, 'anna')).get('/api/centre/commissions')).body;
    expect(shop.payments.filter((p: { status: string }) => p.status === 'paid').length).toBeGreaterThanOrEqual(3);
    expect(shop.agreement.find((a: { name: string }) => a.name === 'Accordo Farmacia San Gennaro')).toMatchObject({ own: true, kind: 'percent', value: 1200 });
    // Numbers follow the accrual dates.
    const numbered = (shop.items as { number: string | null; accruedOn: string | null }[]).filter((x) => x.number && x.accruedOn);
    for (let i = 1; i < numbered.length; i++) expect(numbered[i - 1]!.accruedOn! >= numbered[i]!.accruedOn!).toBe(true);
    // Miko keeps full access.
    const miko = await login(t.app, 'miko');
    expect((await miko.get('/api/hq/commissions')).status).toBe(200);
  });

  it('lets only the finance office manage commissions, and only the facility manager read them', async () => {
    expect((await anna.get('/api/hq/commissions')).status).toBe(403);
    expect((await federica.get('/api/hq/commissions')).status).toBe(403);
    expect((await marco.get('/api/hq/commissions')).status).toBe(403);
    expect((await federica.post('/api/hq/commission-rules', ruleBody({ name: 'Nope' }))).status).toBe(403);
    expect((await piero.get('/api/centre/commissions')).status).toBe(403);
    expect((await anna.get('/api/centre/commissions')).status).toBe(200);
    // The demo agreements are switched off, so this shop starts from nothing.
    for (const r of (await lorenzo.get('/api/hq/commission-rules')).body.items as { id: string; active: boolean; lockVersion: number; name: string; kind: string; value: number; base: string; products: string; itemId: string | null; locationId: string | null; eligibility: string; validFrom: string | null; validTo: string | null; promo: boolean }[]) {
      if (!r.active) continue;
      const off = await lorenzo.patch(`/api/hq/commission-rules/${r.id}`, { name: r.name, kind: r.kind, value: r.value, base: r.base, products: r.products, itemId: r.itemId, locationId: r.locationId, eligibility: r.eligibility, validFrom: r.validFrom, validTo: r.validTo, promo: r.promo, active: false, lockVersion: r.lockVersion });
      expect(off.status, JSON.stringify(off.body)).toBe(200);
    }
    expect(await ofContract(sale.a1.number)).toEqual([]);
    today = (await lorenzo.get('/api/hq/commission-rules')).body.today;
  });

  it('checks the rules before saving them', async () => {
    expect((await lorenzo.post('/api/hq/commission-rules', ruleBody({ value: 10001 }))).status).toBe(400);
    expect((await lorenzo.post('/api/hq/commission-rules', ruleBody({ products: 'item' }))).status).toBe(400);
    expect((await lorenzo.post('/api/hq/commission-rules', ruleBody({ validFrom: '2026-06-01', validTo: '2026-05-01' }))).status).toBe(400);
    expect((await lorenzo.post('/api/hq/commission-rules', ruleBody({ name: 'x' }))).status).toBe(400);
  });

  it('estimates commissions from the network agreement, and a facility agreement takes precedence', async () => {
    await createRule('network', { name: 'Rete 10%' });
    // 1000 € VAT included → 961.54 € net → 96.15 € per hearing aid.
    const a1 = await ofContract(sale.a1.number);
    expect(a1).toHaveLength(1);
    expect(a1[0]).toMatchObject({ status: 'pending', units: 2, amountCents: 2 * 9615, number: null });
    expect((await ofContract(sale.a2.number))[0]).toMatchObject({ status: 'estimated', units: 1, amountCents: 28846 });
    expect((await ofContract(sale.b1.number))[0]).toMatchObject({ status: 'pending', amountCents: 2 * 28846 });

    // What a facility agreement would do, before saving it.
    const shopRule = ruleBody({ name: 'Accordi: 150 € ad apparecchio', kind: 'fixed', value: 15000, locationId: shopB });
    const preview = (await lorenzo.post('/api/hq/commission-rules/preview', { rule: shopRule })).body;
    expect(preview).toMatchObject({ contracts: 1, estimateDeltaCents: 30000 - 2 * 28846, accrueNow: 0 });
    await createRule('shopB', shopRule);
    const b1 = await ofContract(sale.b1.number);
    expect(b1).toHaveLength(1);
    expect(b1[0]).toMatchObject({ status: 'pending', amountCents: 30000, rule: { name: 'Accordi: 150 € ad apparecchio' } });
    // The facility reads its agreement.
    const agreement = (await bruno.get('/api/centre/commissions')).body.agreement;
    expect(agreement.find((a: { name: string }) => a.name === 'Accordi: 150 € ad apparecchio')).toMatchObject({ own: true, kind: 'fixed', value: 15000 });
    // The rules that apply to a catalogue item.
    const forDiva = (await lorenzo.get(`/api/hq/commission-rules?itemId=${item.diva}`)).body.items.map((r: { name: string }) => r.name);
    expect(forDiva).toEqual(expect.arrayContaining(['Rete 10%', 'Accordi: 150 € ad apparecchio']));
    expect((await lorenzo.get(`/api/hq/commission-rules?itemId=${item.dome}`)).body.items).toEqual([]);
  });

  it('adds a promotion on top, and accrues at once when its condition is the approval', async () => {
    await createRule('promoB', { name: 'Promo lancio', kind: 'fixed', value: 2500, locationId: shopB, promo: true, eligibility: 'approved', validFrom: today, validTo: '2099-12-31' });
    const b1 = await ofContract(sale.b1.number);
    expect(b1.map((x) => [x.rule?.name, x.status, x.amountCents])).toEqual([
      ['Accordi: 150 € ad apparecchio', 'pending', 30000],
      ['Promo lancio', 'accrued', 5000],
    ]);
    expect(b1[1]!.number).toMatch(/^CM-\d{4}-\d{6}$/);
    expect(b1[1]!.accruedOn).toBe(today);
    // A rule applied to contracts already approved: one notice for the facility.
    const n = (await bruno.get('/api/notifications')).body.items;
    expect(n.find((x: { kind: string }) => x.kind === 'commission_accrued_many')).toMatchObject({ params: { count: 1, cents: 5000 } });
  });

  it('accrues and freezes the commission when the facility confirms the delivery', async () => {
    await anna.upload(`/api/centre/reservations/${sale.a1.id}/delivery-documents`, { name: 'receipt.jpg', content: JPG });
    const r = (await anna.get(`/api/centre/reservations/${sale.a1.id}`)).body.reservation;
    const done = await anna.post(`/api/centre/reservations/${sale.a1.id}/delivered`, { lockVersion: r.lockVersion, deliveredOn: today });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const a1 = await ofContract(sale.a1.number);
    expect(a1[0]).toMatchObject({ status: 'accrued', amountCents: 19230, accruedOn: today });
    expect(a1[0]!.number).toMatch(/^CM-/);
    // The manager is told (even though she confirmed it herself); shop staff are not.
    expect((await anna.get('/api/notifications')).body.items.find((x: { kind: string }) => x.kind === 'commission_accrued')).toMatchObject({ params: { number: sale.a1.number, cents: 19230 } });
    expect((await piero.get('/api/notifications')).body.items.some((x: { kind: string }) => x.kind.startsWith('commission_'))).toBe(false);

    // A new rate changes estimates, never what accrued.
    await editRule('network', { name: 'Rete 20%', value: 2000 });
    expect((await ofContract(sale.a1.number))[0]).toMatchObject({ status: 'accrued', amountCents: 19230, rule: { name: 'Rete 10%' } });
    expect((await ofContract(sale.a2.number))[0]).toMatchObject({ status: 'estimated', amountCents: 57692, rule: { name: 'Rete 20%' } });

    // The sales register shows it to the manager and the finance office, not to staff or the contracts office.
    expect((await anna.get('/api/centre/sales')).body.items.find((x: { number: string }) => x.number === sale.a1.number).commissionCents).toBe(19230);
    expect((await piero.get('/api/centre/sales')).body.items.find((x: { number: string }) => x.number === sale.a1.number).commissionCents).toBeNull();
    const finSales = (await lorenzo.get('/api/hq/sales')).body;
    expect(finSales.showCommission).toBe(true);
    expect(finSales.items.find((x: { number: string }) => x.number === sale.a1.number).commissionCents).toBe(19230);
    expect((await federica.get('/api/hq/sales')).body.showCommission).toBe(false);
  });

  it('approves, adjusts and pays, with statements for the facility', async () => {
    const [a1] = await ofContract(sale.a1.number);
    const ok = await lorenzo.post('/api/hq/commissions/approve', { ids: [a1!.id] });
    expect(ok.body).toMatchObject({ approved: 1, cents: 19230 });
    expect((await lorenzo.post('/api/hq/commissions/approve', { ids: [a1!.id] })).status).toBe(422);
    // A manual adjustment, and the facility is told.
    expect((await lorenzo.post('/api/hq/commissions/adjustments', { locationId: shopA, amountCents: 0, reason: 'Nothing at all' })).status).toBe(400);
    expect((await lorenzo.post('/api/hq/commissions/adjustments', { locationId: shopA, amountCents: 5000, reason: 'Bonus formazione', reservationId: sale.b1.id })).status).toBe(400);
    const adj = await lorenzo.post('/api/hq/commissions/adjustments', { locationId: shopA, amountCents: 5000, reason: 'Bonus formazione' });
    expect(adj.status, JSON.stringify(adj.body)).toBe(201);
    expect((await anna.get('/api/notifications')).body.items.some((x: { kind: string }) => x.kind === 'commission_adjusted')).toBe(true);

    // A payment run takes everything approved for the facility.
    const run = await lorenzo.post('/api/hq/commission-payments', { locationId: shopA });
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    expect(run.body.number).toMatch(/^PG-\d{4}-\d{4}$/);
    expect((await lorenzo.post('/api/hq/commission-payments', { locationId: shopA })).status).toBe(422);
    const p = (await lorenzo.get(`/api/hq/commission-payments/${run.body.id}`)).body;
    expect(p.payment).toMatchObject({ status: 'awaiting', totalCents: 24230, count: 2 });
    let mine = (await anna.get('/api/centre/commissions')).body;
    expect(mine.summary).toMatchObject({ awaitingCents: 24230, expectedCents: 57692, paidCents: 0 });
    expect(mine.items.find((x: { contract: { number: string } | null }) => x.contract?.number === sale.a1.number).patient).toMatchObject({ lastName: 'Rossi' });

    expect((await lorenzo.post(`/api/hq/commission-payments/${run.body.id}/paid`, { paidOn: '2099-01-01', reference: 'CRO 1', lockVersion: p.payment.lockVersion })).status).toBe(400);
    const paid = await lorenzo.post(`/api/hq/commission-payments/${run.body.id}/paid`, { paidOn: today, reference: 'CRO 0001234', lockVersion: p.payment.lockVersion });
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect((await anna.get('/api/notifications')).body.items.find((x: { kind: string }) => x.kind === 'commission_paid')).toMatchObject({ params: { cents: 24230 } });
    mine = (await anna.get('/api/centre/commissions')).body;
    expect(mine.summary).toMatchObject({ paidCents: 24230, earnedCents: 24230, adjustmentsCents: 5000 });
    expect(mine.payments[0]).toMatchObject({ number: run.body.number, status: 'paid', reference: 'CRO 0001234' });
    const dash = (await anna.get('/api/centre/dashboard')).body.stats;
    expect(dash).toMatchObject({ commissionsAccrued: 24230, commissionsPaid: 24230, commissionsAwaiting: 0, commissionsExpected: 57692 });

    // Statements: the facility gets its own, never another facility's; head office exports Excel.
    const pdf = await anna.get(`/api/commission-payments/${run.body.id}/statement?lang=it`);
    expect(pdf.status).toBe(200);
    expect(pdf.raw.subarray(0, 4).toString()).toBe('%PDF');
    expect((await bruno.get(`/api/commission-payments/${run.body.id}/statement`)).status).toBe(404);
    expect((await anna.get('/api/centre/commissions/statement?format=pdf&lang=en')).raw.subarray(0, 4).toString()).toBe('%PDF');
    const xlsx = await lorenzo.get(`/api/hq/commissions/export?format=xlsx&locationId=${shopA}`);
    expect(xlsx.status).toBe(200);
    expect(xlsx.raw.subarray(0, 2).toString()).toBe('PK');
  });

  it('reverses a paid commission when the contract is cancelled, and never pays a negative balance', async () => {
    const promo = (await ofContract(sale.b1.number)).find((x) => x.rule?.name === 'Promo lancio')!;
    await lorenzo.post('/api/hq/commissions/approve', { ids: [promo.id] });
    const run = await lorenzo.post('/api/hq/commission-payments', { locationId: shopB });
    const p = (await lorenzo.get(`/api/hq/commission-payments/${run.body.id}`)).body.payment;
    expect((await lorenzo.post(`/api/hq/commission-payments/${run.body.id}/paid`, { paidOn: today, reference: 'CRO 0005678', lockVersion: p.lockVersion })).status).toBe(200);

    expect((await act(sale.b1.id, { action: 'cancel', message: 'Il paziente ha rinunciato' })).status).toBe(200);
    const rows = await ofContract(sale.b1.number);
    expect(rows.map((x) => [x.kind, x.status, x.amountCents]).sort()).toEqual(
      [
        ['adjustment', 'approved', -5000],
        ['commission', 'cancelled', 30000],
        ['commission', 'paid', 5000],
      ].sort(),
    );
    const blockedRun = await lorenzo.post('/api/hq/commission-payments', { locationId: shopB });
    expect(blockedRun.status).toBe(422);
    expect(blockedRun.body.error.details[0].code).toBe('negative_total');
  });

  it('keeps a commission cancelled by head office cancelled, and a used rule cannot be deleted', async () => {
    const [a2] = await ofContract(sale.a2.number);
    expect((await lorenzo.post(`/api/hq/commissions/${a2!.id}/cancel`, { reason: 'Fuori accordo', lockVersion: 0 })).status).toBe(409);
    expect((await lorenzo.post(`/api/hq/commissions/${a2!.id}/cancel`, { reason: 'Fuori accordo', lockVersion: a2!.lockVersion })).body).toEqual({ outcome: 'cancelled' });
    await editRule('network', { name: 'Rete 15%', value: 1500 });
    const after = await ofContract(sale.a2.number);
    expect(after.map((x) => [x.status, x.amountCents])).toEqual([['cancelled', 57692]]);

    const del = await lorenzo.del(`/api/hq/commission-rules/${rule.network!.id}`);
    expect(del.status).toBe(422);
    expect(del.body.error.details[0].code).toBe('rule_in_use');
    await createRule('future', { name: 'Futuro', validFrom: '2099-01-01' });
    expect((await lorenzo.del(`/api/hq/commission-rules/${rule.future!.id}`)).status).toBe(200);

    // Head office's home shows what is waiting.
    const home = (await lorenzo.get('/api/home')).body;
    expect(home.commissions).toMatchObject({ toApprove: expect.any(Number), readyToPay: expect.any(Number) });
    expect((await federica.get('/api/home')).body.commissions).toBeNull();
  });
});
