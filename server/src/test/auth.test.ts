import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assignments, auditEvents, users } from '../db/schema.js';
import { client, dealByName, demoEmail, login, setup, type TestCtx } from './helpers.js';

let t: TestCtx;
beforeAll(async () => {
  t = await setup();
});
afterAll(async () => t.close());

describe('sign-in and sessions', () => {
  it('rejects a wrong password and accepts the right one', async () => {
    const anon = client(t.app);
    const bad = await anon.post('/api/auth/login', { email: demoEmail('marco'), password: 'nope-nope-1' });
    expect(bad.status).toBe(401);
    const marco = await login(t.app, 'marco');
    const s = await marco.get('/api/auth/session');
    expect(s.status).toBe(200);
    expect(s.body.user.name).toBe('Marco Romano');
    expect(s.body.permissions).toContain('offer.submit');
    expect(s.body.permissions).not.toContain('offer.approve');
    expect(s.body.panels.hq).toBe(true);
  });

  it('lists demo accounts on the sign-in page in demo mode', async () => {
    const s = await client(t.app).get('/api/auth/session');
    expect(s.body.user).toBeNull();
    expect(s.body.demoAccounts.length).toBeGreaterThan(5);
  });

  it('refuses state-changing calls without the CSRF header', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'content-type': 'application/json' }, payload: '{}' });
    expect(res.statusCode).toBe(403);
  });

  it('applies a revoked assignment on the very next request, in an open session', async () => {
    const sara = await login(t.app, 'sara');
    expect((await sara.get('/api/deals')).status).toBe(200);
    const [sid] = await t.handle.db.select({ id: users.id }).from(users).where(eq(users.email, demoEmail('sara')));
    await t.handle.db.update(assignments).set({ revokedAt: new Date() }).where(eq(assignments.userId, sid!.id));
    const after = await sara.get('/api/deals');
    expect(after.status).toBe(403);
  });

  it('signs a disabled user out everywhere', async () => {
    const admin = await login(t.app, 'admin');
    const luca = await login(t.app, 'luca');
    const list = await admin.get('/api/admin/users');
    const lucaRow = list.body.find((u: any) => u.email === demoEmail('luca'));
    expect((await admin.patch(`/api/admin/users/${lucaRow.id}`, { status: 'disabled' })).status).toBe(200);
    const s = await luca.get('/api/auth/session');
    expect(s.body.user).toBeNull();
    expect((await admin.patch(`/api/admin/users/${lucaRow.id}`, { status: 'active' })).status).toBe(200);
  });

  it('keeps audit events append-only', async () => {
    await expect(t.handle.db.execute(sql`update audit_events set action = 'x'`)).rejects.toThrow();
    await expect(t.handle.db.execute(sql`delete from audit_events`)).rejects.toThrow();
    const rows = await t.handle.db.select().from(auditEvents).limit(1);
    expect(rows.length).toBe(1);
  });

  it('answers 409 when a deal changed since it was opened', async () => {
    const marco = await login(t.app, 'marco');
    const d = await dealByName(marco, 'Farmacia San Marco — servizio udito');
    const ok = await marco.patch(`/api/deals/${d.id}`, { lockVersion: d.lockVersion, rationale: 'Updated rationale text' });
    expect(ok.status).toBe(200);
    const stale = await marco.patch(`/api/deals/${d.id}`, { lockVersion: d.lockVersion, rationale: 'Another change' });
    expect(stale.status).toBe(409);
  });
});

describe('invitations', () => {
  it('creates an expiring invitation that sets up the account and its access', async () => {
    const admin = await login(t.app, 'admin');
    const inv = await admin.post('/api/admin/invitations', { email: 'nuovo@demo.otofarma.test', name: 'Nuovo Utente', role: 'deal_manager', scopeKind: 'all' });
    expect(inv.status).toBe(200);
    const token = String(inv.body.link).split('/invite/')[1]!;
    const anon = client(t.app);
    expect((await anon.get(`/api/auth/invite/${token}`)).body.name).toBe('Nuovo Utente');
    const weak = await anon.post('/api/auth/accept-invite', { token, password: 'short' });
    expect(weak.status).toBe(400);
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/auth/accept-invite',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'oto' },
      payload: JSON.stringify({ token, password: 'BuonaPassword2026' }),
    });
    expect(res.statusCode).toBe(200);
    const again = await anon.post('/api/auth/accept-invite', { token, password: 'BuonaPassword2026' });
    expect(again.status).toBe(400);
  });
});

describe('multifactor authentication outside demo mode', () => {
  let strict: TestCtx;
  beforeAll(async () => {
    strict = await setup({ DEMO_MODE: 'false' });
  });
  afterAll(async () => strict.close());

  it('requires privileged users to enrol, then to verify at each sign-in', async () => {
    const marco = await login(strict.app, 'marco');
    const blocked = await marco.get('/api/deals');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('mfa_enrolment_required');
    const setupRes = await marco.post('/api/auth/mfa/setup');
    expect(setupRes.status).toBe(200);
    const code = (await marco.post('/api/test/totp', { secret: setupRes.body.secret })).body.code;
    expect((await marco.post('/api/auth/mfa/confirm', { code })).status).toBe(200);
    expect((await marco.get('/api/deals')).status).toBe(200);

    const again = await login(strict.app, 'marco');
    const need = await again.get('/api/deals');
    expect(need.status).toBe(401);
    expect(need.body.error.code).toBe('mfa_required');
    const code2 = (await again.post('/api/test/totp', { secret: setupRes.body.secret })).body.code;
    expect((await again.post('/api/auth/mfa/verify', { code: code2 })).status).toBe(200);
    expect((await again.get('/api/deals')).status).toBe(200);
  });
});

describe('two-step sign-in made optional for a pilot (MFA_REQUIRED=false)', () => {
  let relaxed: TestCtx;
  beforeAll(async () => {
    relaxed = await setup({ DEMO_MODE: 'false', MFA_REQUIRED: 'false' });
  });
  afterAll(async () => relaxed.close());

  it('lets privileged users in with a password, keeps it on for those who turned it on, and stays out of demo mode', async () => {
    const marco = await login(relaxed.app, 'marco');
    expect((await marco.get('/api/deals')).status).toBe(200);
    const session = await marco.get('/api/auth/session');
    expect(session.body.mfa.enrolmentRequired).toBe(false);
    expect(session.body.demo).toBe(false);

    const setupRes = await marco.post('/api/auth/mfa/setup');
    const code = (await marco.post('/api/test/totp', { secret: setupRes.body.secret })).body.code;
    expect((await marco.post('/api/auth/mfa/confirm', { code })).status).toBe(200);
    const again = await login(relaxed.app, 'marco');
    expect((await again.get('/api/deals')).body.error.code).toBe('mfa_required');
  });
});
