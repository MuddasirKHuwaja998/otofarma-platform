import { CENTRE_ROLES, HQ_ROLES, greetName, tidyName } from '@oto/shared';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import { assistantMessages, locations } from '../../db/schema.js';
import { hasPermission, isOwner, type Actor } from '../../lib/access.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { answer, hello, respond, ROLE_LABELS, topics, type Person, type Reply } from './conversation.js';
import { Engine } from './engine.js';
import { loadKnowledge } from './knowledge.js';
import { fold } from './nlp.js';

/**
 * Oto, the platform assistant (December 2026). Answers come only from the knowledge base (server/assets/assistant),
 * never made up; every question is logged so head office can see what is missing. CPU only, no outside services.
 */

let engine: Engine | null = null;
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

async function personOf(ctx: AppContext, actor: Actor): Promise<Person> {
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
    roleLabels: roles.map((r) => ROLE_LABELS[r] ?? r),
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
};

const Ask = z.object({
  message: z.string().trim().max(500).default(''),
  /** A choice the person tapped (an entry id): answered directly. */
  pick: z.string().max(80).optional(),
  via: z.enum(['text', 'voice']).default('text'),
  page: z.string().max(200).optional(),
  context: z
    .object({
      last: z.string().max(80).nullish(),
      options: z.array(z.string().max(80)).max(6).optional(),
    })
    .optional(),
});

export function registerAssistantRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db } = ctx;

  const canReview = (actor: Actor) => isOwner(actor) || hasPermission(actor, 'settings.manage');

  /** The first message when the chat opens. */
  r.get('/api/assistant/hello', { schema: { querystring: z.object({ page: z.string().max(200).optional() }) } }, async (req) => {
    const person = await personOf(ctx, actorOf(req));
    return { reply: hello(assistantEngine(), person, req.query.page), name: person.firstName };
  });

  /** Everything Oto knows, by section, for this person ("Argomenti"). */
  r.get('/api/assistant/topics', { schema: { querystring: z.object({ page: z.string().max(200).optional() }) } }, async (req) => {
    const person = await personOf(ctx, actorOf(req));
    const sections = topics(assistantEngine(), person, req.query.page);
    return { sections, total: sections.reduce((n, x) => n + x.topics.length, 0) };
  });

  r.post('/api/assistant/ask', { schema: { body: Ask }, config: { rateLimit: { max: ctx.config.NODE_ENV === 'test' ? 1000 : 40, timeWindow: '1 minute' } } }, async (req) => {
    const actor = actorOf(req);
    const person = await personOf(ctx, actor);
    const eng = assistantEngine();
    const { message, pick, via, page, context } = req.body;
    let reply: Reply;
    let asked = message;
    if (pick) {
      const e = eng.byId.get(pick);
      if (!e) throw notFound();
      reply = answer(eng, e, person, { confidence: 1 });
      asked = message || e.title;
    } else {
      reply = respond(eng, person, message, { last: context?.last ?? null, options: context?.options ?? [] }, page);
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
    return { reply, messageId: row!.id };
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
        answered: sql<number>`count(*) filter (where ${assistantMessages.outcome} in ('answered','picked','more'))::int`,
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
