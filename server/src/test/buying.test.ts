import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, type Client, type TestCtx, setup } from './helpers.js';

/** "Shops I'm buying": the simple view of the acquisitions, driven through the deal rules. */
describe('buying', () => {
  let t: TestCtx;
  let admin: Client;
  let owner: Client;
  let id: string;
  const due = () => new Date(Date.now() + 3 * 86400_000).toISOString();
  async function one(name: string, view = 'all') {
    return ((await owner.get(`/api/buying?view=${view}`)).body.items as { id: string; name: string; status: string; step: string; next: string | null; lockVersion: number; can: Record<string, boolean>; contact: { name: string; phone: string } | null; lastNote: { body: string } | null; nextActionText: string; flags: Record<string, boolean> }[]).find((i) => i.name === name)!;
  }

  beforeAll(async () => {
    t = await setup({ DEMO_MODE: 'false' });
    admin = await login(t.app, 'admin');
    await admin.post('/api/admin/users', { name: 'Titolare Acquisti', email: 'acquisti@demo.otofarma.test', password: 'Acquisti2027!xyz', preset: 'full' });
    owner = await login(t.app, 'acquisti', 'Acquisti2027!xyz');
  });
  afterAll(async () => t.close());

  it('adds a shop with the essentials and shows it at the first step', async () => {
    const r = await owner.post('/api/deals', { name: 'Farmacia Semplice', businessType: 'pharmacy', town: 'Caserta', province: 'CE', ownerContact: { name: 'Lucia Bianchi', phone: '+39 333 1234567', email: null }, nextActionText: 'Chiamare il titolare', nextActionDue: due(), sites: [] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    id = r.body.deal.id;
    const list = (await owner.get('/api/buying')).body;
    expect(list.canCreate).toBe(true);
    const shop = await one('Farmacia Semplice');
    expect(shop).toMatchObject({ status: 'new', step: 'registration', next: 'evaluation', contact: { name: 'Lucia Bianchi', phone: '+39 333 1234567' }, nextActionText: 'Chiamare il titolare' });
    expect(shop.can).toMatchObject({ move: true, pause: true, close: true, note: true, complete: true });
    expect(list.counts.byStep.registration).toBeGreaterThanOrEqual(1);
  });

  it('moves one step at a time, keeps notes and the next to-do', async () => {
    for (const target of ['evaluation', 'contacted', 'negotiation', 'mandate_sent']) {
      const s = await one('Farmacia Semplice');
      expect(s.next).toBe(target);
      const r = await owner.post(`/api/deals/${id}/status`, { lockVersion: s.lockVersion, status: target });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    expect(await one('Farmacia Semplice')).toMatchObject({ step: 'mandate', next: 'mandate_completed' });
    expect((await owner.post(`/api/deals/${id}/activities`, { kind: 'call', body: 'Il titolare ha ricevuto il mandato' })).status).toBe(201);
    expect((await one('Farmacia Semplice')).lastNote).toMatchObject({ body: 'Il titolare ha ricevuto il mandato' });
    expect((await owner.get('/api/buying?q=Lucia')).body.items.map((i: { name: string }) => i.name)).toContain('Farmacia Semplice');
  });

  it('pauses, resumes and completes, moving between the views', async () => {
    let s = await one('Farmacia Semplice');
    const me = (await owner.get('/api/auth/session')).body.user.id;
    expect((await owner.post(`/api/deals/${id}/status`, { lockVersion: s.lockVersion, status: 'suspended', reason: 'Il titolare è in ferie', reviewOwnerId: me, reviewOn: due().slice(0, 10) })).status).toBe(200);
    expect(await one('Farmacia Semplice', 'paused')).toBeTruthy();
    expect(await one('Farmacia Semplice', 'active')).toBeUndefined();
    s = await one('Farmacia Semplice', 'paused');
    expect(s.can.resume).toBe(true);
    expect((await owner.post(`/api/deals/${id}/status`, { lockVersion: s.lockVersion, status: 'mandate_sent', note: 'Il titolare è rientrato' })).status).toBe(200);
    s = await one('Farmacia Semplice', 'active');
    const r = await owner.post(`/api/deals/${id}/status`, { lockVersion: s.lockVersion, status: 'acquisition_completed', decidedOn: new Date().toISOString().slice(0, 10) });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const done = (await owner.get('/api/buying?view=done')).body;
    expect(done.items.find((i: { name: string }) => i.name === 'Farmacia Semplice')).toMatchObject({ step: 'welcome', next: null });
    expect(done.counts.doneThisYear).toBeGreaterThanOrEqual(1);
  });

  it('shows nothing to people who cannot see deals', async () => {
    await admin.post('/api/admin/users', { name: 'Solo Magazzino', email: 'mag@demo.otofarma.test', password: 'Magazzino2027!x', assignment: { role: 'warehouse', scopeKind: 'all' } });
    const w = await login(t.app, 'mag', 'Magazzino2027!x');
    expect((await w.get('/api/buying')).status).toBe(403);
  });
});
