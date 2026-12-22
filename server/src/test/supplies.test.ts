import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { client, login, setup, type Client, type TestCtx } from './helpers.js';

/**
 * Shops, catalogue, shop stock and materials requests, end to end:
 * a shop asks, head office approves or reduces, the warehouse ships in parts, the shop confirms,
 * and a missing unit stays open until head office deals with it (brief sections 6 and 7).
 */
describe('shops and materials requests', () => {
  let t: TestCtx;
  let admin: Client;
  let approver: Client;
  let warehouse: Client;
  let shopUser: Client;
  let shopId: string;
  let otherShopId: string;
  let paperId: string;
  let mouseId: string;
  let batteriesId: string;
  let requestId: string;

  beforeAll(async () => {
    t = await setup({ DEMO_MODE: 'false' });
    admin = await login(t.app, 'admin');
    approver = await login(t.app, 'giulia');
    warehouse = await login(t.app, 'paolo');
  });
  afterAll(async () => t.close());

  it('registers shops with a permanent code and the region from the province', async () => {
    const res = await admin.post('/api/locations', { name: 'Centro Acustico Vomero', town: 'Napoli', province: 'na', postcode: '80129', addressLine: 'Via Scarlatti 1', phone: '', email: '' });
    expect(res.status).toBe(200);
    expect(res.body.code).toMatch(/^NEG-\d{3}$/);
    expect(res.body.status).toBe('onboarding');
    expect(res.body.regionId).toBeTruthy();
    shopId = res.body.id;
    const dup = await admin.post('/api/locations', { name: 'centro acustico vomero', town: 'napoli' });
    expect(dup.status).toBe(400);
    const other = await admin.post('/api/locations', { name: 'Ottica Roma Centro', town: 'Roma', province: 'RM' });
    otherShopId = other.body.id;
    const list = await admin.get('/api/locations');
    // The demo facility (Phase 2) is there too.
    expect(list.body.items.filter((l: { id: string }) => l.id === shopId || l.id === otherShopId)).toHaveLength(2);
    // Deal managers have nothing to do with shops.
    expect((await (await login(t.app, 'marco')).get('/api/locations')).status).toBe(403);
  });

  it('keeps a catalogue of materials and products, with warehouse stock', async () => {
    const paper = await admin.post('/api/items', { name: 'Carta A4', kind: 'supply', category: 'stationery', unit: 'risma', initialStock: 4 });
    expect(paper.status).toBe(200);
    expect(paper.body.code).toMatch(/^ART-\d{4}$/);
    paperId = paper.body.id;
    mouseId = (await admin.post('/api/items', { name: 'Mouse', kind: 'supply', category: 'it_equipment', salePriceCents: 999 })).body.id;
    batteriesId = (await admin.post('/api/items', { name: 'Batterie 312', kind: 'product', category: 'batteries', unit: 'conf', salePriceCents: 650, code: 'BAT-312' })).body.id;
    const dupCode = await admin.post('/api/items', { name: 'Altro', kind: 'product', code: 'bat-312' });
    expect(dupCode.status).toBe(400);
    const restock = await warehouse.post(`/api/items/${mouseId}/stock`, { mode: 'add', quantity: 10, reason: 'Fornitore' });
    expect(restock.body.warehouseStock).toBe(10);
    // The demo seed already carries part of the Listino Otofarma 2026 (12 products) for the reservations demo, and every
    // installation has the two ODIENS offer hearing aids of the contract form.
    const items = await admin.get('/api/items');
    const mouse = items.body.items.find((i: { id: string }) => i.id === mouseId);
    expect(mouse.salePriceCents).toBeNull(); // materials have no selling price
    expect(items.body.totals).toMatchObject({ active: 17, products: 15, supplies: 2 });
    // Warehouse staff can keep stock but not edit the catalogue.
    expect((await warehouse.patch(`/api/items/${mouseId}`, { name: 'Mouse USB' })).status).toBe(403);
    // Stock never goes below zero.
    expect((await warehouse.post(`/api/items/${paperId}/stock`, { mode: 'remove', quantity: 9 })).status).toBe(422);
  });

  it('creates a shop account with a password, without any invitation link', async () => {
    const res = await admin.post('/api/admin/users', {
      name: 'Lucia Esposito',
      email: 'lucia.vomero@demo.otofarma.test',
      password: 'NegozioVomero2027',
      assignment: { role: 'centre_manager', scopeKind: 'location', scopeId: shopId },
    });
    expect(res.status).toBe(200);
    const again = await admin.post('/api/admin/users', { name: 'X', email: 'LUCIA.vomero@demo.otofarma.test', password: 'NegozioVomero2027', role: 'centre_staff', scopeKind: 'location', scopeId: shopId });
    expect(again.status).toBe(400);
    shopUser = await login(t.app, 'lucia.vomero', 'NegozioVomero2027');
    const ctx = await shopUser.get('/api/centre/context');
    expect(ctx.body.active.id).toBe(shopId);
    expect(ctx.body.role).toBe('centre_manager');
    // Shop staff never reach head-office lists.
    expect((await shopUser.get('/api/supply-requests')).status).toBe(403);
    expect((await shopUser.get('/api/locations')).status).toBe(403);
    expect((await shopUser.get('/api/deals')).status).toBe(403);
  });

  it('shows the shop its selling list with prices', async () => {
    const res = await shopUser.get('/api/centre/catalogue?kind=product');
    expect(res.body.items).toHaveLength(15);
    expect(res.body.items.filter((i: { code: string }) => i.code.startsWith('ODIENS-'))).toHaveLength(2);
    const bat = res.body.items.find((i: { name: string }) => i.name === 'Batterie 312');
    expect(bat).toMatchObject({ salePriceCents: 650, availability: 'available' });
    expect(bat.warehouseStock).toBeUndefined();
    expect(res.body.items.find((i: { name: string }) => i.name === 'Otofarma DIVA 2 RIC')).toMatchObject({ brand: 'Otofarma', model: 'DIVA 2 RIC', vatRate: 4 });
  });

  it('lets the shop ask for materials and notifies head office', async () => {
    const bad = await shopUser.post('/api/centre/requests', { lines: [{ itemId: paperId, quantity: 1 }, { itemId: paperId, quantity: 2 }] });
    expect(bad.status).toBe(400);
    const res = await shopUser.post('/api/centre/requests', {
      priority: 'urgent',
      note: 'Stampante guasta',
      lines: [
        { itemId: paperId, quantity: 5 },
        { itemId: mouseId, quantity: 2 },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.number).toMatch(/^RM-\d{4}$/);
    expect(res.body.status).toBe('submitted');
    requestId = res.body.id;
    const notes = await approver.get('/api/notifications');
    expect(notes.body.items.some((n: { kind: string }) => n.kind === 'supply_new')).toBe(true);
    const queue = await approver.get('/api/supply-requests?status=todo');
    expect(queue.body.items.map((r: { id: string }) => r.id)).toContain(requestId);
    expect(queue.body.items[0].priority).toBe('urgent');
  });

  it('approves, reduces or declines each line, with a reason when reducing', async () => {
    const detail = await approver.get(`/api/supply-requests/${requestId}`);
    expect(detail.body.can.decide).toBe(true);
    const [paperLine, mouseLine] = detail.body.lines;
    expect(paperLine.available).toBe(4);
    const noReason = await approver.post(`/api/supply-requests/${requestId}/decision`, {
      lines: [
        { lineId: paperLine.id, qtyApproved: 5 },
        { lineId: mouseLine.id, qtyApproved: 1 },
      ],
    });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.fields['lines.1.reason']).toBeTruthy();
    const ok = await approver.post(`/api/supply-requests/${requestId}/decision`, {
      lines: [
        { lineId: paperLine.id, qtyApproved: 5 },
        { lineId: mouseLine.id, qtyApproved: 1, reason: 'Uno basta' },
      ],
      note: 'Ok',
    });
    expect(ok.body.status).toBe('approved');
    expect((await approver.post(`/api/supply-requests/${requestId}/decision`, { lines: [{ lineId: paperLine.id, qtyApproved: 1 }] })).status).toBe(409);
    // Approved quantities are reserved against the warehouse.
    const after = await approver.get(`/api/supply-requests/${requestId}`);
    expect(after.body.lines[0]).toMatchObject({ qtyApproved: 5, reserved: 5, available: -1, toShip: 5 });
    // The shop sees the decision and the reason, but not warehouse figures.
    const shopView = await shopUser.get(`/api/supply-requests/${requestId}`);
    expect(shopView.body.lines[1]).toMatchObject({ qtyApproved: 1, decisionReason: 'Uno basta' });
    expect(shopView.body.lines[1].available).toBeUndefined();
    expect(shopView.body.viewer).toBe('centre');
  });

  it('ships in parts, never more than approved or than the warehouse holds', async () => {
    const d = (await warehouse.get(`/api/supply-requests/${requestId}`)).body;
    const [paperLine, mouseLine] = d.lines;
    const tooMany = await warehouse.post(`/api/supply-requests/${requestId}/shipments`, { lines: [{ lineId: mouseLine.id, quantity: 2 }] });
    expect(tooMany.status).toBe(400);
    const noStock = await warehouse.post(`/api/supply-requests/${requestId}/shipments`, { lines: [{ lineId: paperLine.id, quantity: 5 }] });
    expect(noStock.status).toBe(422);
    const first = await warehouse.post(
      `/api/supply-requests/${requestId}/shipments`,
      { lines: [{ lineId: paperLine.id, quantity: 3 }, { lineId: mouseLine.id, quantity: 1 }], carrier: 'BRT', ddtNumber: 'DDT 12/2027' },
      { 'idempotency-key': 'ship-1' },
    );
    expect(first.status).toBe(201);
    expect(first.body.number).toMatch(/^SP-\d{4}$/);
    expect(first.body.requestStatus).toBe('in_delivery');
    const replay = await warehouse.post(`/api/supply-requests/${requestId}/shipments`, { lines: [{ lineId: paperLine.id, quantity: 3 }] }, { 'idempotency-key': 'ship-1' });
    expect(replay.body.id).toBe(first.body.id);
    const items = (await admin.get('/api/items')).body.items;
    expect(items.find((i: { id: string }) => i.id === paperId).warehouseStock).toBe(1);
    expect(items.find((i: { id: string }) => i.id === mouseId).warehouseStock).toBe(9);
    // The approver cannot ship, the warehouse cannot approve.
    expect((await approver.post(`/api/supply-requests/${requestId}/shipments`, { lines: [{ lineId: paperLine.id, quantity: 1 }] })).status).toBe(403);
  });

  it('lets the shop confirm what arrived; repeating it changes nothing', async () => {
    const d = (await shopUser.get(`/api/supply-requests/${requestId}`)).body;
    expect(d.can.receive).toBe(true);
    const shp = d.shipments[0];
    const body = { lines: shp.lines.map((l: { id: string; quantity: number }) => ({ shipmentLineId: l.id, qtyAccepted: l.quantity })) };
    const r1 = await shopUser.post(`/api/shipments/${shp.id}/receipt`, body, { 'idempotency-key': 'rcv-1' });
    expect(r1.status).toBe(200);
    expect(r1.body.short).toBe(0);
    const r2 = await shopUser.post(`/api/shipments/${shp.id}/receipt`, body, { 'idempotency-key': 'rcv-1' });
    expect(r2.body).toEqual(r1.body);
    expect((await shopUser.post(`/api/shipments/${shp.id}/receipt`, body)).status).toBe(409);
    const stock = (await shopUser.get('/api/centre/stock')).body.items;
    expect(stock.find((i: { itemId: string }) => i.itemId === paperId).quantity).toBe(3);
    expect(stock.find((i: { itemId: string }) => i.itemId === mouseId).quantity).toBe(1);
    const after = (await shopUser.get(`/api/supply-requests/${requestId}`)).body;
    expect(after.status).toBe('in_delivery'); // two packs of paper still to come
  });

  it('keeps missing units open until head office sends them again or writes them off', async () => {
    await warehouse.post(`/api/items/${paperId}/stock`, { mode: 'add', quantity: 5 });
    const d = (await warehouse.get(`/api/supply-requests/${requestId}`)).body;
    await warehouse.post(`/api/supply-requests/${requestId}/shipments`, { lines: [{ lineId: d.lines[0].id, quantity: 2 }] });
    const s = (await shopUser.get(`/api/supply-requests/${requestId}`)).body;
    const second = s.shipments.find((x: { status: string }) => x.status === 'in_transit');
    const rcv = await shopUser.post(`/api/shipments/${second.id}/receipt`, { lines: [{ shipmentLineId: second.lines[0].id, qtyAccepted: 1 }], note: 'Una risma bagnata' });
    expect(rcv.body.short).toBe(1);
    expect(rcv.body.requestStatus).toBe('in_delivery');
    const issues = await approver.get('/api/supply-requests?status=issues');
    expect(issues.body.items.map((r: { id: string }) => r.id)).toContain(requestId);
    const lineId = s.lines[0].id;
    expect((await approver.post(`/api/supply-requests/${requestId}/lines/${lineId}/issue`, { action: 'write_off' })).status).toBe(400);
    const wo = await approver.post(`/api/supply-requests/${requestId}/lines/${lineId}/issue`, { action: 'write_off', note: 'Danneggiata dal corriere' });
    expect(wo.body.status).toBe('delivered');
    const ledger = await admin.get(`/api/items/${paperId}/movements`);
    expect(ledger.body.movements.map((m: { kind: string }) => m.kind)).toEqual(expect.arrayContaining(['restock', 'dispatch', 'receipt']));
  });

  it('keeps internal notes away from the shop', async () => {
    await approver.post(`/api/supply-requests/${requestId}/comments`, { body: 'Corriere da cambiare', internal: true });
    await approver.post(`/api/supply-requests/${requestId}/comments`, { body: 'Tutto consegnato', internal: false });
    await shopUser.post(`/api/supply-requests/${requestId}/comments`, { body: 'Grazie!', internal: true });
    const shop = (await shopUser.get(`/api/supply-requests/${requestId}`)).body.events.filter((e: { kind: string }) => e.kind === 'comment');
    expect(shop.map((e: { body: string }) => e.body)).toEqual(['Tutto consegnato', 'Grazie!']);
    const hq = (await approver.get(`/api/supply-requests/${requestId}`)).body.events.filter((e: { kind: string }) => e.kind === 'comment');
    expect(hq).toHaveLength(3);
  });

  it('keeps each shop to its own requests and stock', async () => {
    const theirs = await admin.post('/api/supply-requests', { locationId: otherShopId, lines: [{ itemId: batteriesId, quantity: 3 }], approve: true });
    expect(theirs.body.status).toBe('approved');
    expect((await shopUser.get(`/api/supply-requests/${theirs.body.id}`)).status).toBe(404);
    expect((await shopUser.put(`/api/locations/${otherShopId}/stock/${paperId}`, { quantity: 4 })).status).toBe(404);
    const mine = (await shopUser.get('/api/centre/requests')).body.items;
    expect(mine.map((r: { id: string }) => r.id)).toEqual([requestId]);
    // The shop records its own counts (for example after selling).
    const count = await shopUser.put(`/api/centre/stock/${mouseId}`, { quantity: 0, reason: 'Venduto' });
    expect(count.body.quantity).toBe(0);
  });

  it('lets the shop cancel only before head office decides', async () => {
    const r = await shopUser.post('/api/centre/requests', { lines: [{ itemId: mouseId, quantity: 1 }] });
    expect((await shopUser.post(`/api/supply-requests/${r.body.id}/cancel`, { reason: 'Non serve più' })).status).toBe(200);
    const approvedOther = (await admin.get('/api/supply-requests?status=approved')).body.items[0];
    expect((await shopUser.post(`/api/supply-requests/${approvedOther.id}/cancel`, { reason: 'x y z' })).status).toBe(404);
  });

  it('stops a suspended shop from ordering, and only head office changes the status', async () => {
    const loc = (await admin.get(`/api/locations/${shopId}`)).body;
    expect(loc.people).toHaveLength(1);
    const s = await admin.patch(`/api/locations/${shopId}`, { status: 'suspended', statusReason: 'Lavori', lockVersion: loc.lockVersion });
    expect(s.body.status).toBe('suspended');
    expect((await admin.patch(`/api/locations/${shopId}`, { name: 'Altro', lockVersion: loc.lockVersion })).status).toBe(409);
    expect((await shopUser.post('/api/centre/requests', { lines: [{ itemId: mouseId, quantity: 1 }] })).status).toBe(422);
    expect((await shopUser.patch(`/api/locations/${shopId}`, { status: 'active' })).status).toBe(404);
  });

  it('adds a starter catalogue once and exports the selling list', async () => {
    const first = await admin.post('/api/items/starter', { kinds: ['supply', 'product'], locale: 'it' });
    expect(first.body.added).toBeGreaterThan(15);
    const second = await admin.post('/api/items/starter', { kinds: ['supply', 'product'], locale: 'it' });
    expect(second.body.added).toBe(0);
    const csv = await admin.get('/api/items/export.csv?kind=product');
    expect(csv.status).toBe(200);
    expect(String(csv.headers['content-type'])).toContain('text/csv');
    expect(csv.raw.toString('utf8')).toContain('Batterie 312;Prodotto in vendita');
  });

  it('lets an administrator set a new password; the old one stops working', async () => {
    const users = (await admin.get('/api/admin/users')).body;
    const lucia = users.find((u: { email: string }) => u.email === 'lucia.vomero@demo.otofarma.test');
    expect((await admin.post(`/api/admin/users/${lucia.id}/password`, { password: 'corta' })).status).toBe(400);
    expect((await admin.post(`/api/admin/users/${lucia.id}/password`, { password: 'NuovaPassword2027' })).status).toBe(200);
    // Her open session ends.
    expect((await shopUser.get('/api/centre/context')).status).toBe(401);
    await expect(login(t.app, 'lucia.vomero', 'NegozioVomero2027')).rejects.toThrow();
    const back = await login(t.app, 'lucia.vomero', 'NuovaPassword2027');
    expect((await back.get('/api/centre/context')).status).toBe(200);
  });

  it('gives someone everything at head office with one choice', async () => {
    const res = await admin.post('/api/admin/users', { name: 'Direzione', email: 'direzione@demo.otofarma.test', password: 'Direzione2027!', preset: 'full' });
    expect(res.status).toBe(200);
    const d = await login(t.app, 'direzione', 'Direzione2027!');
    const s = (await d.get('/api/auth/session')).body;
    // One role, Owner, covering every head-office module (including those added later).
    expect(s.roles).toEqual(['owner']);
    expect((await d.get('/api/deals')).status).toBe(200);
    expect((await d.get('/api/supply-requests')).status).toBe(200);
    for (const path of ['/api/hq/commissions', '/api/hq/sales', '/api/hq/reservations', '/api/admin/users', '/api/approvals']) expect((await d.get(path)).status, path).toBe(200);
    void client;
  });
});

describe('selling list: photos, product line, type and VAT', () => {
  let t: TestCtx;
  let admin: Client;
  beforeAll(async () => {
    t = await setup({ DEMO_MODE: 'false' });
    admin = await login(t.app, 'admin');
  });
  afterAll(async () => t.close());

  // A real 1×1 PNG: photos are recognised from their bytes, not from the file name.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

  it('stores VAT, line and hearing-aid type, and keeps them only where they make sense', async () => {
    const aid = await admin.post('/api/items', { name: 'Otofarma DIVA 2 RIC', kind: 'product', category: 'hearing_aids', salePriceCents: 85000, vatIncluded: false, vatRate: 4, line: 'DIVA 2', formFactor: 'ric' });
    expect(aid.status).toBe(200);
    expect(aid.body).toMatchObject({ vatIncluded: false, vatRate: 4, line: 'DIVA 2', formFactor: 'ric', imageUrl: null });
    const inclusive = await admin.patch(`/api/items/${aid.body.id}`, { vatIncluded: true, vatRate: 22 });
    expect(inclusive.body).toMatchObject({ vatIncluded: true, vatRate: null }); // "VAT included" carries no separate rate
    const paper = await admin.post('/api/items', { name: 'Carta A4', kind: 'supply', vatIncluded: true, formFactor: 'cic', line: 'Cancelleria' });
    expect(paper.body).toMatchObject({ vatIncluded: null, formFactor: null, line: 'Cancelleria' });
    expect((await admin.post('/api/items', { name: 'X', kind: 'product', vatRate: 7 })).status).toBe(400);
    expect((await admin.post('/api/items', { name: 'Y', kind: 'product', formFactor: 'helmet' })).status).toBe(400);
  });

  it('shows a shipped picture, lets head office upload its own photo and remove it', async () => {
    const id = (await admin.get('/api/items?kind=product')).body.items[0].id as string;
    await t.handle.db.execute(sql`update items set image_path = '/catalogo/diva-2-ric.webp' where id = ${id}`);
    expect((await admin.get('/api/items?kind=product')).body.items[0].imageUrl).toBe('/catalogo/diva-2-ric.webp');

    const up = await admin.upload(`/api/items/${id}/image`, { name: 'foto.png', content: png }, {}, 'PUT');
    expect(up.status).toBe(200);
    expect(up.body.imageUrl).toMatch(new RegExp(`^/api/items/${id}/image\\?v=\\d+$`));
    const listed = (await admin.get('/api/items?kind=product')).body.items[0].imageUrl;
    expect(listed).toBe(up.body.imageUrl); // the uploaded photo wins over the shipped one
    const img = await admin.get(up.body.imageUrl);
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.raw.equals(png)).toBe(true);
    expect((await client(t.app).get(up.body.imageUrl)).status).toBe(401);

    const notImage = await admin.upload(`/api/items/${id}/image`, { name: 'x.png', content: Buffer.from('not an image') }, {}, 'PUT');
    expect(notImage.status).toBe(400);
    expect((await (await login(t.app, 'marco')).upload(`/api/items/${id}/image`, { name: 'foto.png', content: png }, {}, 'PUT')).status).toBe(403);

    expect((await admin.del(`/api/items/${id}/image`)).body.imageUrl).toBeNull();
    expect((await admin.get('/api/items?kind=product')).body.items[0].imageUrl).toBeNull();
  });
});
