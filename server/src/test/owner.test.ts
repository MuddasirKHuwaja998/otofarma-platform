import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OWNER_PERMISSIONS, FACILITY_ONLY_PERMISSIONS, PERMISSIONS } from '@oto/shared';
import { login, type Client, type TestCtx, setup } from './helpers.js';

/**
 * The Owner role: everything at head office in one role, with every future module included by itself, so the
 * people who run the platform never miss a page because a role was not added (Miko, December 2026).
 */
describe('owner', () => {
  let t: TestCtx;
  let admin: Client;
  beforeAll(async () => {
    t = await setup({ DEMO_MODE: 'false' });
    admin = await login(t.app, 'admin');
  });
  afterAll(async () => t.close());

  it('covers every head-office permission, computed from the full list', () => {
    expect(OWNER_PERMISSIONS.length).toBe(PERMISSIONS.length - FACILITY_ONLY_PERMISSIONS.length);
    expect(OWNER_PERMISSIONS).toEqual(expect.arrayContaining(['deal.close', 'offer.approve', 'clinical.manage', 'reservation.review', 'commission.manage', 'users.manage', 'settings.manage']));
  });

  it('is given network-wide in one click and opens every head-office area', async () => {
    const u = (await admin.post('/api/admin/users', { name: 'Socio Proprietario', email: 'socio@demo.otofarma.test', password: 'Proprietario2027!x', assignment: { role: 'deal_manager', scopeKind: 'all' } })).body;
    expect((await admin.post(`/api/admin/users/${u.id}/assignments`, { role: 'owner', scopeKind: 'region', scopeId: '00000000-0000-4000-8000-000000000000' })).status).toBe(400);
    const made = await admin.post(`/api/admin/users/${u.id}/assignments`, { role: 'owner', scopeKind: 'all' });
    expect(made.status).toBe(200);
    // Owner replaces the other roles: one clear access, nothing to remove by hand.
    expect(made.body.replaced).toEqual(['deal_manager']);
    expect((await admin.post(`/api/admin/users/${u.id}/assignments`, { role: 'hq_finance', scopeKind: 'all' })).status).toBe(400);
    const owner = await login(t.app, 'socio', 'Proprietario2027!x');
    const s = (await owner.get('/api/auth/session')).body;
    expect(s.roles).toEqual(['owner']);
    expect(s.owner).toBe(true);
    expect(s.permissions).toEqual(expect.arrayContaining([...OWNER_PERMISSIONS]));
    for (const path of ['/api/deals', '/api/approvals', '/api/hq/reservations', '/api/hq/sales', '/api/hq/deliveries', '/api/hq/commissions', '/api/hq/commission-rules', '/api/admin/users', '/api/admin/audit', '/api/supply-requests'])
      expect((await owner.get(path)).status, path).toBe(200);
    // An Owner can approve offers: they appear among the people head office can designate as approver.
    const people = (await owner.get('/api/meta')).body.people as { name: string; roles: string[] }[];
    expect(people.find((p) => p.name === 'Socio Proprietario')!.roles).toContain('owner');
  });

  it('turns a "full access" invitation into Owner, and nobody removes their own last Owner access', async () => {
    const inv = await admin.post('/api/admin/invitations', { name: 'Nuovo Titolare', email: 'titolare@demo.otofarma.test', preset: 'full' });
    expect(inv.status, JSON.stringify(inv.body)).toBe(200);
    const token = String(inv.body.link).split('/invite/')[1]!;
    const accepted = await t.app.inject({ method: 'POST', url: '/api/auth/accept-invite', headers: { 'content-type': 'application/json', 'x-requested-with': 'oto' }, payload: JSON.stringify({ token, password: 'Titolare2027!xyz' }) });
    expect(accepted.statusCode, accepted.body).toBe(200);
    const boss = await login(t.app, 'titolare', 'Titolare2027!xyz');
    const roles = (await boss.get('/api/auth/session')).body.roles;
    expect(roles).toEqual(['owner']);
    const mine = (await boss.get('/api/admin/users')).body.find((x: { email: string }) => x.email === 'titolare@demo.otofarma.test');
    const own = mine.assignments.find((a: { role: string; revokedAt: string | null }) => a.role === 'owner' && !a.revokedAt);
    const self = await boss.del(`/api/admin/assignments/${own.id}`);
    expect(self.status).toBe(400);
  });
});
