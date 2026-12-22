import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hello, respond, type Person } from '../modules/assistant/conversation.js';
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
