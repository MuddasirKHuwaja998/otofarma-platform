import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assignments, intakeInvites, locations, users } from '../db/schema.js';
import { createMailer, createMemoryMailer } from '../lib/mailer.js';
import { inviteEmail } from '../modules/intake/invites.js';
import { client, login, setup, type Client, type TestCtx } from './helpers.js';

/**
 * Personal form invitations: head office types a name and an email, the person gets their own link
 * (already addressed to them), and what they send becomes a deal owned by whoever invited them.
 */
const mailer = createMemoryMailer();
let t: TestCtx;
let anon: Client;
let marco: Client;

const answers = (invite: string, over: Record<string, unknown> = {}) => ({
  invite,
  shop: { name: 'Udito Posillipo', businessType: 'hearing_care', yearsOpen: 'gt10', staff: '2to5', shops: '1', floorArea: 60, premises: 'rented' },
  location: { address: 'Via Posillipo 20', postcode: '80123', town: 'Napoli', province: 'NA' },
  contact: { firstName: 'Marta', lastName: 'Esposito', role: 'owner', phone: '+39 333 123 4567', email: 'marta@example.test', bestTime: 'morning' },
  interest: { options: ['franchise'], timing: 'within6m' },
  consent: true,
  privacyVersion: 1,
  elapsedMs: 30_000,
  locale: 'it',
  ...over,
});
const tokenOf = (url: string) => url.split('/').pop()!;

beforeAll(async () => {
  t = await setup({}, { mailer });
  anon = client(t.app);
  marco = await login(t.app, 'marco');
});
afterAll(async () => t.close());

describe('personal form invitations', () => {
  let inviteId: string;
  let token: string;

  it('emails a personal link in Italian, with reply-to the sender and the form addressed to the person', async () => {
    const res = await marco.post('/api/intake-invites', { firstName: 'Marta', lastName: 'Esposito', email: 'Marta@Example.test', phone: '333 123 4567', company: 'Udito Posillipo' });
    expect(res.status).toBe(201);
    expect(res.body.mail.status).toBe('sent');
    expect(res.body.invite.status).toBe('sent');
    expect(res.body.invite.email).toBe('marta@example.test');
    expect(res.body.invite.url).toMatch(/\/modulo\/invito\/[\w-]{20,}$/);
    expect(res.body.invite).not.toHaveProperty('token');
    inviteId = res.body.invite.id;
    token = tokenOf(res.body.invite.url);

    const mail = mailer.outbox.at(-1)!;
    expect(mail.to.email).toBe('marta@example.test');
    expect(mail.replyTo?.email).toBe('marco@demo.otofarma.test');
    expect(mail.subject).toBe('Marta, ecco il Suo modulo Otofarma Holding');
    expect(mail.html).toContain(res.body.invite.url);
    expect(mail.html).toContain('Udito Posillipo');
    expect(mail.text).toContain('Gentile Marta Esposito');
  });

  it('refuses a second open invitation to the same email unless asked, and lists open ones', async () => {
    const again = await marco.post('/api/intake-invites', { firstName: 'Marta', lastName: 'Esposito', email: 'marta@example.test' });
    expect(again.status).toBe(409);
    expect(again.body.error.details.existingId).toBe(inviteId);
    const list = await marco.get('/api/intake-invites?status=open');
    expect(list.body.counts.open).toBe(1);
    expect(list.body.mail.configured).toBe(true);
  });

  it('opens the form with the details filled in, and records that it was opened', async () => {
    const form = await anon.get(`/api/public/form?invite=${token}`);
    expect(form.status).toBe(200);
    expect(form.body.invite).toMatchObject({ state: 'open', firstName: 'Marta', lastName: 'Esposito', email: 'marta@example.test', company: 'Udito Posillipo' });
    expect(form.body.contact.name).toBe('Marco Romano');
    const list = await marco.get('/api/intake-invites');
    expect(list.body.invites[0].status).toBe('opened');
    expect((await anon.get('/api/public/form?invite=not-a-real-token')).status).toBe(404);
  });

  it('turns the answers into a deal owned by the sender, closes the link and tells the sender', async () => {
    const res = await anon.post('/api/public/form', answers(token));
    expect(res.status).toBe(201);
    const list = (await marco.get('/api/intake-invites?status=completed')).body;
    expect(list.invites[0].status).toBe('completed');
    const dealId = list.invites[0].deal.id;
    const detail = (await marco.get(`/api/deals/${dealId}`)).body;
    expect(detail.deal.name).toBe('Udito Posillipo');
    expect(detail.deal.leadSource).toBe('Invito modulo');
    expect(detail.deal.referrer).toBe('Marco Romano');
    const notes = (await marco.get('/api/notifications')).body;
    const items = (notes.items ?? notes) as { kind: string; link: string }[];
    expect(items.some((n) => n.kind === 'invite_completed' && n.link === `/hq/deals/${dealId}`)).toBe(true);

    // The same link cannot be used twice.
    const twice = await anon.post('/api/public/form', answers(token));
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('already_completed');
    expect((await anon.get(`/api/public/form?invite=${token}`)).body.invite.state).toBe('completed');
  });

  it('cancels a link, and refuses an expired one', async () => {
    const created = (await marco.post('/api/intake-invites', { firstName: 'Gino', lastName: 'Russo', email: 'gino@example.test', locale: 'en', sendEmail: false })).body;
    expect(created.mail.status).toBe('not_configured');
    expect(created.invite.status).toBe('waiting');
    const revoked = await marco.post(`/api/intake-invites/${created.invite.id}/revoke`);
    expect(revoked.body.invite.status).toBe('revoked');
    expect((await anon.get(`/api/public/form?invite=${tokenOf(created.invite.url)}`)).status).toBe(404);

    const old = (await marco.post('/api/intake-invites', { firstName: 'Lia', lastName: 'Bruno', email: 'lia@example.test' })).body.invite;
    await t.handle.db.update(intakeInvites).set({ expiresAt: sql`now() - interval '1 day'` }).where(eq(intakeInvites.id, old.id));
    expect((await anon.get(`/api/public/form?invite=${tokenOf(old.url)}`)).body.invite.state).toBe('expired');
    expect((await anon.post('/api/public/form', answers(tokenOf(old.url)))).status).toBe(410);
    // Emailing it again opens it for another 30 days.
    const resent = await marco.post(`/api/intake-invites/${old.id}/resend`);
    expect(resent.body.invite.status).toBe('sent');
    expect(new Date(resent.body.invite.expiresAt).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
  });

  it('keeps invitations to people who can create deals, and each person sees their own', async () => {
    const warehouse = await login(t.app, 'paolo');
    expect((await warehouse.post('/api/intake-invites', { firstName: 'A', lastName: 'B', email: 'ab@example.test' })).status).toBe(403);
    expect((await warehouse.get('/api/intake-invites')).status).toBe(403);
    const sara = await login(t.app, 'sara'); // regional deal manager: only her own
    expect((await sara.get('/api/intake-invites')).body.invites).toHaveLength(0);
    expect((await sara.post(`/api/intake-invites/${inviteId}/revoke`)).status).toBe(404);
    const giulia = await login(t.app, 'giulia'); // national approver: sees everyone's
    expect((await giulia.get('/api/intake-invites')).body.counts.all).toBeGreaterThanOrEqual(3);
  });
});

describe('new shop invitations (from Negozi)', () => {
  it('needs both deal and shop rights', async () => {
    const res = await marco.post('/api/intake-invites', { firstName: 'Pia', lastName: 'Sole', email: 'pia@example.test', target: 'shop' });
    expect(res.status).toBe(403);
    const davide = await login(t.app, 'davide'); // manages shops, cannot create deals
    expect((await davide.post('/api/intake-invites', { firstName: 'Pia', lastName: 'Sole', email: 'pia@example.test', target: 'shop' })).status).toBe(403);
  });

  it('adds the shop in onboarding, linked to the new deal, from what the shop typed', async () => {
    // Like Miko on the live platform: deals and shops both.
    const [m] = await t.handle.db.select({ id: users.id }).from(users).where(eq(users.email, 'marco@demo.otofarma.test'));
    await t.handle.db.insert(assignments).values({ userId: m!.id, role: 'network_ops', scopeKind: 'all', validFrom: new Date(Date.now() - 86_400_000) });
    const both = await login(t.app, 'marco');

    const sent = await both.post('/api/intake-invites', { firstName: 'Pia', lastName: 'Sole', email: 'pia@example.test', target: 'shop' });
    expect(sent.status).toBe(201);
    expect(sent.body.invite.target).toBe('shop');
    const token = tokenOf(sent.body.invite.url);
    const shopAnswers = answers(token, {
      shop: { name: 'Acustica Vomero', businessType: 'optical' },
      location: { address: 'Via Scarlatti 10', postcode: '80129', town: 'Napoli', province: 'na' },
      contact: { firstName: 'Pia', lastName: 'Sole', role: 'owner', phone: '+39 081 555 0101', email: 'pia@example.test' },
    });
    expect((await anon.post('/api/public/form', shopAnswers)).status).toBe(201);

    const list = (await both.get('/api/intake-invites?target=shop')).body;
    expect(list.invites).toHaveLength(1);
    const done = list.invites[0];
    expect(done.status).toBe('completed');
    expect(done.shop).toMatchObject({ name: 'Acustica Vomero', status: 'onboarding' });
    expect(done.deal.name).toBe('Acustica Vomero');
    expect((await both.get('/api/intake-invites?target=deal')).body.invites.every((i: { target: string }) => i.target === 'deal')).toBe(true);

    const shop = (await both.get(`/api/locations/${done.shop.id}`)).body;
    expect(shop).toMatchObject({ name: 'Acustica Vomero', type: 'optical', status: 'onboarding', town: 'Napoli', province: 'NA', postcode: '80129', addressLine: 'Via Scarlatti 10' });
    expect(shop.phone).toBe('+39 081 555 0101');
    expect(shop.email).toBe('pia@example.test');
    expect(shop.managerName).toBe('Pia Sole');
    expect(shop.regionName).toBe('Campania');
    expect(shop.deal.id).toBe(done.deal.id);
    // The deal shows its shop.
    const deal = (await both.get(`/api/deals/${done.deal.id}`)).body;
    expect(deal.shops).toEqual([{ id: done.shop.id, code: shop.code, name: 'Acustica Vomero', status: 'onboarding' }]);
  });

  it('links a shop that is already registered instead of adding it twice', async () => {
    const both = await login(t.app, 'marco');
    const sent = (await both.post('/api/intake-invites', { firstName: 'Ugo', lastName: 'Riva', email: 'ugo@example.test', target: 'shop' })).body;
    const again = answers(tokenOf(sent.invite.url), {
      shop: { name: 'acustica vomero', businessType: 'optical' },
      location: { address: 'Via Scarlatti 10', town: 'NAPOLI', province: 'NA' },
      contact: { firstName: 'Ugo', lastName: 'Riva', role: 'manager', phone: '+39 081 555 0102', email: 'ugo@example.test' },
    });
    expect((await anon.post('/api/public/form', again)).status).toBe(201);
    const shops = await t.handle.db.select({ id: locations.id }).from(locations).where(sql`lower(${locations.name}) = 'acustica vomero'`);
    expect(shops).toHaveLength(1);
    const list = (await both.get('/api/intake-invites?target=shop&status=completed')).body;
    expect(list.invites.map((i: { shop: { id: string } }) => i.shop.id)).toEqual([shops[0]!.id, shops[0]!.id]);
  });
});

describe('email', () => {
  it('writes the invitation in English when asked, escaping what people typed', () => {
    const m = inviteEmail({ locale: 'en', firstName: 'Ann', lastName: '<b>Lee</b>', company: null, message: null, url: 'https://x.test/modulo/invito/abc', expiresAt: new Date('2027-01-03T12:00:00Z'), senderName: 'Miko', timeZone: 'Europe/Rome' });
    expect(m.subject).toBe('Ann, here is your Otofarma Holding form');
    expect(m.html).toContain('&lt;b&gt;Lee&lt;/b&gt;');
    expect(m.html).not.toContain('<b>Lee</b>');
    expect(m.text).toContain('3 January 2027');
  });

  it('talks to Brevo over HTTPS and explains a refused sender', async () => {
    const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
    const ok = createMailer({ BREVO_API_KEY: 'key-1', MAIL_FROM: 'marco.cataldo@odiens.it', MAIL_FROM_NAME: 'Otofarma' }, async (url, init) => {
      calls.push({ url, headers: init.headers, body: init.body });
      return { ok: true, status: 201, text: async () => '{"messageId":"<m1@brevo>"}' };
    });
    const res = await ok.send({ to: { email: 'a@b.test', name: 'A' }, subject: 'S', html: '<p>h</p>', text: 't', replyTo: { email: 'miko@x.test' } });
    expect(res).toEqual({ status: 'sent', messageId: '<m1@brevo>' });
    expect(calls[0]!.url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(calls[0]!.headers['api-key']).toBe('key-1');
    const sent = JSON.parse(calls[0]!.body);
    expect(sent.sender).toEqual({ email: 'marco.cataldo@odiens.it', name: 'Otofarma' });
    expect(sent.replyTo.email).toBe('miko@x.test');

    const refused = createMailer({ BREVO_API_KEY: 'k', MAIL_FROM: 'x@y.test', MAIL_FROM_NAME: 'O' }, async () => ({ ok: false, status: 400, text: async () => '{"code":"invalid_parameter","message":"Sender is not valid"}' }));
    const r = await refused.send({ to: { email: 'a@b.test' }, subject: 'S', html: 'h', text: 't' });
    expect(r.status).toBe('failed');
    expect(r.status === 'failed' && r.error).toMatch(/sender address is not confirmed/i);

    expect(createMailer({ BREVO_API_KEY: undefined, MAIL_FROM: undefined, MAIL_FROM_NAME: 'O' }).configured).toBe(false);
  });
});
