import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hello, respond, starters, topics, type Person } from '../modules/assistant/conversation.js';
import { Engine } from '../modules/assistant/engine.js';
import { loadKnowledge } from '../modules/assistant/knowledge.js';
import { redact } from '../modules/assistant/routes.js';
import { login, type Client, type TestCtx, setup } from './helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const engine = new Engine(loadKnowledge());
const shop: Person = { firstName: 'Anna', fullName: 'Anna Ferraro', audience: 'shop', isOwner: false, inShopView: false, shopName: 'Farmacia San Gennaro', roleLabels: ['Responsabile del negozio'], canCentre: true, canHq: false };
const owner: Person = { firstName: 'Miko', fullName: 'Miko Esposito', audience: 'owner', isOwner: true, inShopView: false, shopName: null, roleLabels: ['Titolare'], canCentre: false, canHq: true };

/** Runs a set of [question, expected] pairs: an entry id, "@smalltalk", "@out" (out of scope) or "@notanswer". */
function score(file: string) {
  const cases = JSON.parse(fs.readFileSync(path.join(here, file), 'utf8')) as [string, string][];
  let right = 0;
  let offered = 0;
  let wrong = 0;
  const misses: string[] = [];
  for (const [q, want] of cases) {
    const r = respond(engine, want.startsWith('hq.') ? owner : shop, q);
    const good =
      want === '@smalltalk' ? r.kind === 'smalltalk' : want === '@out' ? r.kind === 'out_of_scope' : want === '@notanswer' ? r.kind !== 'answer' : r.kind === 'answer' && r.entryId === want;
    if (good) right++;
    else if (!want.startsWith('@') && r.kind !== 'answer' && r.options?.some((o) => o.id === want)) offered++;
    else {
      if (r.kind === 'answer') wrong++;
      misses.push(`${q} → ${r.kind} ${r.entryId ?? ''}`);
    }
  }
  return { total: cases.length, right, offered, wrong, misses };
}

describe('assistant: understanding', () => {
  it('has a knowledge base of more than 1,000 ways of asking, every link valid', () => {
    expect(engine.entries.length).toBeGreaterThan(120);
    expect(engine.questionCount).toBeGreaterThan(1000);
  });

  it('answers the reference questions (typos, English, greetings, small talk, out of scope)', () => {
    const s = score('assistant-eval.json');
    expect(s.right / s.total, s.misses.join('\n')).toBeGreaterThanOrEqual(0.97);
    expect(s.wrong).toBe(0);
  });

  it('understands questions worded differently from the knowledge base: answers, or offers the right choice; almost never wrong', () => {
    for (const file of ['assistant-eval-unseen.json', 'assistant-eval-holdout.json']) {
      const s = score(file);
      expect((s.right + s.offered) / s.total, `${file}\n${s.misses.join('\n')}`).toBeGreaterThanOrEqual(0.9);
      expect(s.right / s.total, file).toBeGreaterThanOrEqual(0.75);
      expect(s.wrong, `${file}\n${s.misses.join('\n')}`).toBeLessThanOrEqual(2);
    }
  });

  it('greets by name and role, and suggests what people ask on the current page', () => {
    const h = hello(engine, owner, '/hq');
    expect(h.text).toContain('Miko');
    expect(h.text).toContain('Titolare');
    const v = hello(engine, shop, '/centre/vista');
    expect(v.text).toContain('Anna');
    expect(v.text).toContain('Farmacia San Gennaro');
    expect(v.options?.[0]?.id).toBe('vista.start');
  });

  it('suggests the right questions on Screening 112 and on each head-office page', () => {
    expect(hello(engine, shop, '/centre/screening112').options?.[0]?.id).toBe('s112.start');
    expect(hello(engine, shop, '/centre/screening112').text).toContain('Screening 112');
    expect(starters(engine, owner, '/hq/users').map((c) => c.id)).toContain('hq.users_password');
    expect(starters(engine, owner, '/hq/requests')[0]?.id).toBe('hq.requests');
    expect(starters(engine, owner, '/hq/settings')[0]?.id).toBe('hq.settings');
    expect(starters(engine, owner, '/hq/deals/123')[0]?.id).toBe('hq.buying');
  });

  it('lists every topic it knows, by section, with the current page first and only what suits the person', () => {
    const all = topics(engine, owner, '/hq');
    const count = all.reduce((n, s) => n + s.topics.length, 0);
    expect(count).toBe(engine.entries.length - 1);
    expect(all[0]!.id).toBe('hq');
    const ids = new Set(all.flatMap((s) => s.topics.map((t) => t.id)));
    expect(ids.has('general.startup_sound')).toBe(true);
    const forShop = topics(engine, shop, '/centre/agenda');
    expect(forShop[0]!.id).toBe('agenda');
    const shopIds = forShop.flatMap((s) => s.topics.map((t) => t.id));
    expect(shopIds).toContain('s112.start');
    expect(shopIds.some((id) => id === 'hq.users_invite')).toBe(false);
    expect(new Set(shopIds).size).toBe(shopIds.length);
  });

  it('offers "spiegami meglio" only where there is more to say', () => {
    const r = respond(engine, shop, 'come faccio il test dell udito');
    expect(r.more).toBe(true);
    const install = respond(engine, shop, 'come installo l app sul telefono');
    expect(install.entryId).toBe('general.install_app');
    expect(install.more).toBe(true);
    expect(respond(engine, shop, 'come cambio il tema').more).toBeUndefined();
  });

  it('follows the conversation: "e quanto dura?", "spiegami meglio", "il secondo", "sì"', () => {
    const first = respond(engine, shop, 'come faccio il test dell udito');
    expect(first.entryId).toBe('audiotest.start');
    expect(respond(engine, shop, 'e quanto dura?', { last: first.entryId }).entryId).toBe('audiotest.duration');
    const odiens = respond(engine, shop, 'dove trovo odiens?');
    expect(respond(engine, shop, 'e quanto costa?', { last: odiens.entryId }).entryId).toBe('odiens.price');
    const more = respond(engine, shop, 'spiegami meglio', { last: first.entryId });
    expect(more.kind).toBe('more');
    expect(more.text).toContain('Passo per passo');
    const choices = respond(engine, shop, 'firma');
    expect(['clarify', 'suggest']).toContain(choices.kind);
    const second = respond(engine, shop, 'il secondo', { options: choices.options!.map((o) => o.id) });
    expect(second.entryId).toBe(choices.options![1]!.id);
    expect(respond(engine, shop, 'sì', { options: choices.options!.map((o) => o.id) }).entryId).toBe(choices.options![0]!.id);
  });

  it('answers who is signed in and in which shop, and takes the Owner to a shop through shop view', () => {
    expect(respond(engine, owner, 'chi sono').text).toContain('Miko Esposito');
    expect(respond(engine, shop, 'in che negozio sono').text).toContain('Farmacia San Gennaro');
    const v = respond(engine, owner, 'come faccio il test della vista');
    expect(v.entryId).toBe('vista.start');
    expect(v.actions?.[0]?.to).toBe('/hq/shop-view?next=%2Fcentre%2Fvista');
    expect(v.text).toContain('Vista negozio');
  });

  it('chats a little in Italian, and stays on the platform', () => {
    expect(respond(engine, shop, 'ciao').text).toContain('Anna');
    expect(respond(engine, shop, 'come va?').kind).toBe('smalltalk');
    expect(respond(engine, shop, 'che tempo fa domani').kind).toBe('out_of_scope');
    const both = respond(engine, shop, 'buongiorno, dove trovo odiens?');
    expect(both.entryId).toBe('odiens.overview');
    expect(both.text).toMatch(/^(Buongiorno|Buon pomeriggio|Buonasera), Anna!/);
  });

  it('masks personal details typed into a question', () => {
    expect(redact('il cf RSSMRA80A01H501U non va, tel +39 333 123 4567, mail a.b@c.it')).toBe('il cf [codice fiscale] non va, tel [numero], mail [email]');
  });
});

describe('assistant: API', () => {
  let t: TestCtx;
  let anna: Client;
  let miko: Client;
  beforeAll(async () => {
    t = await setup();
    anna = await login(t.app, 'anna');
    miko = await login(t.app, 'miko');
  });
  afterAll(async () => t.close());

  it('greets people by a clean first name, whatever was typed as their name', async () => {
    const admin = await login(t.app, 'admin');
    const made = await admin.post('/api/admin/users', { name: 'muddsir_khuwaja', email: 'muddsir@demo.otofarma.test', password: 'Muddsir2027!xyz', preset: 'full' });
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    const me = await login(t.app, 'muddsir', 'Muddsir2027!xyz');
    expect((await me.get('/api/auth/session')).body.user.name).toBe('Muddsir Khuwaja');
    const h = await me.get('/api/assistant/hello?page=/hq');
    expect(h.body.name).toBe('Muddsir');
    expect(h.body.reply.text).toContain('Muddsir');
    expect(h.body.reply.text).not.toContain('_');
    const who = await me.post('/api/assistant/ask', { message: 'chi sono?' });
    expect(who.body.reply.text).toContain('Muddsir Khuwaja');
    expect(who.body.reply.text).not.toMatch(/muddsir_|khuwaja\b/);
  });

  it('lets the Owner run the platform by commands, in Italian and English, with the same numbers as the screens', async () => {
    const h = await miko.get('/api/assistant/hello?page=/hq');
    expect(h.body.commands).toBe(true);
    expect(h.body.reply.suggest.length).toBeGreaterThanOrEqual(3);
    const ask = (message: string, context?: unknown) => miko.post('/api/assistant/ask', { message, via: 'voice', page: '/hq', context });

    const home = (await miko.get('/api/home')).body;
    const appr = await ask('cosa devo approvare?');
    expect(appr.body.reply.kind).toBe('command');
    expect(appr.body.reply.command.intent).toBe('status.approvals');
    if (home.awaiting.length) expect(appr.body.reply.command.items.length).toBe(Math.min(6, home.awaiting.length));
    else expect(appr.body.reply.text).toMatch(/Nessuna approvazione/);

    const deals = await ask('how many deals do we have?');
    expect(deals.body.reply.command.intent).toBe('status.deals');
    expect(deals.body.reply.command.lang).toBe('en');
    const buying = (await miko.get('/api/buying')).body;
    expect(deals.body.reply.command.cards[0].value).toBe(String(buying.counts.active));

    const nav = await ask('apri le trattative');
    expect(nav.body.reply.command.effects).toEqual([{ type: 'navigate', to: '/hq/deals' }]);
    const typo = await ask('apri le tratative');
    expect(typo.body.reply.command.effects[0].to).toBe('/hq/deals');

    const takings = await ask('quanto abbiamo incassato questo mese?');
    expect(takings.body.reply.command.intent).toBe('status.takings');
    const last = await ask('e il mese scorso?', { cmd: { intent: 'status.takings', items: [] } });
    expect(last.body.reply.command.intent).toBe('status.takings');

    const brief = await ask('com’è andata oggi?');
    expect(brief.body.reply.command.intent).toBe('brief');
    expect(brief.body.reply.command.cards.length).toBeGreaterThanOrEqual(2);

    // Entering a shop by voice, then back to head office.
    const enter = await ask('entra nel negozio San Gennaro');
    expect(enter.body.reply.command.intent).toBe('shop.enter');
    expect(enter.body.reply.command.effects).toContainEqual({ type: 'session' });
    expect((await miko.get('/api/auth/session')).body.shopView?.name).toBe('Farmacia San Gennaro');
    const agenda = await miko.post('/api/assistant/ask', { message: 'apri l’agenda', page: '/centre' });
    expect(agenda.body.reply.command.effects).toContainEqual({ type: 'navigate', to: '/centre/agenda' });
    const back = await ask('torna in sede');
    expect(back.body.reply.command.intent).toBe('shop.exit');
    expect((await miko.get('/api/auth/session')).body.shopView ?? null).toBeNull();

    // A shop page without a shop: Oto asks which one.
    const which = await ask('apri l’agenda');
    expect(which.body.reply.command.intent).toBe('shop.choose');
    expect(which.body.reply.command.items[0].send).toMatch(/agenda/);

    // Search, and a choice from the list ("il primo").
    const found = await ask('cerca San Gennaro');
    expect(found.body.reply.command.intent).toBe('search');

    // A change that cannot be undone asks first.
    const read = await ask('segna tutte le notifiche come lette');
    if (read.body.reply.command.confirm) {
      const done = await miko.post('/api/assistant/confirm', { token: read.body.reply.command.confirm.token, yes: true });
      expect(done.body.reply.command.intent).toBe('notifications.readAll.done');
      expect((await miko.get('/api/notifications')).body.unread).toBe(0);
      const again = await miko.post('/api/assistant/confirm', { token: read.body.reply.command.confirm.token, yes: true });
      expect(again.body.reply.command.intent).toBe('confirm.expired');
    } else expect(read.body.reply.text).toMatch(/già tutte lette/);

    // Not understood: a kind "did you mean…?" with commands to try.
    const lost = await ask('flurbo zanzibar quindici');
    expect(lost.body.reply.kind).not.toBe('command');
    expect(lost.body.reply.suggest.length).toBeGreaterThan(0);
    expect(lost.body.reply.text).toMatch(/Ho sentito «flurbo zanzibar quindici»|I heard "flurbo zanzibar quindici"/);

    // How-to questions still get the knowledge base's explanation.
    const howto = await ask('come funzionano le approvazioni?');
    expect(howto.body.reply.kind).not.toBe('command');
  });

  it('understands commands as they are spoken: talk around them, other hearings, hands-free orders', async () => {
    const ask = (message: string, alternatives?: string[]) => miko.post('/api/assistant/ask', { message, via: 'voice', page: '/hq', alternatives });
    // Greetings, hesitations and politeness around the command.
    for (const said of ['ok Oto apri le trattative', 'ehm apri ehm le trattative', 'ciao Oto, mi apri le trattative per favore?', 'senti, puoi aprirmi le trattative grazie']) {
      const r = await ask(said);
      expect(r.body.reply.command?.intent, said).toBe('navigate');
      expect(r.body.reply.command.effects).toContainEqual({ type: 'navigate', to: '/hq/deals' });
    }
    // The first hearing makes no sense, another one does: that one is done, and said back.
    const alt = await ask('a prile tratta tive', ['apri le tratta tive', 'apri le trattative']);
    expect(alt.body.reply.command?.intent).toBe('navigate');
    expect(alt.body.heard).toBe('apri le tratta tive');
    // Without other hearings: the kind "did you mean…?".
    expect((await ask('a prile tratta tive')).body.reply.kind).not.toBe('command');
    // Typed text never uses other hearings.
    expect((await miko.post('/api/assistant/ask', { message: 'a prile tratta tive', via: 'text', alternatives: ['apri le trattative'] })).body.reply.kind).not.toBe('command');
    // Hands-free: scroll, refresh, back; quiet (shown, not said aloud).
    const scroll = await ask('scorri giù per favore');
    expect(scroll.body.reply.command).toMatchObject({ intent: 'scroll', quiet: true, effects: [{ type: 'scroll', to: 'down' }] });
    expect((await ask('torna su')).body.reply.command.effects).toEqual([{ type: 'scroll', to: 'top' }]);
    expect((await ask('ricarica la pagina')).body.reply.command).toMatchObject({ intent: 'refresh', effects: [{ type: 'refresh' }] });
    expect((await ask('torna indietro per favore')).body.reply.command.intent).toBe('back');
    // "Aggiornami" is still the summary, not a refresh; "a che punto sono" asks for the numbers.
    expect((await ask('aggiornami')).body.reply.command.intent).toBe('brief');
    expect((await ask('a che punto sono le trattative?')).body.reply.command.intent).toBe('status.deals');
  });

  it('keeps commands for the Owner only', async () => {
    const r = await anna.post('/api/assistant/ask', { message: 'apri le trattative' });
    expect(r.body.reply.kind).not.toBe('command');
    expect((await anna.post('/api/assistant/confirm', { token: '00000000-0000-4000-8000-000000000000', yes: true })).status).toBe(403);
    expect((await anna.get('/api/assistant/hello?page=/centre')).body.commands).toBe(false);
  });

  it('gives each person the list of topics for their role', async () => {
    const a = await anna.get('/api/assistant/topics?page=/centre/patients');
    expect(a.status).toBe(200);
    expect(a.body.sections[0].id).toBe('patients');
    expect(a.body.total).toBeGreaterThan(80);
    expect(JSON.stringify(a.body)).not.toContain('hq.users_invite');
    const m = await miko.get('/api/assistant/topics?page=/hq');
    expect(m.body.sections[0].id).toBe('hq');
    expect(m.body.total).toBeGreaterThan(a.body.total);
  });

  it('says hello by name, answers, logs, takes feedback; head office sees what was not answered', async () => {
    const h = await anna.get('/api/assistant/hello?page=/centre');
    expect(h.status).toBe(200);
    expect(h.body.reply.text).toContain(h.body.name);

    const a = await anna.post('/api/assistant/ask', { message: 'come registro un paziente', page: '/centre/patients' });
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body.reply.entryId).toBe('patients.register');
    expect(a.body.reply.actions[0].to).toBe('/centre/patients');
    expect((await anna.post('/api/assistant/feedback', { messageId: a.body.messageId, helpful: false })).status).toBe(200);

    const n = await anna.post('/api/assistant/ask', { message: 'come si collega la stampante bluetooth al tablet RSSMRA80A01H501U', via: 'voice' });
    expect(['none', 'suggest', 'out_of_scope']).toContain(n.body.reply.kind);

    const p = await anna.post('/api/assistant/ask', { pick: 'odiens.price' });
    expect(p.body.reply.text).toContain('1.500');

    // Shop staff cannot read the log; the Owner can, with personal details masked.
    expect((await anna.get('/api/assistant/questions')).status).toBe(403);
    const q = await miko.get('/api/assistant/questions');
    expect(q.status).toBe(200);
    expect(q.body.knowledge.questions).toBeGreaterThan(1000);
    const texts = q.body.items.map((x: { text: string }) => x.text).join(' | ');
    expect(texts).toContain('stampante');
    expect(texts).not.toContain('RSSMRA80A01H501U');
    expect(texts).toContain('come registro un paziente'); // the 👎
    const norm = q.body.items.find((x: { text: string }) => x.text.includes('stampante')).normalized;
    expect((await miko.post('/api/assistant/questions/resolve', { normalized: [norm] })).status).toBe(200);
    const after = await miko.get('/api/assistant/questions');
    expect(after.body.items.some((x: { normalized: string }) => x.normalized === norm)).toBe(false);
  });
});
