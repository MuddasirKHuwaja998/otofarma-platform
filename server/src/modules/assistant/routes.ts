import { CENTRE_ROLES, HQ_ROLES, greetName, tidyName } from '@oto/shared';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import { assistantMessages, locations } from '../../db/schema.js';
import { hasPermission, isOwner, type Actor } from '../../lib/access.js';
import { todayIn } from '../../lib/platform.js';
import { caller, confirmCommand, detectLang, guessCommand, nearCommands, runCommand, shopWordsFor, type Lang } from './commands.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { answer, hello, respond, ROLE_LABELS, ROLE_LABELS_EN, topics, type Person, type Reply } from './conversation.js';
import { Engine } from './engine.js';
import { loadKnowledge } from './knowledge.js';
import { fold } from './nlp.js';

/**
 * Oto, the platform assistant (December 2026). Answers come only from the knowledge base (server/assets/assistant),
 * never made up; every question is logged so head office can see what is missing. CPU only, no outside services.
 */

let engine: Engine | null = null;

const FALLBACK = {
  it: [
    'Mmm, questa non l’ho capita bene, {name}. Forse intendevi una di queste?',
    'Scusami {name}, non sono sicuro di aver capito. Te ne propongo alcune:',
    'Questa mi sfugge, {name}. Prova a dirmela in un altro modo, oppure scegli qui sotto:',
  ],
  en: [
    "Hmm, I didn't quite get that, {name}. Did you mean one of these?",
    "Sorry {name}, I'm not sure I understood. Here are a few ideas:",
    'That one escapes me, {name}. Try saying it another way, or pick below:',
  ],
};
/** A human "I didn't get it", with what was heard when it came by voice (often a word heard wrong). */
function ownerFallback(lang: Lang, name: string, message: string, via: 'text' | 'voice'): string {
  const list = FALLBACK[lang];
  const line = list[Math.floor(Math.random() * list.length)]!.replace(/ ?\{name\}/, name ? ` ${name}` : '').replace(/ ,/, ',').replace(/,\s*([.?!:])/, '$1');
  if (via === 'voice') return lang === 'en' ? `I heard "${message}", but I'm not sure what you meant. Was it one of these?` : `Ho sentito «${message}», ma non sono sicuro di cosa intendevi. Era una di queste?`;
  return line;
}
export function assistantEngine(): Engine {
  if (!engine) engine = new Engine(loadKnowledge());
  return engine;
}

/** Codice fiscale, emails and phone numbers typed into a question are not kept. */
export function redact(text: string): string {
  return text
    .replace(/\b[A-Za-z]{6}\d{2}[A-Za-z]\d{2}[A-Za-z]\d{3}[A-Za-z]\b/g, '[codice fiscale]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\+?\d[\d\s./-]{6,}\d/g, '[numero]');
}

async function personOf(ctx: AppContext, actor: Actor, lang: Lang = actor.locale === 'en' ? 'en' : 'it'): Promise<Person> {
  const roles = [...new Set(actor.assignments.filter((a) => !a.shopView).map((a) => a.role))];
  const owner = isOwner(actor);
  const canCentre = actor.assignments.some((a) => CENTRE_ROLES.includes(a.role));
  const canHq = roles.some((r) => HQ_ROLES.includes(r));
  let shopName: string | null = null;
  if (actor.activeLocationId && canCentre) {
    const [l] = await ctx.db.select({ name: locations.name }).from(locations).where(eq(locations.id, actor.activeLocationId));
    shopName = l?.name ?? null;
  }
  // "muddsir_khuwaja", an email or capitals become a name to greet ("Muddsir"), never with an underscore.
  const fullName = tidyName(actor.name) || actor.name.trim();
  return {
    firstName: greetName(actor.name),
    fullName,
    audience: owner ? 'owner' : canHq ? 'hq' : 'shop',
    isOwner: owner,
    inShopView: !!actor.shopViewLocationId,
    shopName,
    roleLabels: roles.map((r) => (lang === 'en' ? ROLE_LABELS_EN : ROLE_LABELS)[r] ?? r),
    lang,
    canCentre,
    canHq,
  };
}

const OUTCOME: Record<Reply['kind'], string> = {
  answer: 'answered',
  clarify: 'clarify',
  suggest: 'suggested',
  none: 'unanswered',
  out_of_scope: 'out_of_scope',
  smalltalk: 'smalltalk',
  more: 'more',
  related: 'related',
  command: 'command',
};

const Ask = z.object({
  message: z.string().trim().max(500).default(''),
  /** A choice the person tapped (an entry id): answered directly. */
  pick: z.string().max(80).optional(),
  via: z.enum(['text', 'voice']).default('text'),
  /**
   * The language the person chose for talking (the microphone's IT / EN). Spoken: the answer is in this language
   * (the browser has already heard the words in it). Typed: the words decide, and this only breaks a tie.
   */
  lang: z.enum(['it', 'en']).optional(),
  /** Other ways the browser heard the same words (speech only): tried when the first one is not understood. */
  alternatives: z.array(z.string().trim().max(300)).max(5).optional(),
  page: z.string().max(200).optional(),
  context: z
    .object({
      last: z.string().max(80).nullish(),
      options: z.array(z.string().max(80)).max(6).optional(),
      /** The Owner's last command and its list (for "aprilo", "il secondo", "e il mese scorso?"). */
      cmd: z
        .object({
          intent: z.string().max(60).nullish(),
          items: z.array(z.string().max(300)).max(10).optional(),
        })
        .optional(),
    })
    .optional(),
});

export function registerAssistantRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db } = ctx;

  const canReview = (actor: Actor) => isOwner(actor) || hasPermission(actor, 'settings.manage');

  /** The first message when the chat opens. */
  r.get('/api/assistant/hello', { schema: { querystring: z.object({ page: z.string().max(200).optional() }) } }, async (req) => {
    const actor = actorOf(req);
    const person = await personOf(ctx, actor);
    const lang: Lang = actor.locale === 'en' ? 'en' : 'it';
    return { reply: { ...hello(assistantEngine(), person, req.query.page, new Date(), lang), lang }, name: person.firstName, commands: person.isOwner };
  });

  /** Everything Oto knows, by section, for this person ("Argomenti"). */
  r.get('/api/assistant/topics', { schema: { querystring: z.object({ page: z.string().max(200).optional() }) } }, async (req) => {
    const person = await personOf(ctx, actorOf(req));
    const sections = topics(assistantEngine(), person, req.query.page);
    return { sections, total: sections.reduce((n, x) => n + x.topics.length, 0) };
  });

  r.post('/api/assistant/ask', { schema: { body: Ask }, config: { rateLimit: { max: ctx.config.NODE_ENV === 'test' ? 1000 : 40, timeWindow: '1 minute' } } }, async (req) => {
    const actor = actorOf(req);
    const { message, pick, via, page, context } = req.body;
    const uiLang: Lang = actor.locale === 'en' ? 'en' : 'it';
    const lang: Lang = via === 'voice' && req.body.lang ? req.body.lang : detectLang(message, req.body.lang ?? uiLang);
    const person = await personOf(ctx, actor, lang);
    const eng = assistantEngine();
    let reply: Reply;
    let asked = message;
    /** Set when one of the other hearings was the one understood (the caption shows it). */
    let heard: string | undefined;
    if (pick) {
      const e = eng.byId.get(pick);
      if (!e) throw notFound();
      reply = answer(eng, e, person, { confidence: 1 });
      asked = message || e.title;
    } else {
      // The Owner's commands first (open, enter a shop, live numbers…); then the knowledge base.
      const tz = ctx.config.TIME_ZONE;
      const command = (text: string) =>
        runCommand({
          text,
          person: { firstName: person.firstName, inShopView: person.inShopView, shopName: person.shopName },
          userId: actor.userId,
          uiLang,
          lang,
          today: todayIn(tz),
          hour: Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(new Date())),
          ctx: context?.cmd ?? undefined,
          call: caller(app, req),
        }).catch((err: unknown) => {
          req.log.warn({ err }, 'assistant command failed');
          return null;
        });
      let done = person.isOwner && message ? await command(message) : null;
      const kbContext = { last: context?.last ?? null, options: context?.options ?? [] };
      // Spoken: the browser's other hearings of the same words ("tratta tive" → "trattative").
      const others = via === 'voice' ? [...new Set(req.body.alternatives ?? [])].filter((a) => a && fold(a) !== fold(message)).slice(0, 4) : [];
      if (!done && person.isOwner) {
        for (const alt of others) {
          const cmd = await command(alt);
          if (cmd) {
            done = cmd;
            heard = alt;
            break;
          }
        }
      }
      // No rule fits: the nearest command. Clearly one → done; probably one → "Intendevi…?" below.
      let guess = null as ReturnType<typeof guessCommand>;
      if (!done && person.isOwner && message) {
        const shopWords = await shopWordsFor(caller(app, req)).catch(() => undefined);
        guess = guessCommand(message, { shopWords });
        for (const alt of others) if (!guess?.act && !guess?.ask) guess = guessCommand(alt, { shopWords }) ?? guess;
        if (guess?.act) done = await command(lang === 'en' ? guess.act.en : guess.act.it);
      }
      let kb = done ? null : respond(eng, person, message, kbContext, page);
      if (!done && kb && (kb.kind === 'none' || kb.kind === 'out_of_scope')) {
        for (const alt of others) {
          const r = respond(eng, person, alt, kbContext, page);
          if (r.kind !== 'none' && r.kind !== 'out_of_scope') {
            kb = r;
            heard = alt;
            break;
          }
        }
      }
      if (heard) asked = heard;
      if (done) {
        reply = { kind: 'command', text: done.text, feedback: false, command: done, confidence: 1 };
      } else {
        reply = kb ?? respond(eng, person, message, kbContext, page);
        // The knowledge base has nothing sure to say (nothing, or a choice it is not confident about).
        // (For the Owner a weak answer too: his sentences without "how / why" are mostly about doing, and the question
        // "Intendevi…?" costs one word.)
        const unsure =
          reply.kind === 'none' || reply.kind === 'out_of_scope' || ((reply.kind === 'suggest' || reply.kind === 'clarify' || reply.kind === 'answer') && (reply.confidence ?? 1) < 0.7);
        if (person.isOwner && unsure && guess?.ask) {
          // Probably this one: ask, and "sì" does it.
          const say = lang === 'en' ? guess.ask.en : guess.ask.it;
          const nearSay = guess.near.filter((c) => c !== guess!.ask).map((c) => (lang === 'en' ? c.en : c.it));
          const text = lang === 'en' ? `Did you mean "${say}"? Say "yes", or pick below.` : `Intendevi «${say}»? Dimmi «sì», oppure scegli qui sotto.`;
          reply = { kind: 'command', text, feedback: false, confidence: 0.5, command: { intent: 'guess', lang, text, guess: say, suggest: [say, ...nearSay].slice(0, 3) } };
        } else if (person.isOwner && (reply.kind === 'none' || reply.kind === 'out_of_scope')) {
          // Nothing understood: a kind "did you mean…?" with the closest commands (or a few useful ones).
          const near = reply.kind === 'none' ? (reply.options ?? []).slice(0, 2) : [];
          const closest = (guess?.near ?? []).map((c) => (lang === 'en' ? c.en : c.it));
          const suggest = [...closest, ...nearCommands(message, lang).filter((x) => !closest.includes(x))].slice(0, 3);
          reply = { ...reply, text: ownerFallback(lang, person.firstName, message, via), suggest, options: near };
        }
      }
    }
    const clean = redact(asked).slice(0, 500);
    const [row] = await db
      .insert(assistantMessages)
      .values({
        userId: actor.userId,
        locationId: actor.activeLocationId,
        text: clean || '(vuoto)',
        normalized: fold(clean).slice(0, 300) || '-',
        outcome: pick ? 'picked' : OUTCOME[reply.kind],
        entryId: reply.entryId ?? null,
        confidence: reply.confidence ?? null,
        via,
        page: page ?? null,
      })
      .returning({ id: assistantMessages.id });
    return { reply: { ...reply, lang: reply.command?.lang ?? lang }, messageId: row!.id, ...(heard ? { heard } : {}) };
  });

  /** The Owner's "Sì" or "No" on a confirmation card. */
  r.post('/api/assistant/confirm', { schema: { body: z.object({ token: z.string().uuid(), yes: z.boolean() }) } }, async (req) => {
    const actor = actorOf(req);
    if (!isOwner(actor)) throw forbidden();
    const done = await confirmCommand(req.body.token, actor.userId, req.body.yes, caller(app, req));
    return { reply: { kind: 'command', text: done.text, feedback: false, command: done } satisfies Reply };
  });

  /** 👍 / 👎 on an answer. */
  r.post('/api/assistant/feedback', { schema: { body: z.object({ messageId: z.string().uuid(), helpful: z.boolean() }) } }, async (req) => {
    const actor = actorOf(req);
    const res = await db
      .update(assistantMessages)
      .set({ helpful: req.body.helpful, resolvedAt: null })
      .where(and(eq(assistantMessages.id, req.body.messageId), eq(assistantMessages.userId, actor.userId)))
      .returning({ id: assistantMessages.id });
    if (!res.length) throw notFound();
    return { ok: true };
  });

  /**
   * For head office: the questions Oto could not answer well (no answer, only suggestions, or 👎), grouped by how
   * they were asked, most frequent first. Shown in "Domande all’assistente".
   */
  r.get('/api/assistant/questions', { schema: { querystring: z.object({ view: z.enum(['open', 'all']).default('open') }) } }, async (req) => {
    const actor = actorOf(req);
    if (!canReview(actor)) throw forbidden();
    const weak = sql`(${assistantMessages.outcome} in ('unanswered','suggested','clarify') or ${assistantMessages.helpful} = false)`;
    const where = req.query.view === 'open' ? and(weak, isNull(assistantMessages.resolvedAt)) : weak;
    const rows = await db
      .select({
        normalized: assistantMessages.normalized,
        text: sql<string>`(array_agg(${assistantMessages.text} order by ${assistantMessages.createdAt} desc))[1]`,
        count: sql<number>`count(*)::int`,
        last: sql<Date>`max(${assistantMessages.createdAt})`,
        outcomes: sql<string[]>`array_agg(distinct ${assistantMessages.outcome})`,
        unhelpful: sql<number>`count(*) filter (where ${assistantMessages.helpful} = false)::int`,
        voice: sql<number>`count(*) filter (where ${assistantMessages.via} = 'voice')::int`,
        entryId: sql<string | null>`(array_agg(${assistantMessages.entryId} order by ${assistantMessages.createdAt} desc))[1]`,
        resolved: sql<boolean>`bool_and(${assistantMessages.resolvedAt} is not null)`,
      })
      .from(assistantMessages)
      .where(where)
      .groupBy(assistantMessages.normalized)
      .orderBy(desc(sql`count(*)`), desc(sql`max(${assistantMessages.createdAt})`))
      .limit(300);
    const [stats] = await db
      .select({
        total: sql<number>`count(*) filter (where ${assistantMessages.outcome} <> 'smalltalk')::int`,
        answered: sql<number>`count(*) filter (where ${assistantMessages.outcome} in ('answered','picked','more','command'))::int`,
        unanswered: sql<number>`count(*) filter (where ${assistantMessages.outcome} = 'unanswered')::int`,
        helpful: sql<number>`count(*) filter (where ${assistantMessages.helpful} = true)::int`,
        unhelpful: sql<number>`count(*) filter (where ${assistantMessages.helpful} = false)::int`,
      })
      .from(assistantMessages)
      .where(sql`${assistantMessages.createdAt} > now() - interval '30 days'`);
    const eng = assistantEngine();
    return {
      knowledge: { entries: eng.entries.length, questions: eng.questionCount },
      stats,
      items: rows.map((x) => ({ ...x, entryTitle: x.entryId ? eng.byId.get(x.entryId)?.title ?? null : null })),
    };
  });

  /** Marks a question (every time it was asked that way) as handled. */
  r.post('/api/assistant/questions/resolve', { schema: { body: z.object({ normalized: z.array(z.string().max(300)).min(1).max(100) }) } }, async (req) => {
    const actor = actorOf(req);
    if (!canReview(actor)) throw forbidden();
    await db.update(assistantMessages).set({ resolvedAt: new Date() }).where(and(inArray(assistantMessages.normalized, req.body.normalized), isNull(assistantMessages.resolvedAt)));
    return { ok: true };
  });
}
