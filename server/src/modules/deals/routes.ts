import { aliasedTable, and, asc, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  ACTIVE_STAGES,
  BUSINESS_TYPES,
  COMPLETED_STATUSES,
  DEAL_MODELS,
  DEAL_STATUSES,
  INTAKE_SPACE,
  INTAKE_SPACE_TYPES,
  WORKING_STATUSES,
  laterStatus,
  statusForStage,
  type DealStatus,
  DILIGENCE_DONE,
  EXPIRY_WARNING_DAYS,
  isValidPartitaIva,
  MANUAL_ACTIVITY_KINDS,
  NEXT_STAGE,
  PAUSABLE_STAGES,
  STAGES,
  STALE_AFTER_DAYS,
  regionForProvince,
  roleHas,
  type Stage,
} from '@oto/shared';
import { actorOf, idempotencyKey, typed, type App, type AppContext } from '../../context.js';
import {
  agreementSignatories,
  approvals,
  assignments,
  brands,
  checklistTemplateItems,
  checklistTemplates,
  dealActivities,
  dealConditions,
  dealParties,
  deals,
  dealSites,
  diligenceItems,
  documents,
  locations,
  offerVersions,
  regions,
  users,
} from '../../db/schema.js';
import type { Tx } from '../../db/client.js';
import {
  canOnDeal,
  canOnLocation,
  dealAssignments,
  dealScopeCondition,
  dealVisibility,
  requireOnDeal,
  requirePermission,
  type Actor,
} from '../../lib/access.js';
import { badRequest, blocked, forbidden, notFound } from '../../lib/errors.js';
import { assertLockVersion, audit, notify, runIdempotent, todayIn } from '../../lib/platform.js';
import { unmetToAdvance } from './gates.js';
import { bumpDeal, findDuplicates, gateBundle, loadDealFor, nextDealNumber, type DealRow } from './service.js';
import { registerDealSubRoutes } from './subroutes.js';

const uuid = z.string().uuid();
const optText = (max = 500) => z.string().trim().max(max).nullable().optional();
const isoDate = z.string().date();

export async function logActivity(
  tx: Tx,
  dealId: string,
  actor: Actor | null,
  kind: string,
  body: string,
  data?: Record<string, unknown>,
  occurredAt?: Date,
) {
  await tx.insert(dealActivities).values({ dealId, kind, body, actorId: actor?.userId ?? null, data: data ?? null, occurredAt: occurredAt ?? new Date() });
}

/** Users holding a permission for this deal's scope (used to route notifications). */
export async function usersWithDealPermission(tx: Tx, deal: Pick<DealRow, 'id' | 'regionId' | 'ownerId'>, perm: Parameters<typeof roleHas>[1]) {
  const rows = await tx.select().from(assignments).where(sql`${assignments.revokedAt} is null and (${assignments.validTo} is null or ${assignments.validTo} >= current_date)`);
  return [
    ...new Set(
      rows
        .filter((a) => roleHas(a.role as never, perm))
        .filter((a) => a.scopeKind === 'all' || (a.scopeKind === 'region' && a.scopeId === deal.regionId) || (a.scopeKind === 'deal' && a.scopeId === deal.id))
        .map((a) => a.userId),
    ),
  ];
}

const DealCreate = z.object({
  name: z.string().trim().min(2).max(160),
  businessType: z.enum(BUSINESS_TYPES),
  town: z.string().trim().min(2).max(80),
  province: optText(4),
  regionId: uuid.nullable().optional(),
  brandId: uuid.nullable().optional(),
  leadSource: optText(120),
  referrer: optText(120),
  vatNumber: optText(20),
  ownerId: uuid.nullable().optional(),
  nextActionText: z.string().trim().min(2).max(300),
  nextActionDue: z.coerce.date(),
  ownerContact: z.object({
    name: z.string().trim().min(2).max(120),
    phone: optText(40),
    email: z.string().trim().email().max(200).nullable().optional().or(z.literal('').transform(() => null)),
  }),
  sites: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(120),
        addressLine: z.string().trim().min(3).max(200),
        city: z.string().trim().min(2).max(80),
        province: optText(4),
        postcode: optText(10),
      }),
    )
    .max(50)
    .default([]),
});

const DealUpdate = z.object({
  lockVersion: z.number().int(),
  name: z.string().trim().min(2).max(160).optional(),
  businessType: z.enum(BUSINESS_TYPES).nullable().optional(),
  dealModel: z.enum(DEAL_MODELS).nullable().optional(),
  town: z.string().trim().min(2).max(80).optional(),
  province: optText(4),
  regionId: uuid.nullable().optional(),
  brandId: uuid.nullable().optional(),
  leadSource: optText(120),
  referrer: optText(120),
  vatNumber: optText(20),
  rationale: optText(4000),
  siteVisitOn: isoDate.nullable().optional(),
  nextMeetingAt: z.coerce.date().nullable().optional(),
  nextActionText: z.string().trim().min(2).max(300).optional(),
  nextActionDue: z.coerce.date().optional(),
  nextActionOwnerId: uuid.nullable().optional(),
  ownerId: uuid.optional(),
  spaceAvailability: z.enum(INTAKE_SPACE).nullable().optional(),
  spaceType: z.enum(INTAKE_SPACE_TYPES).nullable().optional(),
  spaceAreaM2: z.number().int().min(1).max(100_000).nullable().optional(),
});

/** Filters shared by the list, the board and the Excel / CSV export. */
export const DealListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  stage: z.string().optional(),
  /** One or more of Miko's statuses, comma separated. */
  status: z.string().optional(),
  ownerId: uuid.optional(),
  regionId: uuid.optional(),
  brandId: uuid.optional(),
  dealModel: z.enum(DEAL_MODELS).optional(),
  businessType: z.enum(BUSINESS_TYPES).optional(),
  town: z.string().trim().max(80).optional(),
  province: z.string().trim().toUpperCase().max(4).optional(),
  /** "any": a dedicated space or the entire premises. */
  space: z.enum(['dedicated', 'entire', 'any']).optional(),
  /** Registration (creation) date, in the company's time zone. */
  createdFrom: isoDate.optional(),
  createdTo: isoDate.optional(),
  nextActionFrom: isoDate.optional(),
  nextActionTo: isoDate.optional(),
  include: z.enum(['open', 'all']).default('all'),
  sort: z.enum(['next_action', 'updated', 'name', 'created']).default('next_action'),
});
export type DealListFilters = z.infer<typeof DealListQuery>;

/** The SQL conditions for a list query, always limited to what the person may see. */
export function dealListConditions(actor: Actor, q: DealListFilters, timeZone: string) {
  const stages = q.stage ? q.stage.split(',').filter((x): x is Stage => (STAGES as readonly string[]).includes(x)) : [];
  const statuses = q.status ? q.status.split(',').filter((x): x is DealStatus => (DEAL_STATUSES as readonly string[]).includes(x)) : [];
  const localDay = sql`(${deals.createdAt} at time zone ${timeZone})::date`;
  return [
    dealScopeCondition(actor, 'deal.view'),
    stages.length ? inArray(deals.stage, stages) : undefined,
    statuses.length ? inArray(deals.status, statuses) : undefined,
    q.include === 'open' ? inArray(deals.stage, [...ACTIVE_STAGES, 'on_hold']) : undefined,
    q.ownerId ? eq(deals.ownerId, q.ownerId) : undefined,
    q.regionId ? eq(deals.regionId, q.regionId) : undefined,
    q.brandId ? eq(deals.brandId, q.brandId) : undefined,
    q.dealModel ? eq(deals.dealModel, q.dealModel) : undefined,
    q.businessType ? eq(deals.businessType, q.businessType) : undefined,
    q.town ? ilike(deals.town, `%${q.town}%`) : undefined,
    q.province ? eq(deals.province, q.province) : undefined,
    q.space === 'any' ? inArray(deals.spaceAvailability, ['dedicated', 'entire']) : q.space ? eq(deals.spaceAvailability, q.space) : undefined,
    q.createdFrom ? sql`${localDay} >= ${q.createdFrom}::date` : undefined,
    q.createdTo ? sql`${localDay} <= ${q.createdTo}::date` : undefined,
    q.nextActionFrom ? gte(deals.nextActionDue, new Date(`${q.nextActionFrom}T00:00:00Z`)) : undefined,
    q.nextActionTo ? lte(deals.nextActionDue, new Date(`${q.nextActionTo}T23:59:59Z`)) : undefined,
    q.q
      ? or(
          ilike(deals.name, `%${q.q}%`),
          ilike(deals.number, `%${q.q}%`),
          ilike(deals.town, `%${q.q}%`),
          sql`exists (select 1 from ${dealParties} p where p.deal_id = ${deals.id} and (p.name ilike ${`%${q.q}%`} or p.vat_number ilike ${`%${q.q}%`} or p.email ilike ${`%${q.q}%`}))`,
        )
      : undefined,
  ].filter(Boolean);
}

export function dealListOrder(q: DealListFilters) {
  return q.sort === 'updated' ? [desc(deals.updatedAt)] : q.sort === 'name' ? [asc(deals.name)] : q.sort === 'created' ? [desc(deals.createdAt)] : [asc(deals.nextActionDue)];
}

// --- Status changes ---------------------------------------------------------------------------------
// Pausing, closing, completing and reopening move the formal stage too, so the two never disagree.

const isOpenStage = (stage: string) => (PAUSABLE_STAGES as readonly string[]).includes(stage);

async function holdDeal(tx: Tx, actor: Actor, deal: DealRow, input: { reason: string; reviewOwnerId: string; reviewOn: string }) {
  if (!isOpenStage(deal.stage)) throw blocked('This deal cannot be put on hold');
  const updated = await bumpDeal(tx, deal.id, actor.userId, {
    stage: 'on_hold',
    priorStage: deal.stage,
    status: 'suspended',
    priorStatus: deal.status,
    statusChangedAt: new Date(),
    holdReason: input.reason,
    holdReviewOwnerId: input.reviewOwnerId,
    holdReviewOn: input.reviewOn,
  });
  await logActivity(tx, deal.id, actor, 'stage_change', `Put on hold: ${input.reason}`, { from: deal.stage, to: 'on_hold', reviewOn: input.reviewOn, msg: 'held', params: { reason: input.reason } });
  await audit(tx, actor, { action: 'deal.held', entityType: 'deal', entityId: deal.id, dealId: deal.id, data: { from: deal.stage, status: deal.status } });
  await notify(tx, input.reviewOwnerId, { kind: 'hold_review', title: `Review held deal ${deal.name} by ${input.reviewOn}`, link: `/hq/deals/${deal.id}`, eventKey: `hold:${deal.id}:${updated.lockVersion}`, params: { deal: deal.name, date: input.reviewOn } });
  return updated;
}

async function loseDeal(tx: Tx, actor: Actor, deal: DealRow, input: { reason: string; decidedOn: string }) {
  if (!isOpenStage(deal.stage) && deal.stage !== 'on_hold') throw blocked('This deal cannot be closed as lost');
  const updated = await bumpDeal(tx, deal.id, actor.userId, {
    stage: 'closed_lost',
    priorStage: deal.stage === 'on_hold' ? deal.priorStage : deal.stage,
    status: 'closed',
    priorStatus: deal.status === 'suspended' ? deal.priorStatus : deal.status,
    statusChangedAt: new Date(),
    lostReason: input.reason,
    lostDecidedOn: input.decidedOn,
    closedAt: new Date(),
  });
  await cancelPendingApprovals(tx, deal.id);
  await logActivity(tx, deal.id, actor, 'stage_change', `Closed as lost: ${input.reason}`, { from: deal.stage, to: 'closed_lost', msg: 'lost', params: { reason: input.reason } });
  await audit(tx, actor, { action: 'deal.lost', entityType: 'deal', entityId: deal.id, dealId: deal.id, data: { from: deal.stage, status: deal.status } });
  return updated;
}

/** Back to work after a pause, a close or a completion: the formal stage and the status are restored. */
async function reopenDeal(tx: Tx, actor: Actor, deal: DealRow, note: string, toStatus?: DealStatus) {
  const restored = (deal.priorStage ?? 'prospect') as Stage;
  const status = toStatus ?? ((deal.priorStatus && (WORKING_STATUSES as readonly string[]).includes(deal.priorStatus) ? deal.priorStatus : statusForStage(restored)) as DealStatus);
  const updated = await bumpDeal(tx, deal.id, actor.userId, {
    stage: restored,
    priorStage: null,
    status,
    priorStatus: null,
    statusChangedAt: new Date(),
    holdReason: null,
    holdReviewOwnerId: null,
    holdReviewOn: null,
    lostReason: null,
    lostDecidedOn: null,
    closedAt: null,
  });
  await logActivity(tx, deal.id, actor, 'stage_change', `Reopened to ${restored}: ${note}`, { from: deal.stage, to: restored, msg: 'reopened', params: { to: restored, note } });
  await audit(tx, actor, { action: 'deal.reopened', entityType: 'deal', entityId: deal.id, dealId: deal.id, data: { from: deal.stage, to: restored, status } });
  return updated;
}

/** Who may reopen: anyone who may pause it, for a held deal; HQ for a lost or completed one. */
function requireReopen(actor: Actor, deal: DealRow) {
  if (deal.stage === 'on_hold') {
    if (!canOnDeal(actor, deal, 'deal.hold')) requireOnDeal(actor, deal, 'deal.reopen');
  } else if (deal.stage === 'closed_lost' || deal.stage === 'closed_won') {
    requireOnDeal(actor, deal, 'deal.reopen');
  } else {
    throw blocked('Only held, lost or completed deals can be reopened');
  }
}

/** Affiliation or acquisition completed: the deal is won. Confirmed by an authorised closer, with the date. */
async function completeDeal(tx: Tx, actor: Actor, deal: DealRow, input: { status: DealStatus; decidedOn: string; note?: string }) {
  if (!isOpenStage(deal.stage)) throw blocked('Reopen the deal before marking it completed');
  const updated = await bumpDeal(tx, deal.id, actor.userId, {
    stage: 'closed_won',
    priorStage: deal.stage,
    status: input.status,
    priorStatus: deal.status,
    statusChangedAt: new Date(),
    closedAt: new Date(`${input.decidedOn}T12:00:00Z`),
  });
  await cancelPendingApprovals(tx, deal.id);
  await logActivity(tx, deal.id, actor, 'stage_change', `${input.status === 'acquisition_completed' ? 'Acquisition' : 'Affiliation'} completed on ${input.decidedOn}${input.note ? `: ${input.note}` : ''}`, {
    from: deal.stage,
    to: 'closed_won',
    msg: input.note ? 'completedNote' : 'completed',
    params: { next: input.status, date: input.decidedOn, ...(input.note ? { note: input.note } : {}) },
  });
  await audit(tx, actor, { action: 'deal.completed', entityType: 'deal', entityId: deal.id, dealId: deal.id, data: { from: deal.stage, status: input.status, on: input.decidedOn } });
  return updated;
}

export function registerDealRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  // --- List and board ------------------------------------------------------------

  r.get('/api/deals', { schema: { querystring: DealListQuery } }, async (req) => {
    const actor = actorOf(req);
    requirePermission(actor, 'deal.view');
    const q = req.query;
    const owner = aliasedTable(users, 'owner');
    const rows = await db
      .select({
        id: deals.id,
        number: deals.number,
        name: deals.name,
        stage: deals.stage,
        priorStage: deals.priorStage,
        status: deals.status,
        priorStatus: deals.priorStatus,
        statusChangedAt: deals.statusChangedAt,
        businessType: deals.businessType,
        dealModel: deals.dealModel,
        town: deals.town,
        province: deals.province,
        regionId: deals.regionId,
        regionName: regions.name,
        brandId: deals.brandId,
        brandName: brands.name,
        ownerId: deals.ownerId,
        ownerName: owner.name,
        spaceAvailability: deals.spaceAvailability,
        spaceType: deals.spaceType,
        spaceAreaM2: deals.spaceAreaM2,
        nextActionText: deals.nextActionText,
        nextActionDue: deals.nextActionDue,
        lastActivityAt: deals.lastActivityAt,
        duplicateReview: deals.duplicateReview,
        lockVersion: deals.lockVersion,
        createdAt: deals.createdAt,
        updatedAt: deals.updatedAt,
        siteCount: sql<number>`(select count(*)::int from ${dealSites} s where s.deal_id = ${deals.id})`,
        pendingApprovals: sql<number>`(select count(*)::int from ${approvals} a where a.deal_id = ${deals.id} and a.status = 'pending')`,
        blockingItems: sql<number>`(select count(*)::int from ${diligenceItems} i where i.deal_id = ${deals.id} and i.status not in ('accepted','waived') and ((${deals.stage} in ('due_diligence','offer') and i.required_for = 'offer') or (${deals.stage} in ('final_agreement','signed') and i.required_for = 'closing')))`,
        offerExpiresOn: sql<string | null>`(select o.valid_until::text from ${offerVersions} o where o.deal_id = ${deals.id} and o.status in ('approved','issued') order by o.version_no desc limit 1)`,
      })
      .from(deals)
      .leftJoin(regions, eq(regions.id, deals.regionId))
      .leftJoin(brands, eq(brands.id, deals.brandId))
      .leftJoin(owner, eq(owner.id, deals.ownerId))
      .where(and(...dealListConditions(actor, q, config.TIME_ZONE)))
      .orderBy(...dealListOrder(q))
      .limit(1000);

    const now = Date.now();
    const today = todayIn(config.TIME_ZONE);
    return rows.map((d) => ({ ...d, health: healthFlags(d, now, today) }));
  });

  // --- Create ------------------------------------------------------------------------

  r.post('/api/deals', { schema: { body: DealCreate } }, async (req, reply) => {
    const actor = actorOf(req);
    requirePermission(actor, 'deal.create');
    const b = req.body;
    if (b.vatNumber && !isValidPartitaIva(b.vatNumber)) throw badRequest('Check the VAT number', { vatNumber: 'Not a valid Partita IVA' });
    const createScopes = actor.assignments.filter((a) => roleHas(a.role, 'deal.create'));
    const networkWide = createScopes.some((a) => a.scopeKind === 'all');
    if (!networkWide && b.regionId && !createScopes.some((a) => a.scopeKind === 'region' && a.scopeId === b.regionId)) {
      // Region-scoped deal managers may only create deals in their own regions.
      throw badRequest('You can only create deals in your own regions', { regionId: 'Outside your regions' });
    }
    // No region chosen: take it from the province when it maps to a configured region the creator may use.
    let regionId = b.regionId ?? null;
    if (!regionId && b.province) {
      const name = regionForProvince(b.province);
      const [match] = name ? await db.select({ id: regions.id }).from(regions).where(eq(regions.name, name)) : [];
      if (match && (networkWide || createScopes.some((a) => a.scopeKind === 'region' && a.scopeId === match.id))) regionId = match.id;
    }
    const result = await db.transaction(async (tx) => {
      const duplicates = await findDuplicates(tx, { name: b.name, town: b.town, vatNumber: b.vatNumber, addresses: b.sites });
      const number = await nextDealNumber(tx, new Date().getFullYear());
      const [deal] = await tx
        .insert(deals)
        .values({
          number,
          name: b.name,
          businessType: b.businessType,
          town: b.town,
          province: b.province ? b.province.trim().toUpperCase() : null,
          regionId,
          brandId: b.brandId ?? null,
          leadSource: b.leadSource ?? null,
          referrer: b.referrer ?? null,
          vatNumber: b.vatNumber?.replace(/\s+/g, '').replace(/^IT/i, '') ?? null,
          // The creator is responsible until HQ assigns an owner (blocked while a duplicate is pending).
          ownerId: duplicates.length ? actor.userId : (b.ownerId ?? actor.userId),
          nextActionText: b.nextActionText,
          nextActionDue: b.nextActionDue,
          nextActionOwnerId: actor.userId,
          duplicateReview: duplicates.length ? 'pending' : 'none',
          duplicateOfId: duplicates[0]?.id ?? null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      const d = deal!;
      await tx.insert(dealParties).values({
        dealId: d.id,
        role: 'owner_contact',
        kind: 'person',
        name: b.ownerContact.name,
        phone: b.ownerContact.phone ?? null,
        email: b.ownerContact.email ?? null,
        createdBy: actor.userId,
      });
      if (b.sites.length) {
        await tx.insert(dealSites).values(b.sites.map((s) => ({ ...s, dealId: d.id, province: s.province ?? null, postcode: s.postcode ?? null })));
      }
      await logActivity(tx, d.id, actor, 'system', 'Deal created', { msg: 'dealCreated' });
      if (duplicates.length) {
        await logActivity(tx, d.id, actor, 'system', `Possible duplicate of ${duplicates.map((x) => x.number).join(', ')}`, { duplicates, msg: 'possibleDuplicate', params: { numbers: duplicates.map((x) => x.number).join(', ') } });
        for (const uid of await usersWithDealPermission(tx, d, 'deal.duplicate_review')) {
          await notify(tx, uid, { kind: 'duplicate', title: `Possible duplicate: ${d.name}`, body: `Matches ${duplicates[0]!.number}`, link: `/hq/deals/${d.id}`, eventKey: `duplicate:${d.id}`, params: { deal: d.name, number: duplicates[0]!.number } });
        }
      }
      await audit(tx, actor, { action: 'deal.created', entityType: 'deal', entityId: d.id, dealId: d.id, summary: `${d.number} ${d.name}`, data: { duplicates: duplicates.length } });
      return { deal: d, duplicates };
    });
    reply.code(201);
    return result;
  });

  // --- Detail --------------------------------------------------------------------------

  r.get('/api/deals/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    return dealDetail(db, actor, req.params.id, config.TIME_ZONE);
  });

  // --- Update (optimistic locking) ----------------------------------------------------

  r.patch('/api/deals/:id', { schema: { params: z.object({ id: uuid }), body: DealUpdate } }, async (req) => {
    const actor = actorOf(req);
    return db.transaction(async (tx) => {
      const deal = await loadDealFor(tx, actor, req.params.id, { forUpdate: true });
      requireOnDeal(actor, deal, 'deal.edit');
      assertLockVersion(deal.lockVersion, req.body.lockVersion);
      const { lockVersion: _lv, ownerId, ...changes } = req.body;
      if (!['prospect', 'qualified', 'due_diligence', 'offer', 'final_agreement', 'signed', 'on_hold'].includes(deal.stage)) {
        throw blocked('Closed deals cannot be edited');
      }
      if (changes.vatNumber && !isValidPartitaIva(changes.vatNumber)) throw badRequest('Check the VAT number', { vatNumber: 'Not a valid Partita IVA' });
      if (changes.dealModel && deal.checklistTemplateId && changes.dealModel !== deal.dealModel) {
        throw blocked('The route cannot change after the diligence checklist was selected');
      }
      const extra: Partial<DealRow> = { ...changes } as Partial<DealRow>;
      if (changes.vatNumber) extra.vatNumber = changes.vatNumber.replace(/\s+/g, '').replace(/^IT/i, '');
      if (ownerId && ownerId !== deal.ownerId) {
        if (!canOnDeal(actor, deal, 'deal.assign_owner')) throw blocked('Only HQ can assign the deal to another person');
        if (deal.duplicateReview === 'pending') throw blocked('Review the possible duplicate before assigning the deal');
        extra.ownerId = ownerId;
      }
      // Only fields whose value actually changes are recorded (forms send every field).
      const same = (a: unknown, b: unknown) => (a instanceof Date || b instanceof Date ? new Date(a as string).getTime() === new Date(b as string).getTime() : (a ?? null) === (b ?? null));
      const changed = Object.keys(extra).filter((k) => !same((deal as Record<string, unknown>)[k], (extra as Record<string, unknown>)[k]));
      const updated = await bumpDeal(tx, deal.id, actor.userId, extra);
      if (changed.length) await logActivity(tx, deal.id, actor, 'system', `Updated ${changed.join(', ')}`, { changed, msg: 'updated', params: { fields: changed.join(',') } });
      await audit(tx, actor, { action: 'deal.updated', entityType: 'deal', entityId: deal.id, dealId: deal.id, data: { changed } });
      if (extra.ownerId) {
        await notify(tx, extra.ownerId, { kind: 'assigned', title: `You own ${deal.name}`, link: `/hq/deals/${deal.id}`, eventKey: `owner:${deal.id}:${updated.lockVersion}`, params: { deal: deal.name } });
      }
      return updated;
    });
  });

  // --- Stage changes: advance (board drag uses this too), hold, lose, reopen -----------

  r.post(
    '/api/deals/:id/advance',
    { schema: { params: z.object({ id: uuid }), body: z.object({ lockVersion: z.number().int(), target: z.enum(STAGES).optional() }) } },
    async (req, reply) => {
      const actor = actorOf(req);
      const res = await runIdempotent(db, actor, `advance:${req.params.id}`, idempotencyKey(req), async (tx) => {
        const deal = await loadDealFor(tx, actor, req.params.id, { forUpdate: true });
        requireOnDeal(actor, deal, 'deal.advance');
        assertLockVersion(deal.lockVersion, req.body.lockVersion);
        const target = NEXT_STAGE[deal.stage as Stage];
        if (!target || (req.body.target && req.body.target !== target)) {
          throw blocked(target ? `This deal can only move to the next stage (${target})` : 'This deal cannot advance');
        }
        if (target === 'signed' || target === 'closed_won') {
          throw blocked(target === 'signed' ? 'Use "Record signing" to move to Signed' : 'Closing is done by an authorised closer');
        }
        const bundle = await gateBundle(tx, deal);
        const { unmet } = unmetToAdvance(bundle);
        if (unmet.length) throw blocked('Some requirements are not met yet', { unmet });
        if (target === 'due_diligence') await ensureDiligenceItems(tx, deal, actor);
        // Reaching the offer moves Miko's status forward to the financial agreement, never back.
        const status = (target === 'offer' || target === 'final_agreement') && (WORKING_STATUSES as readonly string[]).includes(deal.status) ? laterStatus(deal.status as DealStatus, 'financial_review') : deal.status;
        const updated = await bumpDeal(tx, deal.id, actor.userId, status === deal.status ? { stage: target } : { stage: target, status, statusChangedAt: new Date() });
        await logActivity(tx, deal.id, actor, 'stage_change', `Moved from ${deal.stage} to ${target}`, { from: deal.stage, to: target, msg: 'moved', params: { from: deal.stage, to: target } });
        await audit(tx, actor, { action: 'deal.stage_changed', entityType: 'deal', entityId: deal.id, dealId: deal.id, data: { from: deal.stage, to: target } });
        return { status: 200, body: updated };
      });
      reply.code(res.status);
      return res.body;
    },
  );

  r.post(
    '/api/deals/:id/hold',
    {
      schema: {
        params: z.object({ id: uuid }),
        body: z.object({ lockVersion: z.number().int(), reason: z.string().trim().min(3).max(1000), reviewOwnerId: uuid, reviewOn: isoDate }),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      return db.transaction(async (tx) => {
        const deal = await loadDealFor(tx, actor, req.params.id, { forUpdate: true });
        requireOnDeal(actor, deal, 'deal.hold');
        assertLockVersion(deal.lockVersion, req.body.lockVersion);
        return holdDeal(tx, actor, deal, req.body);
      });
    },
  );

  r.post(
    '/api/deals/:id/lose',
    { schema: { params: z.object({ id: uuid }), body: z.object({ lockVersion: z.number().int(), reason: z.string().trim().min(3).max(1000), decidedOn: isoDate }) } },
    async (req) => {
      const actor = actorOf(req);
      return db.transaction(async (tx) => {
        const deal = await loadDealFor(tx, actor, req.params.id, { forUpdate: true });
        requireOnDeal(actor, deal, 'deal.hold');
        assertLockVersion(deal.lockVersion, req.body.lockVersion);
        return loseDeal(tx, actor, deal, req.body);
      });
    },
  );

  r.post(
    '/api/deals/:id/reopen',
    { schema: { params: z.object({ id: uuid }), body: z.object({ lockVersion: z.number().int(), note: z.string().trim().min(3).max(1000) }) } },
    async (req) => {
      const actor = actorOf(req);
      return db.transaction(async (tx) => {
        const deal = await loadDealFor(tx, actor, req.params.id, { forUpdate: true });
        assertLockVersion(deal.lockVersion, req.body.lockVersion);
        requireReopen(actor, deal);
        return reopenDeal(tx, actor, deal, req.body.note);
      });
    },
  );

  /**
   * Miko's negotiation status. Within the working statuses the team moves a deal freely; suspending, closing and
   * completing ask for their reasons and move the formal stage too; leaving them reopens the deal.
   */
  r.post(
    '/api/deals/:id/status',
    {
      schema: {
        params: z.object({ id: uuid }),
        body: z.object({
          lockVersion: z.number().int(),
          status: z.enum(DEAL_STATUSES),
          note: z.string().trim().min(3).max(1000).optional(),
          reason: z.string().trim().min(3).max(1000).optional(),
          reviewOwnerId: uuid.optional(),
          reviewOn: isoDate.optional(),
          decidedOn: isoDate.optional(),
        }),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      const b = req.body;
      return db.transaction(async (tx) => {
        const deal = await loadDealFor(tx, actor, req.params.id, { forUpdate: true });
        assertLockVersion(deal.lockVersion, b.lockVersion);
        if (deal.status === b.status) return deal;
        const target = b.status;
        let updated: DealRow;
        if (target === 'suspended') {
          requireOnDeal(actor, deal, 'deal.hold');
          if (!b.reason || !b.reviewOwnerId || !b.reviewOn) throw badRequest('Give the reason, who reviews it and when', { reason: b.reason ? undefined : 'required', reviewOwnerId: b.reviewOwnerId ? undefined : 'required', reviewOn: b.reviewOn ? undefined : 'required' } as Record<string, string>);
          updated = await holdDeal(tx, actor, deal, { reason: b.reason, reviewOwnerId: b.reviewOwnerId, reviewOn: b.reviewOn });
        } else if (target === 'closed') {
          requireOnDeal(actor, deal, 'deal.hold');
          if (!b.reason || !b.decidedOn) throw badRequest('Give the reason and the date', { reason: b.reason ? undefined : 'required', decidedOn: b.decidedOn ? undefined : 'required' } as Record<string, string>);
          updated = await loseDeal(tx, actor, deal, { reason: b.reason, decidedOn: b.decidedOn });
        } else if ((COMPLETED_STATUSES as readonly string[]).includes(target)) {
          requireOnDeal(actor, deal, 'deal.close');
          if (!b.decidedOn) throw badRequest('Give the completion date', { decidedOn: 'required' });
          if (deal.duplicateReview === 'pending') throw blocked('Review the possible duplicate first');
          updated = await completeDeal(tx, actor, deal, { status: target, decidedOn: b.decidedOn, note: b.note });
        } else if (!isOpenStage(deal.stage)) {
          // From suspended, closed or completed back to a working status: this reopens the deal.
          requireReopen(actor, deal);
          if (!b.note) throw badRequest('Write why the deal reopens', { note: 'required' });
          updated = await reopenDeal(tx, actor, deal, b.note, target);
        } else {
          if (!canOnDeal(actor, deal, 'deal.edit') && !canOnDeal(actor, deal, 'deal.advance')) throw forbidden('You cannot change the status of this deal');
          updated = await bumpDeal(tx, deal.id, actor.userId, { status: target, statusChangedAt: new Date() });
          await logActivity(tx, deal.id, actor, 'stage_change', `Status: ${deal.status} → ${target}${b.note ? ` (${b.note})` : ''}`, {
            msg: b.note ? 'statusChangedNote' : 'statusChanged',
            params: { prev: deal.status, next: target, ...(b.note ? { note: b.note } : {}) },
          });
          await audit(tx, actor, { action: 'deal.status_changed', entityType: 'deal', entityId: deal.id, dealId: deal.id, data: { from: deal.status, to: target } });
        }
        // The person the deal belongs to hears about changes made by someone else.
        if (deal.ownerId && deal.ownerId !== actor.userId) {
          await notify(tx, deal.ownerId, { kind: 'status_changed', title: `${deal.name}: ${target}`, link: `/hq/deals/${deal.id}`, eventKey: `status:${deal.id}:${updated.lockVersion}`, params: { deal: deal.name, dealStatus: target } });
        }
        return updated;
      });
    },
  );

  r.post(
    '/api/deals/:id/duplicate-review',
    {
      schema: {
        params: z.object({ id: uuid }),
        body: z.object({ lockVersion: z.number().int(), decision: z.enum(['cleared', 'confirmed']), note: z.string().trim().min(3).max(1000) }),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      return db.transaction(async (tx) => {
        const deal = await loadDealFor(tx, actor, req.params.id, { forUpdate: true });
        requireOnDeal(actor, deal, 'deal.duplicate_review');
        assertLockVersion(deal.lockVersion, req.body.lockVersion);
        if (deal.duplicateReview !== 'pending') throw blocked('There is no duplicate waiting for review');
        const extra: Partial<DealRow> = { duplicateReview: req.body.decision, duplicateNote: req.body.note };
        if (req.body.decision === 'confirmed') {
          Object.assign(extra, {
            stage: 'closed_lost',
            priorStage: deal.stage,
            status: 'closed',
            priorStatus: deal.status,
            statusChangedAt: new Date(),
            lostReason: `Duplicate: ${req.body.note}`,
            lostDecidedOn: todayIn(config.TIME_ZONE),
            closedAt: new Date(),
          });
        }
        const updated = await bumpDeal(tx, deal.id, actor.userId, extra);
        await logActivity(tx, deal.id, actor, 'decision', req.body.decision === 'cleared' ? `Not a duplicate: ${req.body.note}` : `Confirmed duplicate: ${req.body.note}`, { msg: req.body.decision === 'cleared' ? 'notDuplicate' : 'confirmedDuplicate', params: { note: req.body.note } });
        await audit(tx, actor, { action: 'deal.duplicate_reviewed', entityType: 'deal', entityId: deal.id, dealId: deal.id, data: { decision: req.body.decision } });
        if (deal.ownerId && deal.ownerId !== actor.userId) {
          await notify(tx, deal.ownerId, { kind: 'duplicate_reviewed', title: `Duplicate review on ${deal.name}: ${req.body.decision}`, link: `/hq/deals/${deal.id}`, eventKey: `dupreview:${deal.id}`, params: { deal: deal.name, decision: req.body.decision } });
        }
        return updated;
      });
    },
  );

  // --- Activity log --------------------------------------------------------------------

  r.post(
    '/api/deals/:id/activities',
    {
      schema: {
        params: z.object({ id: uuid }),
        body: z.object({
          kind: z.enum(MANUAL_ACTIVITY_KINDS as unknown as [string, ...string[]]),
          body: z.string().trim().min(2).max(4000),
          occurredAt: z.coerce.date().optional(),
        }),
      },
    },
    async (req, reply) => {
      const actor = actorOf(req);
      const out = await db.transaction(async (tx) => {
        const deal = await loadDealFor(tx, actor, req.params.id);
        requireOnDeal(actor, deal, 'deal.edit');
        await logActivity(tx, deal.id, actor, req.body.kind, req.body.body, undefined, req.body.occurredAt);
        await bumpDeal(tx, deal.id, actor.userId);
        await audit(tx, actor, { action: 'deal.activity_logged', entityType: 'deal', entityId: deal.id, dealId: deal.id, data: { kind: req.body.kind } });
        return { ok: true };
      });
      reply.code(201);
      return out;
    },
  );

  // --- Diligence checklist selection ----------------------------------------------------

  r.post(
    '/api/deals/:id/checklist',
    { schema: { params: z.object({ id: uuid }), body: z.object({ lockVersion: z.number().int(), templateId: uuid }) } },
    async (req) => {
      const actor = actorOf(req);
      return db.transaction(async (tx) => {
        const deal = await loadDealFor(tx, actor, req.params.id, { forUpdate: true });
        requireOnDeal(actor, deal, 'diligence.manage');
        assertLockVersion(deal.lockVersion, req.body.lockVersion);
        if (!['prospect', 'qualified', 'due_diligence'].includes(deal.stage)) throw blocked('The checklist is selected at qualification');
        const [tpl] = await tx.select().from(checklistTemplates).where(and(eq(checklistTemplates.id, req.body.templateId), eq(checklistTemplates.active, true)));
        if (!tpl) throw notFound('Checklist not found');
        if (!deal.dealModel) throw blocked('Choose the route before selecting a checklist');
        if (tpl.dealModel !== deal.dealModel) throw blocked('This checklist is for a different route');
        const existing = await tx.select({ id: diligenceItems.id }).from(diligenceItems).where(eq(diligenceItems.dealId, deal.id)).limit(1);
        if (existing.length && deal.checklistTemplateId && deal.checklistTemplateId !== tpl.id) {
          throw blocked('A checklist is already in use on this deal');
        }
        const updated = await bumpDeal(tx, deal.id, actor.userId, { checklistTemplateId: tpl.id });
        if (deal.stage === 'due_diligence') await ensureDiligenceItems(tx, updated, actor);
        await logActivity(tx, deal.id, actor, 'decision', `Selected diligence checklist "${tpl.name}"`, { msg: 'checklistSelected', params: { name: tpl.name } });
        await audit(tx, actor, { action: 'deal.checklist_selected', entityType: 'deal', entityId: deal.id, dealId: deal.id, data: { templateId: tpl.id } });
        return updated;
      });
    },
  );

  registerDealSubRoutes(app, ctx);
}

/** Copies the selected template's items onto the deal (once). Per-site items are created for each candidate site. */
export async function ensureDiligenceItems(tx: Tx, deal: DealRow, actor: Actor) {
  if (!deal.checklistTemplateId) return;
  const existing = await tx.select({ id: diligenceItems.id }).from(diligenceItems).where(eq(diligenceItems.dealId, deal.id)).limit(1);
  if (existing.length) return;
  const items = await tx.select().from(checklistTemplateItems).where(eq(checklistTemplateItems.templateId, deal.checklistTemplateId)).orderBy(checklistTemplateItems.sort);
  const sites = await tx.select().from(dealSites).where(eq(dealSites.dealId, deal.id)).orderBy(dealSites.createdAt);
  const rows: (typeof diligenceItems.$inferInsert)[] = [];
  let sort = 0;
  for (const it of items) {
    const base = { dealId: deal.id, category: it.category, requiredFor: it.requiredFor, waivable: it.waivable, docClass: it.docClass, ownerId: deal.ownerId };
    if (it.perSite && sites.length) {
      for (const s of sites) rows.push({ ...base, siteId: s.id, title: `${it.title} — ${s.label}`, sort: sort++ });
    } else {
      rows.push({ ...base, title: it.title, sort: sort++ });
    }
  }
  if (rows.length) await tx.insert(diligenceItems).values(rows);
  await logActivity(tx, deal.id, actor, 'system', `Created ${rows.length} diligence items from the checklist`, { msg: 'itemsCreated', params: { count: rows.length } });
}

export async function cancelPendingApprovals(tx: Tx, dealId: string) {
  await tx.update(approvals).set({ status: 'cancelled', decidedAt: new Date() }).where(and(eq(approvals.dealId, dealId), eq(approvals.status, 'pending')));
}

interface HealthInput {
  stage: string;
  nextActionDue: Date | null;
  lastActivityAt: Date;
  pendingApprovals: number;
  blockingItems: number;
  offerExpiresOn: string | null;
  duplicateReview: string;
}

/** Deal health chips (extra): so nothing goes quiet. */
export function healthFlags(d: HealthInput, now: number, today: string) {
  const open = !['closed_won', 'closed_lost'].includes(d.stage);
  const flags: string[] = [];
  if (!open) return flags;
  if (d.nextActionDue && d.nextActionDue.getTime() < now) flags.push('overdue');
  if (d.stage !== 'on_hold' && now - d.lastActivityAt.getTime() > STALE_AFTER_DAYS * 86400_000) flags.push('stale');
  if (d.pendingApprovals > 0) flags.push('awaiting_approval');
  if (d.blockingItems > 0) flags.push('blocking_items');
  if (d.duplicateReview === 'pending') flags.push('duplicate');
  if (d.offerExpiresOn) {
    const days = (Date.parse(d.offerExpiresOn) - Date.parse(today)) / 86400_000;
    if (days < 0) flags.push('offer_expired');
    else if (days <= EXPIRY_WARNING_DAYS) flags.push('offer_expiring');
  }
  return flags;
}

/** Full deal view, filtered by what the actor may see. */
export async function dealDetail(db: AppContext['db'], actor: Actor, dealId: string, timeZone: string) {
  const deal = await loadDealFor(db, actor, dealId);
  const vis = dealVisibility(actor, deal);
  const owner = aliasedTable(users, 'owner');
  const nextOwner = aliasedTable(users, 'next_owner');
  const holdOwner = aliasedTable(users, 'hold_owner');
  const [names] = await db
    .select({
      ownerName: owner.name,
      nextActionOwnerName: nextOwner.name,
      holdReviewOwnerName: holdOwner.name,
      regionName: regions.name,
      brandName: brands.name,
      checklistName: checklistTemplates.name,
    })
    .from(deals)
    .leftJoin(owner, eq(owner.id, deals.ownerId))
    .leftJoin(nextOwner, eq(nextOwner.id, deals.nextActionOwnerId))
    .leftJoin(holdOwner, eq(holdOwner.id, deals.holdReviewOwnerId))
    .leftJoin(regions, eq(regions.id, deals.regionId))
    .leftJoin(brands, eq(brands.id, deals.brandId))
    .leftJoin(checklistTemplates, eq(checklistTemplates.id, deals.checklistTemplateId))
    .where(eq(deals.id, deal.id));

  const itemOwner = aliasedTable(users, 'item_owner');
  const itemReviewer = aliasedTable(users, 'item_reviewer');
  const [parties, sites, activities, items, docs, offers, conditions, signatories, duplicateOf, approvalRows] = await Promise.all([
    db.select().from(dealParties).where(eq(dealParties.dealId, deal.id)).orderBy(dealParties.createdAt),
    db.select().from(dealSites).where(eq(dealSites.dealId, deal.id)).orderBy(dealSites.createdAt),
    db
      .select({ a: dealActivities, actorName: users.name })
      .from(dealActivities)
      .leftJoin(users, eq(users.id, dealActivities.actorId))
      .where(eq(dealActivities.dealId, deal.id))
      .orderBy(desc(dealActivities.occurredAt))
      .limit(300),
    db
      .select({ i: diligenceItems, ownerName: itemOwner.name, reviewerName: itemReviewer.name })
      .from(diligenceItems)
      .leftJoin(itemOwner, eq(itemOwner.id, diligenceItems.ownerId))
      .leftJoin(itemReviewer, eq(itemReviewer.id, diligenceItems.reviewerId))
      .where(eq(diligenceItems.dealId, deal.id))
      .orderBy(diligenceItems.sort),
    db
      .select({
        id: documents.id,
        diligenceItemId: documents.diligenceItemId,
        offerVersionId: documents.offerVersionId,
        kind: documents.kind,
        title: documents.title,
        filename: documents.filename,
        mime: documents.mime,
        sizeBytes: documents.sizeBytes,
        docClass: documents.docClass,
        version: documents.version,
        supersedesId: documents.supersedesId,
        uploadedAt: documents.uploadedAt,
        uploaderName: users.name,
      })
      .from(documents)
      .leftJoin(users, eq(users.id, documents.uploadedBy))
      .where(eq(documents.dealId, deal.id))
      .orderBy(desc(documents.uploadedAt)),
    db.select().from(offerVersions).where(eq(offerVersions.dealId, deal.id)).orderBy(desc(offerVersions.versionNo)),
    db
      .select({ c: dealConditions, ownerName: users.name })
      .from(dealConditions)
      .leftJoin(users, eq(users.id, dealConditions.ownerId))
      .where(eq(dealConditions.dealId, deal.id))
      .orderBy(dealConditions.createdAt),
    db.select().from(agreementSignatories).where(eq(agreementSignatories.dealId, deal.id)),
    deal.duplicateOfId
      ? db.select({ id: deals.id, number: deals.number, name: deals.name, town: deals.town }).from(deals).where(eq(deals.id, deal.duplicateOfId))
      : Promise.resolve([]),
    db
      .select({ ap: approvals, approverName: users.name })
      .from(approvals)
      .leftJoin(users, eq(users.id, approvals.approverId))
      .where(eq(approvals.dealId, deal.id))
      .orderBy(desc(approvals.createdAt)),
  ]);

  const canIdentity = vis.docClasses.has('identity');
  const bundle = await gateBundle(db, deal);
  const gates = unmetToAdvance(bundle);
  const can = (p: Parameters<typeof canOnDeal>[2]) => canOnDeal(actor, deal, p);
  const open = !['closed_won', 'closed_lost'].includes(deal.stage);
  const today = todayIn(timeZone);
  const latestOffer = offers.find((o) => ['approved', 'issued'].includes(o.status));
  // Shops linked to this deal (added from a "new shop" form, or linked by hand), when the person may see them.
  const shopRows = await db
    .select({ id: locations.id, code: locations.code, name: locations.name, status: locations.status, regionId: locations.regionId })
    .from(locations)
    .where(eq(locations.dealId, deal.id));
  const shops = shopRows.filter((l) => canOnLocation(actor, l, 'location.view')).map(({ regionId: _r, ...l }) => l);

  return {
    deal: { ...deal, ...names },
    shops,
    duplicateOf: duplicateOf[0] ?? null,
    parties: parties.map((p) => ({ ...p, taxCode: canIdentity ? p.taxCode : p.taxCode ? '••••••••' : null })),
    sites,
    activities: activities.map((x) => ({ ...x.a, actorName: x.actorName })),
    diligence: items.map((x) => ({
      ...x.i,
      ownerName: x.ownerName,
      reviewerName: x.reviewerName,
      visible: vis.docClasses.has(x.i.docClass as never),
      documents: vis.docClasses.has(x.i.docClass as never) ? docs.filter((d) => d.diligenceItemId === x.i.id) : [],
    })),
    documents: docs.filter((d) => vis.docClasses.has(d.docClass as never)),
    offers: offers.map((o) =>
      vis.terms
        ? o
        : { id: o.id, versionNo: o.versionNo, kind: o.kind, status: o.status, title: o.title, validUntil: o.validUntil, submittedAt: o.submittedAt, decidedAt: o.decidedAt, issuedAt: o.issuedAt, restricted: true },
    ),
    approvals: vis.terms ? approvalRows.map((x) => ({ ...x.ap, approverName: x.approverName })) : [],
    conditions: conditions.map((x) => ({ ...x.c, ownerName: x.ownerName })),
    signatories,
    gates,
    health: healthFlags(
      {
        stage: deal.stage,
        nextActionDue: deal.nextActionDue,
        lastActivityAt: deal.lastActivityAt,
        pendingApprovals: approvalRows.filter((a) => a.ap.status === 'pending').length,
        blockingItems: items.filter(
          (x) =>
            !DILIGENCE_DONE.includes(x.i.status as never) &&
            ((['due_diligence', 'offer'].includes(deal.stage) && x.i.requiredFor === 'offer') ||
              (['final_agreement', 'signed'].includes(deal.stage) && x.i.requiredFor === 'closing')),
        ).length,
        offerExpiresOn: latestOffer?.validUntil ?? null,
        duplicateReview: deal.duplicateReview,
      },
      Date.now(),
      today,
    ),
    visibility: { terms: vis.terms, docClasses: [...vis.docClasses] },
    permissions: {
      edit: open && can('deal.edit'),
      advance: open && can('deal.advance'),
      hold: open && can('deal.hold'),
      reopen: (['closed_lost', 'closed_won'].includes(deal.stage) && can('deal.reopen')) || (deal.stage === 'on_hold' && (can('deal.hold') || can('deal.reopen'))),
      changeStatus: open && deal.stage !== 'on_hold' && (can('deal.edit') || can('deal.advance')),
      complete: open && deal.stage !== 'on_hold' && can('deal.close'),
      duplicateReview: deal.duplicateReview === 'pending' && can('deal.duplicate_review'),
      assignOwner: open && can('deal.assign_owner'),
      upload: open && can('deal.document_upload'),
      manageDiligence: open && can('diligence.manage'),
      reviewDiligence: open && can('diligence.review'),
      waiveDiligence: open && can('diligence.waive'),
      prepareOffer: open && can('offer.prepare') && vis.terms,
      submitOffer: open && can('offer.submit') && vis.terms,
      approveOffer: open && can('offer.approve'),
      issueOffer: open && can('offer.issue'),
      sign: open && can('deal.sign'),
      close: open && can('deal.close'),
    },
    roles: dealAssignments(actor, deal).map((a) => a.role),
  };
}

