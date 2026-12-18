import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, type Client, type TestCtx, setup } from './helpers.js';

/**
 * Shop view: the Owner opens any shop and works there exactly as its manager does (Miko, December 2026), for this
 * session only, with everything recorded under the Owner's name and nothing stored as a role.
 */
describe('owner shop view', () => {
  let t: TestCtx;
  let miko: Client;
  let anna: Client;
  let shopId: string;
  beforeAll(async () => {
    t = await setup();
    miko = await login(t.app, 'miko');
    anna = await login(t.app, 'anna');
    shopId = (await anna.get('/api/centre/context')).body.active.id;
  });
  afterAll(async () => t.close());

  it('is only for the Owner, who sees every open shop to choose from', async () => {
    expect((await miko.get('/api/centre/context')).status).toBe(403);
    expect((await anna.get('/api/shop-view/shops')).status).toBe(403);
    expect((await anna.post('/api/shop-view', { locationId: shopId })).status).toBe(403);
    const list = await miko.get('/api/shop-view/shops');
    expect(list.status).toBe(200);
    expect(list.body.current).toBeNull();
    const shop = list.body.items.find((l: { id: string }) => l.id === shopId);
    expect(shop).toMatchObject({ status: expect.any(String), patients: expect.any(Number), hearingTests: expect.any(Number), eyeTests: expect.any(Number) });
    expect(list.body.items.every((l: { status: string }) => l.status !== 'closed')).toBe(true);
    expect((await miko.get('/api/shop-view/shops?q=zzzz-no-shop')).body.items).toEqual([]);
  });

  it('lets the Owner work in the shop exactly like its manager, recorded under the Owner', async () => {
    expect((await miko.post('/api/shop-view', { locationId: shopId })).status).toBe(200);
    const s = (await miko.get('/api/auth/session')).body;
    expect(s.roles).toEqual(['owner']); // still just Owner
    expect(s.shopView).toMatchObject({ id: shopId, name: expect.any(String) });
    expect(s.panels).toEqual({ hq: true, centre: true });
    expect(s.permissions).toEqual(expect.arrayContaining(['screening.run', 'patient.manage', 'reservation.manage', 'commission.view', 'deal.close']));
    const ctx = (await miko.get('/api/centre/context')).body;
    expect(ctx.active.id).toBe(shopId);
    expect(ctx.shopView).toBe(true);
    // The same lists as the shop manager.
    const mine = (await miko.get('/api/centre/patients')).body;
    const theirs = (await anna.get('/api/centre/patients')).body;
    expect(mine).toEqual(theirs);
    for (const path of ['/api/centre/home', '/api/centre/dashboard', '/api/centre/vision', '/api/centre/reservations', '/api/centre/sales', '/api/centre/commissions'])
      expect((await miko.get(path)).status, path).toBe(200);
    // A real action: registered under Miko's name, in this shop.
    const p = await miko.post('/api/centre/patients', { firstName: 'Prova', lastName: 'Titolare', phone: '+39 333 000 1122', age: 66, consent: { privacy: true, health: true } });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    const seen = (await anna.get('/api/centre/patients?q=Titolare')).body;
    expect(JSON.stringify(seen)).toContain('Titolare');
    // Head office is unchanged while in shop view.
    for (const path of ['/api/deals', '/api/hq/reservations', '/api/admin/users']) expect((await miko.get(path)).status, path).toBe(200);
    // Nothing is stored as a role: the people list still shows Miko as Owner only.
    const people = (await miko.get('/api/admin/users')).body as { email: string; assignments: { role: string; revokedAt: string | null }[] }[];
    expect(people.find((u) => u.email.startsWith('miko'))!.assignments.filter((a) => !a.revokedAt).map((a) => a.role)).toEqual(['owner']);
    const audit = (await miko.get('/api/admin/audit?limit=50')).body;
    const actions = (Array.isArray(audit) ? audit : audit.items).map((e: { action: string }) => e.action);
    expect(actions).toContain('shop_view.opened');
  });

  it('goes back to head office only, and ends when the person is no longer Owner', async () => {
    expect((await miko.del('/api/shop-view')).status).toBe(200);
    expect((await miko.get('/api/centre/context')).status).toBe(403);
    expect((await miko.get('/api/auth/session')).body.shopView).toBeNull();

    // A second Owner opens a shop, then loses Owner: the shop view stops on the next request.
    const u = (await miko.post('/api/admin/users', { name: 'Altro Titolare', email: 'altro@demo.otofarma.test', password: 'AltroTitolare2027!', preset: 'full' })).body;
    const other = await login(t.app, 'altro', 'AltroTitolare2027!');
    expect((await other.post('/api/shop-view', { locationId: shopId })).status).toBe(200);
    expect((await other.get('/api/centre/context')).status).toBe(200);
    const own = ((await miko.get('/api/admin/users')).body as { id: string; assignments: { id: string; role: string; revokedAt: string | null }[] }[])
      .find((x) => x.id === u.id)!
      .assignments.find((a) => a.role === 'owner' && !a.revokedAt)!;
    expect((await miko.del(`/api/admin/assignments/${own.id}`)).status).toBe(200);
    expect((await other.get('/api/centre/context')).status).toBe(403);
    expect((await other.get('/api/centre/patients')).status).toBe(403);
  });
});
