import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createMemoryMailer } from '../lib/mailer.js';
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
    const contact = detail.parties.find((x: { role: string }) => x.role === 'owner_contact');
    expect(contact.email).toBe('paola.ferri@example.test');
    expect(detail.sites[0].useRights).toBe('owned');
    expect(detail.activities.some((a: { data?: { msg?: string } }) => a.data?.msg === 'intakeReceived')).toBe(true);

    const intake = (await miko.get(`/api/deals/${d.id}/intake`)).body;
    expect(intake.submission.payload.interest.options).toEqual(['sell']);
    expect(intake.submission.payload).not.toHaveProperty('website');

    const notes = (await miko.get('/api/notifications')).body.items as { kind: string; params: { deal: string } }[];
    expect(notes.some((n) => n.kind === 'intake' && n.params.deal === 'Udito Vomero')).toBe(true);
  });

  it('checks what is filled in (VAT, tax code, province, email, phone), but asks for nothing', async () => {
    expect((await anon.post('/api/public/form', form({ shop: { name: 'X Shop', businessType: 'optical', vatNumber: '12345678901' } }))).status).toBe(400);
    expect((await anon.post('/api/public/form', form({ shop: { name: 'X Shop', taxCode: 'NOTACODE' } }))).status).toBe(400);
    expect((await anon.post('/api/public/form', form({ location: { address: 'Via Roma 1', town: 'Roma', province: 'XX' } }))).status).toBe(400);
    expect((await anon.post('/api/public/form', form({ contact: { email: 'not-an-email' } }))).status).toBe(400);
    expect((await anon.post('/api/public/form', form({ shop: { phone: '12' } }))).status).toBe(400);
    // No consent tick and no notice version are needed any more (the notice is shown before sending).
    const relaxed = await anon.post('/api/public/form', form({ shop: { name: 'Ottica Relax', businessType: 'optical' }, consent: undefined, privacyVersion: undefined, interest: undefined }));
    expect(relaxed.status).toBe(201);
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
      // The person who sets up a new installation is the Owner, and Owner alone (it includes everything).
      const rows = await fresh.handle.db.execute(sql`select a.role from assignments a join users u on u.id = a.user_id where u.email = 'admin@otofarma.example' and a.revoked_at is null order by a.role`);
      expect((rows.rows as { role: string }[]).map((r) => r.role)).toEqual(['owner']);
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

describe('Otofarma Holding registration form', () => {
  let h: TestCtx;
  let pub: Client;
  const outbox = createMemoryMailer();
  beforeAll(async () => {
    h = await setup({}, { mailer: outbox });
    pub = client(h.app);
  });
  afterAll(async () => h.close());

  const full = {
    link: 'miko',
    shop: {
      name: 'Farmacia Santa Lucia',
      businessType: 'pharmacy',
      ownerFirstName: 'Gennaro',
      ownerLastName: 'Esposito',
      vatNumber: '01234567897',
      taxCode: 'SPSGNR70A01F839S',
      email: 'info@farmaciasantalucia.example',
      phone: '081 555 0100',
    },
    location: { address: 'Via Santa Lucia 50', postcode: '80132', town: 'Napoli', province: 'NA' },
    space: { availability: 'dedicated', type: 'exam_room', areaM2: 14 },
    contact: { firstName: 'Anna', lastName: 'Esposito', phone: '+39 333 555 0101', email: 'anna@farmaciasantalucia.example' },
    elapsedMs: 40_000,
    locale: 'it',
  };

  it('accepts a completely empty form and still registers it, with its reference', async () => {
    const res = await pub.post('/api/public/form', { elapsedMs: 9_000, locale: 'it' });
    expect(res.status).toBe(201);
    expect(res.body.reference).toMatch(/^D-\d{4}-\d{4}$/);
    expect(res.body.confirmationEmail).toEqual({ status: 'no_address', to: null });
    const giulia = await login(h.app, 'giulia');
    const deals = (await giulia.get('/api/deals')).body as { id: string; name: string; number: string; businessType: string | null }[];
    const d = deals.find((x) => x.number === res.body.reference)!;
    expect(d.name).toBe(`Registrazione ${res.body.reference}`);
    expect(d.businessType).toBeNull();
  });

  it('records the company, owner, contact and space, and thanks the contact person by email', async () => {
    const res = await pub.post('/api/public/form', full);
    expect(res.status).toBe(201);
    expect(res.body.confirmationEmail).toEqual({ status: 'sent', to: 'anna@farmaciasantalucia.example' });

    const thanks = outbox.outbox.find((m) => m.to.email === 'anna@farmaciasantalucia.example')!;
    expect(thanks.subject).toBe(`Registrazione ricevuta – Otofarma Holding (${res.body.reference})`);
    expect(thanks.fromName).toBe('Otofarma Holding');
    expect(thanks.text).toContain('Gentile Anna Esposito,');
    expect(thanks.text).toContain('Azienda: Farmacia Santa Lucia');
    expect(thanks.text).toContain(`Codice di registrazione: ${res.body.reference}`);
    expect(thanks.text).toContain('Mandato di Affiliazione e Acquisizione');
    expect(thanks.replyTo?.name).toBe('Miko');

    const miko = await login(h.app, 'miko');
    const list = (await miko.get('/api/deals')).body as { id: string; number: string }[];
    const id = list.find((x) => x.number === res.body.reference)!.id;
    const detail = (await miko.get(`/api/deals/${id}`)).body;
    expect(detail.deal).toMatchObject({ name: 'Farmacia Santa Lucia', businessType: 'pharmacy', spaceAvailability: 'dedicated', spaceType: 'exam_room', spaceAreaM2: 14, vatNumber: '01234567897' });
    const byRole = Object.fromEntries(detail.parties.map((x: { role: string }) => [x.role, x]));
    expect(byRole.selling_entity).toMatchObject({ kind: 'company', name: 'Farmacia Santa Lucia', taxCode: 'SPSGNR70A01F839S', email: 'info@farmaciasantalucia.example' });
    expect(byRole.decision_maker).toMatchObject({ name: 'Gennaro Esposito', capacity: 'Titolare' });
    expect(byRole.owner_contact).toMatchObject({ name: 'Anna Esposito', phone: '+39 333 555 0101' });

    const intake = (await miko.get(`/api/deals/${id}/intake`)).body.submission;
    expect(intake.reference).toBe(res.body.reference);
    expect(intake.confirmationEmail).toMatchObject({ status: 'sent', to: 'anna@farmaciasantalucia.example' });
    expect(intake.payload.space).toEqual({ availability: 'dedicated', type: 'exam_room', areaM2: 14 });
  });

  it('writes to the company address when there is no contact email, in English when the form was in English', async () => {
    const res = await pub.post('/api/public/form', {
      shop: { name: 'Wellness Point', businessType: 'other_healthcare', businessTypeOther: 'Centro estetico medicale', email: 'hello@wellness.example' },
      space: { availability: 'entire', premisesAreaM2: 180 },
      elapsedMs: 20_000,
      locale: 'en',
    });
    expect(res.body.confirmationEmail.to).toBe('hello@wellness.example');
    const mail = outbox.outbox.find((m) => m.to.email === 'hello@wellness.example')!;
    expect(mail.subject).toContain('Your registration has been received');
    expect(mail.text).toContain('Dear Sir or Madam,');
  });

  it('tells the people chosen in Settings about every registration, by notification and email', async () => {
    const admin = await login(h.app, 'admin');
    expect((await (await login(h.app, 'marco')).get('/api/admin/registration-recipients')).status).toBe(403);
    const people = (await admin.get('/api/admin/registration-recipients')).body.people as { id: string; name: string; on: boolean }[];
    expect(people.length).toBeGreaterThan(3);
    expect(people.every((p) => !p.on)).toBe(true);
    const giulia = people.find((p) => p.name === 'Giulia Ferrara')!;
    const saved = (await admin.put('/api/admin/registration-recipients', { userIds: [giulia.id] })).body.people as { id: string; on: boolean }[];
    expect(saved.find((p) => p.id === giulia.id)!.on).toBe(true);

    const res = await pub.post('/api/public/form', { ...full, shop: { ...full.shop, name: 'Farmacia Chiaia', vatNumber: undefined } });
    const team = outbox.outbox.find((m) => m.subject === `Nuova registrazione: Farmacia Chiaia (${res.body.reference})`)!;
    expect(team.to.email).toBe('giulia@demo.otofarma.test');
    expect(team.text).toContain('Tipo di attività: Farmacia');
    expect(team.text).toContain('Spazio disponibile: Sì, uno spazio dedicato (ambulatorio medico, 14 m²)');

    const g = await login(h.app, 'giulia');
    const notes = (await g.get('/api/notifications')).body.items as { kind: string; params: { deal: string } }[];
    expect(notes.some((n) => n.kind === 'intake' && n.params.deal === 'Farmacia Chiaia')).toBe(true);
    // The link's owner hears about it as before.
    const m = await login(h.app, 'miko');
    expect(((await m.get('/api/notifications')).body.items as { params: { deal: string } }[]).some((n) => n.params.deal === 'Farmacia Chiaia')).toBe(true);
  });
});
