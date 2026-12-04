import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { bootstrap } from '../db/bootstrap.js';
import { client, login, setup, type Client, type TestCtx } from './helpers.js';

let t: TestCtx;
let anon: Client;

const form = (over: Record<string, unknown> = {}) => ({
  link: 'miko',
  shop: { name: 'Udito Vomero', businessType: 'hearing_care', yearsOpen: 'gt10', staff: '2to5', shops: '1', floorArea: 70, premises: 'owned' },
  location: { address: 'Via Scarlatti 10', postcode: '80129', town: 'Napoli', province: 'na' },
  contact: { firstName: 'Paola', lastName: 'Ferri', role: 'owner', phone: '+39 081 555 0123', email: 'Paola.Ferri@example.test', bestTime: 'afternoon' },
  interest: { options: ['sell'], timing: 'now', message: 'Vorrei vendere entro l’anno.' },
  consent: true,
  privacyVersion: 1,
  elapsedMs: 60_000,
  locale: 'it',
  ...over,
});

async function dealNames(c: Client): Promise<string[]> {
  return ((await c.get('/api/deals')).body as { name: string }[]).map((d) => d.name);
}

beforeAll(async () => {
  t = await setup();
  anon = client(t.app);
});
afterAll(async () => t.close());

describe('public client form', () => {
  it('describes the form without a session, naming the person behind a personal link', async () => {
    const general = await anon.get('/api/public/form');
    expect(general.status).toBe(200);
    expect(general.body.link).toBeNull();
    expect(general.body.contact).toBeNull();
    expect(general.body.privacy.body).toContain('Otofarma S.p.A.');
    expect(general.body.privacy.version).toBe(1);

    const personal = await anon.get('/api/public/form?link=miko');
    expect(personal.body.contact.name).toBe('Miko');
    expect(personal.body.contact.avatarUrl).toMatch(/\/api\/users\//);

    expect((await anon.get('/api/public/form?link=nobody')).status).toBe(404);
  });

  it('turns a submission into a prospect deal for the link owner, with contact, site and notification', async () => {
    const res = await anon.post('/api/public/form', form());
    expect(res.status).toBe(201);

    const miko = await login(t.app, 'miko');
    const deals = (await miko.get('/api/deals')).body as { id: string; name: string }[];
    const d = deals.find((x) => x.name === 'Udito Vomero')!;
    const detail = (await miko.get(`/api/deals/${d.id}`)).body;
    expect(detail.deal.stage).toBe('prospect');
    expect(detail.deal.leadSource).toBe('Modulo clienti');
    expect(detail.deal.referrer).toBe('Miko');
    expect(detail.deal.province).toBe('NA');
    const meta = (await miko.get('/api/meta')).body;
    expect(detail.deal.regionId).toBe(meta.regions.find((r: { name: string }) => r.name === 'Campania').id);
    expect(detail.parties[0].email).toBe('paola.ferri@example.test');
    expect(detail.sites[0].useRights).toBe('owned');
    expect(detail.activities.some((a: { data?: { msg?: string } }) => a.data?.msg === 'intakeReceived')).toBe(true);

    const intake = (await miko.get(`/api/deals/${d.id}/intake`)).body;
    expect(intake.submission.payload.interest.options).toEqual(['sell']);
    expect(intake.submission.payload).not.toHaveProperty('website');

    const notes = (await miko.get('/api/notifications')).body.items as { kind: string; params: { deal: string } }[];
    expect(notes.some((n) => n.kind === 'intake' && n.params.deal === 'Udito Vomero')).toBe(true);
  });

  it('checks the answers and refuses missing consent, a bad VAT number, an unknown province or an outdated notice', async () => {
    expect((await anon.post('/api/public/form', form({ consent: false }))).status).toBe(400);
    expect((await anon.post('/api/public/form', form({ shop: { name: 'X Shop', businessType: 'optical', vatNumber: '12345678901' } }))).status).toBe(400);
    expect((await anon.post('/api/public/form', form({ location: { address: 'Via Roma 1', town: 'Roma', province: 'XX' } }))).status).toBe(400);
    expect((await anon.post('/api/public/form', form({ interest: { options: [], timing: 'now' } }))).status).toBe(400);
    expect((await anon.post('/api/public/form', form({ privacyVersion: 7 }))).status).toBe(409);
  });

  it('quietly drops robot submissions (hidden field filled, or sent too fast)', async () => {
    const marco = await login(t.app, 'marco');
    const before = (await dealNames(marco)).length;
    expect((await anon.post('/api/public/form', form({ shop: { name: 'Bot Shop', businessType: 'optical' }, website: 'http://spam.example' }))).status).toBe(201);
    expect((await anon.post('/api/public/form', form({ shop: { name: 'Fast Shop', businessType: 'optical' }, elapsedMs: 500 }))).status).toBe(201);
    expect((await dealNames(marco)).length).toBe(before);
  });

  it('flags a returning shop as a possible duplicate', async () => {
    expect((await anon.post('/api/public/form', form({ link: undefined }))).status).toBe(201);
    const marco = await login(t.app, 'marco');
    const list = (await marco.get('/api/deals')).body as { name: string; duplicateReview: string }[];
    const second = list.filter((d) => d.name === 'Udito Vomero');
    expect(second).toHaveLength(2);
    expect(second.some((d) => d.duplicateReview === 'pending')).toBe(true);
  });

  it('lets administrators manage links, and shows people their own link', async () => {
    const admin = await login(t.app, 'admin');
    const meta = (await (await login(t.app, 'marco')).get('/api/meta')).body;
    const sara = meta.people.find((p: { name: string }) => p.name === 'Sara Greco');
    const a = await admin.post('/api/admin/intake-links', { label: 'Sara Greco', ownerId: sara.id });
    expect(a.status).toBe(201);
    expect(a.body.slug).toBe('sara-greco');
    const b = await admin.post('/api/admin/intake-links', { label: 'Sara Greco' });
    expect(b.body.slug).toBe('sara-greco-2');
    const list = (await admin.get('/api/admin/intake-links')).body as { slug: string; url: string; qr: string; isDefault: boolean }[];
    expect(list[0]!.isDefault).toBe(true);
    expect(list.find((l) => l.slug === 'sara-greco')!.qr).toMatch(/^data:image\/png;base64,/);

    const marco = await login(t.app, 'marco');
    expect((await marco.get('/api/admin/intake-links')).status).toBe(403);

    const saraClient = await login(t.app, 'sara');
    const mine = (await saraClient.get('/api/me/intake-link')).body;
    expect(mine.link.url).toMatch(/\/modulo\/sara-greco$/);

    expect((await admin.patch(`/api/admin/intake-links/${b.body.id}`, { active: false })).status).toBe(200);
    expect((await anon.get('/api/public/form?link=sara-greco-2')).status).toBe(404);
  });

  it('shows the photo of a link owner publicly, but not other photos, outside demo mode', async () => {
    const strict = await buildApp(t.handle.db, { ...t.config, DEMO_MODE: false });
    await strict.ready();
    try {
      const c = client(strict);
      const url = (await c.get('/api/public/form?link=miko')).body.contact.avatarUrl;
      expect((await c.get(url)).status).toBe(200);
      const meta = (await (await login(t.app, 'marco')).get('/api/meta')).body;
      const giulia = meta.people.find((p: { name: string }) => p.name === 'Giulia Ferrara');
      expect((await c.get(`/api/users/${giulia.id}/avatar`)).status).toBe(401);
    } finally {
      await strict.close();
    }
  });
});

describe('a new real installation', () => {
  it('creates reference data, the general form, and a one-time link for the first administrator with full access', async () => {
    const fresh = await setup({ DEMO_MODE: 'false', ADMIN_EMAIL: 'admin@otofarma.example', ADMIN_NAME: 'Muddasir' }, { seed: false });
    try {
      const lines: string[] = [];
      await bootstrap(fresh.handle.db, fresh.config, (m) => lines.push(m));
      const link = lines.find((l) => l.includes('/invite/'))!.trim();
      const token = link.split('/invite/')[1]!;

      // Running again (a restart) replaces the link: the old one stops working.
      const again: string[] = [];
      await bootstrap(fresh.handle.db, fresh.config, (m) => again.push(m));
      const token2 = again.find((l) => l.includes('/invite/'))!.trim().split('/invite/')[1]!;
      const c = client(fresh.app);
      expect((await c.post('/api/auth/accept-invite', { token, password: 'Benvenuto2026' })).status).toBe(400);
      const ok = await c.post('/api/auth/accept-invite', { token: token2, password: 'Benvenuto2026' });
      expect(ok.status).toBe(200);

      const session = (await c.get('/api/auth/session')).body;
      expect(session.demoAccounts ?? []).toHaveLength(0);
      const rows = await fresh.handle.db.execute(sql`select a.role from assignments a join users u on u.id = a.user_id where u.email = 'admin@otofarma.example' order by a.role`);
      expect((rows.rows as { role: string }[]).map((r) => r.role)).toEqual(['deal_manager', 'hq_admin', 'hq_approver', 'network_ops', 'warehouse']);
      const regionCount = await fresh.handle.db.execute(sql`select count(*)::int as n from regions`);
      expect((regionCount.rows[0] as { n: number }).n).toBe(20);

      const form = (await client(fresh.app).get('/api/public/form')).body;
      expect(form.privacy.version).toBe(1);

      // Once someone exists, no further first-admin links are produced.
      const later: string[] = [];
      await bootstrap(fresh.handle.db, fresh.config, (m) => later.push(m));
      expect(later.some((l) => l.includes('/invite/'))).toBe(false);
    } finally {
      await fresh.close();
    }
  });
});
