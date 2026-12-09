import { aliasedTable, and, asc, desc, eq, gt, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { ACTIVE_STAGES, DEAL_STATUSES, EXPIRY_WARNING_DAYS, HQ_ROLES, STAGES, WORKING_STATUSES } from '@oto/shared';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import {
  approvals,
  assignments,
  brands,
  checklistTemplates,
  dealParties,
  deals,
  dealSites,
  diligenceItems,
  notifications,
  offerVersions,
  locations,
  regions,
  supplyRequestLines,
  supplyRequests,
  users,
  screenings,
  teleConsults,
  reservations,
} from '../../db/schema.js';
import { hqCommissionCounts } from '../commissions/queries.js';
import { dealScopeCondition, hasGlobalPermission, hasPermission, locationScopeCondition } from '../../lib/access.js';
import { addDays, todayIn } from '../../lib/platform.js';
import { avatarUrls } from '../people/avatars.js';

export function registerWorkspaceRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  /** Reference data for forms and pickers. People lists are limited to head-office staff. */
  r.get('/api/meta', async (req) => {
    const actor = actorOf(req);
    const [regionRows, brandRows, templates] = await Promise.all([
      db.select().from(regions).orderBy(regions.name),
      db.select().from(brands).orderBy(brands.name),
      db
        .select({ id: checklistTemplates.id, name: checklistTemplates.name, dealModel: checklistTemplates.dealModel, active: checklistTemplates.active })
        .from(checklistTemplates)
        .where(eq(checklistTemplates.active, true))
        .orderBy(checklistTemplates.name),
    ]);
    const isHq = actor.assignments.some((a) => HQ_ROLES.includes(a.role));
    let people: { id: string; name: string; roles: string[]; avatarUrl: string | null }[] = [];
    if (isHq) {
      const rows = await db
        .select({ id: users.id, name: users.name, role: assignments.role })
        .from(users)
        .innerJoin(assignments, eq(assignments.userId, users.id))
        .where(and(eq(users.status, 'active'), isNull(assignments.revokedAt), inArray(assignments.role, HQ_ROLES as string[])))
        .orderBy(users.name);
      const photos = await avatarUrls(db);
      const map = new Map<string, { id: string; name: string; roles: string[]; avatarUrl: string | null }>();
      for (const row of rows) {
        const e = map.get(row.id) ?? { id: row.id, name: row.name, roles: [], avatarUrl: photos.get(row.id) ?? null };
        if (!e.roles.includes(row.role)) e.roles.push(row.role);
        map.set(row.id, e);
      }
      people = [...map.values()];
    }
    return { regions: regionRows, brands: brandRows, checklistTemplates: templates, people, timeZone: config.TIME_ZONE, currency: 'EUR' };
  });

  /** Sign-in home: what needs a decision, what is overdue, what expires soon. */
  r.get('/api/home', async (req) => {
    const actor = actorOf(req);
    const now = new Date();
    const today = todayIn(config.TIME_ZONE);
    const canDeals = hasPermission(actor, 'deal.view');
    const scope = dealScopeCondition(actor, 'deal.view');
    const owner = aliasedTable(users, 'owner');

    const empty = Promise.resolve([] as never[]);
    const [myActions, overdue, expiring, awaiting, stageCounts, duplicates, myReviews] = await Promise.all([
      canDeals
        ? db
            .select({ id: deals.id, number: deals.number, name: deals.name, stage: deals.stage, status: deals.status, nextActionText: deals.nextActionText, nextActionDue: deals.nextActionDue })
            .from(deals)
            .where(and(scope, or(eq(deals.nextActionOwnerId, actor.userId), and(isNull(deals.nextActionOwnerId), eq(deals.ownerId, actor.userId))), inArray(deals.stage, [...ACTIVE_STAGES, 'on_hold'])))
            .orderBy(asc(deals.nextActionDue))
            .limit(8)
        : empty,
      canDeals
        ? db
            .select({ id: deals.id, number: deals.number, name: deals.name, stage: deals.stage, status: deals.status, nextActionText: deals.nextActionText, nextActionDue: deals.nextActionDue, ownerName: owner.name })
            .from(deals)
            .leftJoin(owner, eq(owner.id, deals.ownerId))
            .where(and(scope, lt(deals.nextActionDue, now), inArray(deals.stage, [...ACTIVE_STAGES])))
            .orderBy(asc(deals.nextActionDue))
            .limit(8)
        : empty,
      canDeals
        ? db
            .select({ id: deals.id, number: deals.number, name: deals.name, versionNo: offerVersions.versionNo, validUntil: offerVersions.validUntil, status: offerVersions.status })
            .from(offerVersions)
            .innerJoin(deals, eq(deals.id, offerVersions.dealId))
            .where(
              and(
                scope,
                inArray(offerVersions.status, ['approved', 'issued']),
                sql`${offerVersions.validUntil} between ${today}::date and ${addDays(today, EXPIRY_WARNING_DAYS)}::date`,
                inArray(deals.stage, ['offer', 'final_agreement']),
              ),
            )
            .orderBy(asc(offerVersions.validUntil))
            .limit(8)
        : empty,
      db
        .select({ id: approvals.id, dealId: deals.id, number: deals.number, name: deals.name, versionId: offerVersions.id, versionNo: offerVersions.versionNo, amountCents: approvals.amountCents, createdAt: approvals.createdAt })
        .from(approvals)
        .innerJoin(deals, eq(deals.id, approvals.dealId))
        .innerJoin(offerVersions, eq(offerVersions.id, approvals.subjectId))
        .where(and(eq(approvals.approverId, actor.userId), eq(approvals.status, 'pending')))
        .orderBy(asc(approvals.createdAt))
        .limit(8),
      canDeals
        ? db.select({ stage: deals.stage, status: deals.status, n: sql<number>`count(*)::int` }).from(deals).where(scope).groupBy(deals.stage, deals.status)
        : empty,
      hasPermission(actor, 'deal.duplicate_review')
        ? db
            .select({ id: deals.id, number: deals.number, name: deals.name, town: deals.town })
            .from(deals)
            .where(and(dealScopeCondition(actor, 'deal.duplicate_review'), eq(deals.duplicateReview, 'pending')))
            .limit(8)
        : empty,
      hasPermission(actor, 'diligence.review')
        ? db
            .select({ id: diligenceItems.id, title: diligenceItems.title, status: diligenceItems.status, dueOn: diligenceItems.dueOn, dealId: deals.id, dealName: deals.name, number: deals.number })
            .from(diligenceItems)
            .innerJoin(deals, eq(deals.id, diligenceItems.dealId))
            .where(and(scope, eq(diligenceItems.reviewerId, actor.userId), inArray(diligenceItems.status, ['received', 'under_review'])))
            .orderBy(asc(diligenceItems.dueOn))
            .limit(8)
        : empty,
    ]);
    // Shops' materials requests: what waits for a decision, what waits for the warehouse, open problems.
    const approveScope = locationScopeCondition(actor, 'request.queue', locations);
    const shipScope = locationScopeCondition(actor, 'fulfilment.manage', locations);
    const canApprove = hasPermission(actor, 'request.queue');
    const canShip = hasPermission(actor, 'fulfilment.manage');
    const countSupply = (scope: SQL, cond: SQL) =>
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(supplyRequests)
        .innerJoin(locations, eq(locations.id, supplyRequests.locationId))
        .where(and(scope, cond))
        .then((r) => r[0]!.n);
    const [supToDecide, supToShip, supIssues, shopCounts] = await Promise.all([
      canApprove ? countSupply(approveScope, sql`${supplyRequests.status} = 'submitted'`) : Promise.resolve(0),
      canShip
        ? countSupply(
            shipScope,
            sql`${supplyRequests.status} in ('approved','in_delivery') and exists (select 1 from ${supplyRequestLines} where ${supplyRequestLines.requestId} = ${supplyRequests.id} and coalesce(${supplyRequestLines.qtyApproved},0) > ${supplyRequestLines.qtyShipped})`,
          )
        : Promise.resolve(0),
      canApprove ? countSupply(approveScope, sql`exists (select 1 from ${supplyRequestLines} where ${supplyRequestLines.requestId} = ${supplyRequests.id} and ${supplyRequestLines.qtyIssue} > 0)`) : Promise.resolve(0),
      hasPermission(actor, 'location.view')
        ? db
            .select({ status: locations.status, n: sql<number>`count(*)::int` })
            .from(locations)
            .where(locationScopeCondition(actor, 'location.view', locations))
            .groupBy(locations.status)
        : Promise.resolve([] as { status: string; n: number }[]),
    ]);
    const supplies = canApprove || canShip ? { toDecide: supToDecide, toShip: supToShip, issues: supIssues } : null;
    // Head-office clinical staff: the teleaudiology desk and this month's screenings across the network.
    let care: { teleWaiting: number; teleScheduled: number; teleInProgress: number; screeningsMonth: number; referMonth: number } | null = null;
    if (hasPermission(actor, 'tele.manage') || hasPermission(actor, 'clinical.view')) {
      const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
      const [[tc], [sc]] = await Promise.all([
        db
          .select({
            waiting: sql<number>`count(*) filter (where ${teleConsults.status} = 'requested')::int`,
            scheduled: sql<number>`count(*) filter (where ${teleConsults.status} = 'scheduled')::int`,
            inProgress: sql<number>`count(*) filter (where ${teleConsults.status} = 'in_progress')::int`,
          })
          .from(teleConsults)
          .innerJoin(locations, eq(locations.id, teleConsults.locationId))
          .where(locationScopeCondition(actor, 'tele.manage', locations)),
        db
          .select({ n: sql<number>`count(*)::int`, refer: sql<number>`count(*) filter (where ${screenings.outcome} = 'refer')::int` })
          .from(screenings)
          .innerJoin(locations, eq(locations.id, screenings.locationId))
          .where(and(locationScopeCondition(actor, 'clinical.view', locations), eq(screenings.status, 'completed'), gte(screenings.completedAt, monthStart))),
      ]);
      care = { teleWaiting: tc?.waiting ?? 0, teleScheduled: tc?.scheduled ?? 0, teleInProgress: tc?.inProgress ?? 0, screeningsMonth: sc?.n ?? 0, referMonth: sc?.refer ?? 0 };
    }
    // Head-office contracts office: reservations to verify and orders on their way.
    let contracts: { toReview: number; docsRequired: number; inProgress: number; readyToShip: number; delayed: number } | null = null;
    if (hasPermission(actor, 'reservation.review')) {
      const [row] = await db
        .select({
          toReview: sql<number>`count(*) filter (where ${reservations.status} in ('submitted','under_review'))::int`,
          docsRequired: sql<number>`count(*) filter (where ${reservations.status} = 'docs_required')::int`,
          inProgress: sql<number>`count(*) filter (where ${reservations.status} in ('approved','payment_pending','in_production','ready_to_ship','shipped','ready_for_delivery'))::int`,
          readyToShip: sql<number>`count(*) filter (where ${reservations.status} = 'ready_to_ship')::int`,
          // Still on the way after the expected date (module 05).
          delayed: sql<number>`count(*) filter (where ${reservations.status} in ('approved','payment_pending','in_production','ready_to_ship','shipped') and ${reservations.expectedDeliveryOn} < ${todayIn(config.TIME_ZONE)})::int`,
        })
        .from(reservations)
        .innerJoin(locations, eq(locations.id, reservations.locationId))
        .where(locationScopeCondition(actor, 'reservation.review', locations));
      contracts = row ?? { toReview: 0, docsRequired: 0, inProgress: 0, readyToShip: 0, delayed: 0 };
    }
    // Head-office finance office: commissions to approve and to pay (module 06).
    const commissions = hasPermission(actor, 'commission.manage') ? await hqCommissionCounts(db, locationScopeCondition(actor, 'commission.manage', locations)) : null;
    const shops = hasPermission(actor, 'location.view') ? Object.fromEntries(shopCounts.map((c) => [c.status, c.n])) : null;
    const counts = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<string, number>;
    const statusCounts = Object.fromEntries(DEAL_STATUSES.map((s) => [s, 0])) as Record<string, number>;
    for (const row of stageCounts as { stage: string; status: string; n: number }[]) {
      counts[row.stage] = (counts[row.stage] ?? 0) + row.n;
      statusCounts[row.status] = (statusCounts[row.status] ?? 0) + row.n;
    }
    return {
      myActions,
      overdue,
      expiring,
      awaiting,
      duplicates,
      myReviews,
      counts,
      statusCounts,
      totals: {
        open: ACTIVE_STAGES.reduce((s, k) => s + (counts[k] ?? 0), 0),
        onHold: counts.on_hold ?? 0,
        signed: counts.signed ?? 0,
        won: counts.closed_won ?? 0,
        // Miko's view: negotiations under way, registrations nobody has looked at yet, and completed ones.
        working: WORKING_STATUSES.reduce((s, k) => s + (statusCounts[k] ?? 0), 0),
        newRegistrations: statusCounts.new ?? 0,
        suspended: statusCounts.suspended ?? 0,
        completed: (statusCounts.affiliation_completed ?? 0) + (statusCounts.acquisition_completed ?? 0),
      },
      isAdmin: hasGlobalPermission(actor, 'users.manage'),
      supplies,
      shops,
      care,
      contracts,
      commissions,
    };
  });

  /** Global search (Ctrl+K): permission-aware, using the same scope rule as every list. */
  r.get('/api/search', { schema: { querystring: z.object({ q: z.string().trim().min(2).max(100) }) } }, async (req) => {
    const actor = actorOf(req);
    const like = `%${req.query.q}%`;
    const results: { type: string; id: string; title: string; subtitle: string; link: string; stage?: string; dealStatus?: string; role?: string }[] = [];
    if (hasPermission(actor, 'deal.view')) {
      const scope = dealScopeCondition(actor, 'deal.view');
      const dealRows = await db
        .select({ id: deals.id, number: deals.number, name: deals.name, town: deals.town, stage: deals.stage, status: deals.status })
        .from(deals)
        .where(and(scope, or(ilike(deals.name, like), ilike(deals.number, like), ilike(deals.town, like), ilike(deals.vatNumber, like))))
        .orderBy(desc(deals.updatedAt))
        .limit(8);
      dealRows.forEach((d) => results.push({ type: 'deal', id: d.id, title: d.name, subtitle: d.town ? `${d.number} · ${d.town}` : d.number, stage: d.stage, dealStatus: d.status, link: `/hq/deals/${d.id}` }));
      const partyRows = await db
        .select({ id: dealParties.id, name: dealParties.name, role: dealParties.role, dealId: deals.id, dealName: deals.name, number: deals.number })
        .from(dealParties)
        .innerJoin(deals, eq(deals.id, dealParties.dealId))
        .where(and(scope, or(ilike(dealParties.name, like), ilike(dealParties.vatNumber, like))))
        .limit(6);
      partyRows.forEach((p) => results.push({ type: 'party', id: p.id, title: p.name, subtitle: `${p.number} ${p.dealName}`, role: p.role, link: `/hq/deals/${p.dealId}?tab=parties` }));
      const siteRows = await db
        .select({ id: dealSites.id, label: dealSites.label, addressLine: dealSites.addressLine, city: dealSites.city, dealId: deals.id, number: deals.number })
        .from(dealSites)
        .innerJoin(deals, eq(deals.id, dealSites.dealId))
        .where(and(scope, or(ilike(dealSites.addressLine, like), ilike(dealSites.city, like), ilike(dealSites.label, like))))
        .limit(6);
      siteRows.forEach((s) => results.push({ type: 'site', id: s.id, title: `${s.label} — ${s.addressLine}`, subtitle: `${s.city} · ${s.number}`, link: `/hq/deals/${s.dealId}?tab=sites` }));
    }
    if (hasPermission(actor, 'location.view')) {
      const locRows = await db
        .select({ id: locations.id, code: locations.code, name: locations.name, town: locations.town })
        .from(locations)
        .where(and(locationScopeCondition(actor, 'location.view', locations), or(ilike(locations.name, like), ilike(locations.code, like), ilike(locations.town, like))))
        .limit(6);
      locRows.forEach((l) => results.push({ type: 'location', id: l.id, title: l.name, subtitle: `${l.code} · ${l.town}`, link: `/hq/locations/${l.id}` }));
    }
    if (hasPermission(actor, 'request.queue') || hasPermission(actor, 'fulfilment.manage')) {
      const reqRows = await db
        .select({ id: supplyRequests.id, number: supplyRequests.number, status: supplyRequests.status, name: locations.name })
        .from(supplyRequests)
        .innerJoin(locations, eq(locations.id, supplyRequests.locationId))
        .where(and(or(locationScopeCondition(actor, 'request.queue', locations), locationScopeCondition(actor, 'fulfilment.manage', locations)), or(ilike(supplyRequests.number, like), ilike(locations.name, like))))
        .orderBy(desc(supplyRequests.createdAt))
        .limit(6);
      reqRows.forEach((r) => results.push({ type: 'supply', id: r.id, title: `${r.number} · ${r.name}`, subtitle: r.status, link: `/hq/requests/${r.id}` }));
    }
    if (hasGlobalPermission(actor, 'users.manage')) {
      const userRows = await db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .where(or(ilike(users.name, like), ilike(users.email, like)))
        .limit(5);
      userRows.forEach((u) => results.push({ type: 'user', id: u.id, title: u.name, subtitle: u.email, link: `/hq/users?user=${u.id}` }));
    }
    return { results };
  });

  // --- Notifications (in-app) ------------------------------------------------------------

  r.get('/api/notifications', async (req) => {
    const actor = actorOf(req);
    const rows = await db.select().from(notifications).where(eq(notifications.userId, actor.userId)).orderBy(desc(notifications.createdAt)).limit(50);
    const [{ unread }] = (await db
      .select({ unread: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, actor.userId), isNull(notifications.readAt)))) as [{ unread: number }];
    return { items: rows, unread };
  });

  r.post('/api/notifications/read', { schema: { body: z.object({ ids: z.array(z.string().uuid()).max(100).optional() }) } }, async (req) => {
    const actor = actorOf(req);
    const conds = [eq(notifications.userId, actor.userId), isNull(notifications.readAt)];
    if (req.body.ids?.length) conds.push(inArray(notifications.id, req.body.ids));
    await db.update(notifications).set({ readAt: new Date() }).where(and(...conds));
    return { ok: true };
  });

  void gt;
}
