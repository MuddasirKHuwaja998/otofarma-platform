import { aliasedTable, and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { BUY_VIEWS, STALE_AFTER_DAYS, buyStepOf, nextBuyMove, previousBuyStatus, type DealStatus } from '@oto/shared';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import { deals, users } from '../../db/schema.js';
import { canOnDeal, dealScopeCondition, hasPermission, requirePermission } from '../../lib/access.js';

/**
 * "Shops I'm buying": every negotiation the person may see, on one simple page (Miko, December 2026: the full deal
 * file is too much to run day to day). Each shop comes with its step on the path, how long it has been there, the
 * next thing to do, the owner's contact, the last note, and what the person may do from here. The moves themselves
 * go through the deal endpoints, with all their rules.
 */
export function registerBuyingRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db } = ctx;

  r.get('/api/buying', { schema: { querystring: z.object({ view: z.enum(BUY_VIEWS).default('active'), q: z.string().trim().max(100).optional() }) } }, async (req) => {
    const actor = actorOf(req);
    requirePermission(actor, 'deal.view');
    const owner = aliasedTable(users, 'owner');
    const like = req.query.q ? `%${req.query.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
    const rows = await db
      .select({
        id: deals.id,
        number: deals.number,
        name: deals.name,
        businessType: deals.businessType,
        dealModel: deals.dealModel,
        town: deals.town,
        province: deals.province,
        regionId: deals.regionId,
        ownerId: deals.ownerId,
        ownerName: owner.name,
        stage: deals.stage,
        status: deals.status,
        priorStatus: deals.priorStatus,
        statusChangedAt: deals.statusChangedAt,
        nextActionText: deals.nextActionText,
        nextActionDue: deals.nextActionDue,
        lastActivityAt: deals.lastActivityAt,
        duplicateReview: deals.duplicateReview,
        closedAt: deals.closedAt,
        createdAt: deals.createdAt,
        lockVersion: deals.lockVersion,
        contact: sql<{ name: string; phone: string | null; email: string | null } | null>`(select json_build_object('name', p.name, 'phone', p.phone, 'email', p.email) from deal_parties p where p.deal_id = ${deals.id} and p.role = 'owner_contact' order by p.created_at limit 1)`,
        lastNote: sql<{ kind: string; body: string; at: string } | null>`(select json_build_object('kind', a.kind, 'body', a.body, 'at', a.occurred_at) from deal_activities a where a.deal_id = ${deals.id} and a.kind in ('call', 'meeting', 'email', 'note', 'decision') order by a.occurred_at desc limit 1)`,
      })
      .from(deals)
      .leftJoin(owner, eq(owner.id, deals.ownerId))
      .where(and(dealScopeCondition(actor, 'deal.view'), like ? or(ilike(deals.name, like), ilike(deals.town, like), ilike(deals.number, like), sql`exists (select 1 from deal_parties p where p.deal_id = ${deals.id} and p.name ilike ${like})`) : undefined))
      .orderBy(desc(deals.statusChangedAt))
      .limit(2000);

    const now = Date.now();
    const year = new Date().getFullYear();
    const items = rows.map((d) => {
      const status = d.status as DealStatus;
      const open = d.stage !== 'closed_won' && d.stage !== 'closed_lost';
      const paused = d.stage === 'on_hold';
      const overdue = open && !paused && !!d.nextActionDue && d.nextActionDue.getTime() < now;
      const stale = open && !paused && now - d.lastActivityAt.getTime() > STALE_AFTER_DAYS * 86400_000;
      const duplicate = d.duplicateReview === 'pending';
      const can = (p: Parameters<typeof canOnDeal>[2]) => canOnDeal(actor, d, p);
      const move = open && !paused && (can('deal.edit') || can('deal.advance'));
      const next = open && !paused ? nextBuyMove(status) : null;
      return {
        id: d.id,
        number: d.number,
        name: d.name,
        businessType: d.businessType,
        dealModel: d.dealModel,
        town: d.town,
        province: d.province,
        owner: d.ownerId ? { id: d.ownerId, name: d.ownerName } : null,
        stage: d.stage,
        status,
        priorStatus: d.priorStatus,
        step: buyStepOf(status),
        statusChangedAt: d.statusChangedAt,
        daysInStep: Math.max(0, Math.floor((now - d.statusChangedAt.getTime()) / 86400_000)),
        nextActionText: d.nextActionText,
        nextActionDue: d.nextActionDue,
        contact: d.contact,
        lastNote: d.lastNote,
        closedAt: d.closedAt,
        createdAt: d.createdAt,
        lockVersion: d.lockVersion,
        open,
        paused,
        flags: { overdue, stale, duplicate },
        next,
        previous: open && !paused ? previousBuyStatus(status) : null,
        can: {
          move: move && next !== 'complete',
          complete: open && !duplicate && can('deal.close'),
          pause: open && !paused && can('deal.hold'),
          close: open && can('deal.hold'),
          resume: !open || paused ? can('deal.reopen') || (paused && can('deal.hold')) : false,
          note: open && can('deal.edit'),
        },
      };
    });

    const active = items.filter((i) => i.open && !i.paused);
    const attention = active.filter((i) => i.flags.overdue || i.flags.stale || i.flags.duplicate);
    const counts = {
      active: active.length,
      attention: attention.length,
      agreement: active.filter((i) => i.status === 'agreement_approved' || i.status === 'financial_review').length,
      paused: items.filter((i) => i.paused).length,
      done: items.filter((i) => i.stage === 'closed_won').length,
      doneThisYear: items.filter((i) => i.stage === 'closed_won' && i.closedAt && i.closedAt.getFullYear() === year).length,
      closed: items.filter((i) => i.stage === 'closed_lost').length,
      byStep: Object.fromEntries(['registration', 'evaluation', 'mandate', 'financial', 'agreement'].map((s) => [s, active.filter((i) => i.step === s).length])),
      all: items.length,
    };
    const view = req.query.view;
    const shown =
      view === 'active'
        ? active
        : view === 'attention'
          ? attention
          : view === 'paused'
            ? items.filter((i) => i.paused)
            : view === 'done'
              ? items.filter((i) => i.stage === 'closed_won')
              : view === 'closed'
                ? items.filter((i) => i.stage === 'closed_lost')
                : items;
    return {
      counts,
      items: shown,
      canCreate: hasPermission(actor, 'deal.create'),
    };
  });
}
