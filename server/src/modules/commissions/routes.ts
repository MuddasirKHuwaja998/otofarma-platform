import { and, asc, desc, eq, gte, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import {
  COMMISSION_BASES,
  COMMISSION_ELIGIBILITY,
  COMMISSION_KINDS,
  COMMISSION_PRODUCTS,
  MAX_FIXED_CENTS,
  MAX_PERCENT_BP,
  commissionNumber,
  commissionPaymentNumber,
  type CommissionRuleInput,
} from '@oto/shared';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import { commissionPayments, commissionRules, commissions, items, locations, reservations, users } from '../../db/schema.js';
import { canOnLocation, hasPermission, locationScopeCondition, requirePermission, type Actor } from '../../lib/access.js';
import { badRequest, blocked, forbidden, notFound } from '../../lib/errors.js';
import type { Lang } from '../../lib/labels.js';
import { assertLockVersion, audit, todayIn } from '../../lib/platform.js';
import { buildXlsx, type Cell, type XlsxColumn } from '../../lib/xlsx.js';
import { nextSeq, uuid } from '../care/common.js';
import { notifyMany, usersWithPermissionFor } from '../supplies/service.js';
import { activeLocation } from '../supplies/centre.js';
import { syncScope } from './hooks.js';
import { ruleLabel, renderStatement, STATUS, type StatementRow } from './pdf.js';
import {
  byFacility,
  commissionConditions,
  commissionPerformance,
  CommissionQuery,
  commissionRows,
  commissionSummary,
  hqCommissionCounts,
  paymentRows,
  type CommissionFilters,
  type CommissionItem,
} from './queries.js';
import { cancelCommission, previewRuleChange, ruleScope, type RuleRow } from './service.js';

const SCREEN_ROWS = 300;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ExportQuery = CommissionQuery.extend({ format: z.enum(['xlsx', 'pdf']).default('pdf'), lang: z.enum(['it', 'en']).default('it') });

const RuleBody = z
  .object({
    name: z.string().trim().min(3).max(120),
    description: z.string().trim().max(500).nullish(),
    kind: z.enum(COMMISSION_KINDS),
    value: z.number().int().min(1),
    base: z.enum(COMMISSION_BASES).default('net'),
    products: z.enum(COMMISSION_PRODUCTS),
    itemId: uuid.nullish(),
    locationId: uuid.nullish(),
    eligibility: z.enum(COMMISSION_ELIGIBILITY),
    validFrom: day.nullish(),
    validTo: day.nullish(),
    promo: z.boolean().default(false),
    active: z.boolean().default(true),
  })
  .superRefine((v, c) => {
    if (v.kind === 'percent' && v.value > MAX_PERCENT_BP) c.addIssue({ code: 'custom', path: ['value'], message: 'Up to 100%' });
    if (v.kind === 'fixed' && v.value > MAX_FIXED_CENTS) c.addIssue({ code: 'custom', path: ['value'], message: 'Up to 10,000 € per unit' });
    if (v.products === 'item' && !v.itemId) c.addIssue({ code: 'custom', path: ['itemId'], message: 'Choose the product' });
    if (v.validFrom && v.validTo && v.validTo < v.validFrom) c.addIssue({ code: 'custom', path: ['validTo'], message: 'End date is before start date' });
  });
type RuleBody = z.infer<typeof RuleBody>;

/**
 * Module 06: commissions and earnings. Facilities see their own (read only); head office's finance office sets the
 * agreements, approves what accrued, makes adjustments and records the payments (brief 9).
 */
export function registerCommissionRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;
  const tz = config.TIME_ZONE;

  const facility = async (actor: Actor) => {
    const { active } = await activeLocation(db, actor);
    if (!canOnLocation(actor, active, 'commission.view')) throw forbidden('Only the facility manager can see the commissions');
    return active;
  };
  const hqScope = (actor: Actor) => {
    requirePermission(actor, 'commission.manage');
    return locationScopeCondition(actor, 'commission.manage', { id: locations.id, regionId: locations.regionId });
  };
  const yearOf = (f: CommissionFilters) => f.year ?? Number(todayIn(tz).slice(0, 4));

  /** The rows of a screen, plus the period's totals without the status and search filters (the cards). */
  const screen = async (scope: SQL, payScope: SQL, f: CommissionFilters, hq: boolean) => {
    const year = yearOf(f);
    const loc = hq && f.locationId ? eq(commissions.locationId, f.locationId) : undefined;
    const payLoc = hq && f.locationId ? eq(commissionPayments.locationId, f.locationId) : undefined;
    const narrowed = !!(f.status || f.q);
    const [rows, period, performance] = await Promise.all([
      commissionRows(db, and(scope, loc, ...commissionConditions(f, tz, year)), tz, { patientNames: !hq }),
      narrowed ? commissionRows(db, and(scope, loc, ...commissionConditions({ ...f, status: undefined, q: undefined }, tz, year)), tz, { patientNames: false }) : null,
      commissionPerformance(db, and(scope, loc), and(payScope, payLoc), tz, year),
    ]);
    return { year, rows, period: period ?? rows, performance };
  };

  // -------------------------------------------------------------------------
  // Facility (read only)

  r.get('/api/centre/commissions', { schema: { querystring: CommissionQuery.omit({ locationId: true }) } }, async (req) => {
    const actor = actorOf(req);
    const active = await facility(actor);
    const scope = eq(commissions.locationId, active.id);
    const { year, rows, period, performance } = await screen(scope, eq(commissionPayments.locationId, active.id), req.query, false);
    const [payments, agreement] = await Promise.all([paymentRows(db, and(eq(commissionPayments.locationId, active.id), ne(commissionPayments.status, 'cancelled')), 24), agreementFor(db, active.id, todayIn(tz))]);
    return { year, items: rows.slice(0, SCREEN_ROWS), more: Math.max(0, rows.length - SCREEN_ROWS), summary: commissionSummary(period), performance, payments, agreement };
  });

  r.get('/api/centre/commissions/statement', { schema: { querystring: ExportQuery.omit({ locationId: true }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const active = await facility(actor);
    const year = yearOf(req.query);
    const rows = await commissionRows(db, and(eq(commissions.locationId, active.id), ...commissionConditions(req.query, tz, year)), tz, { patientNames: false });
    return sendStatement(reply, actor, req.query, rows, { facility: { name: active.name, code: active.code }, period: periodLabel(req.query, year, req.query.lang), fileTag: active.code });
  });

  r.get('/api/centre/commission-payments/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const active = await facility(actor);
    const [p] = await paymentRows(db, and(eq(commissionPayments.id, req.params.id), eq(commissionPayments.locationId, active.id)), 1);
    if (!p) throw notFound();
    const rows = await commissionRows(db, eq(commissions.paymentId, p.id), tz, { patientNames: true });
    return { payment: p, items: rows };
  });

  r.get('/api/commission-payments/:id/statement', { schema: { params: z.object({ id: uuid }), querystring: z.object({ format: z.enum(['xlsx', 'pdf']).default('pdf'), lang: z.enum(['it', 'en']).default('it') }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const [p] = await paymentRows(db, eq(commissionPayments.id, req.params.id), 1);
    if (!p) throw notFound();
    const [loc] = await db.select({ id: locations.id, regionId: locations.regionId, name: locations.name, code: locations.code }).from(locations).where(eq(locations.id, p.location.id));
    if (!loc || (!canOnLocation(actor, loc, 'commission.view') && !canOnLocation(actor, loc, 'commission.manage'))) throw notFound();
    const rows = await commissionRows(db, eq(commissions.paymentId, p.id), tz, { patientNames: false });
    return sendStatement(reply, actor, req.query, rows, {
      facility: { name: loc.name, code: loc.code },
      period: p.from && p.to ? `${fmtDay(p.from)} – ${fmtDay(p.to)}` : p.number,
      fileTag: `${loc.code}-${p.number}`,
      payment: { number: p.number, status: p.status, totalCents: p.totalCents, paidOn: p.paidOn, reference: p.reference, count: p.count },
    });
  });

  // -------------------------------------------------------------------------
  // Head office: overview and transactions

  r.get('/api/hq/commissions', { schema: { querystring: CommissionQuery } }, async (req) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    // The scope is on the facility (locations), so it fits both commissions and payments.
    const { year, rows, period, performance } = await screen(scope, scope, req.query, true);
    // Facility by facility over the period (every facility, so the table can be used to pick one).
    const facilityRows = req.query.locationId || req.query.status || req.query.q ? await commissionRows(db, and(scope, ...commissionConditions({ year, month: req.query.month }, tz, year)), tz, { patientNames: false }) : rows;
    const counts = await hqCommissionCounts(db, scope);
    return { year, items: rows.slice(0, SCREEN_ROWS), more: Math.max(0, rows.length - SCREEN_ROWS), summary: commissionSummary(period), performance, facilities: byFacility(facilityRows), counts };
  });

  r.get('/api/hq/commissions/export', { schema: { querystring: ExportQuery } }, async (req, reply) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    const year = yearOf(req.query);
    const loc = req.query.locationId ? eq(commissions.locationId, req.query.locationId) : undefined;
    const rows = await commissionRows(db, and(scope, loc, ...commissionConditions(req.query, tz, year)), tz, { patientNames: false });
    const [fac] = req.query.locationId ? await db.select({ name: locations.name, code: locations.code }).from(locations).where(eq(locations.id, req.query.locationId)) : [];
    return sendStatement(reply, actor, req.query, rows, { facility: fac ?? null, period: periodLabel(req.query, year, req.query.lang), fileTag: fac?.code ?? (req.query.lang === 'en' ? 'network' : 'rete') });
  });

  /** Facilities and products for the rule editor and the adjustment form. */
  r.get('/api/hq/commissions/options', async (req) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    const [facilities, products] = await Promise.all([
      db.select({ id: locations.id, name: locations.name, code: locations.code, town: locations.town }).from(locations).where(and(scope, ne(locations.status, 'closed'))).orderBy(asc(locations.name)),
      db
        .select({ id: items.id, name: items.name, code: items.code, category: items.category, line: items.line, salePriceCents: items.salePriceCents })
        .from(items)
        .where(and(eq(items.kind, 'product'), eq(items.active, true), sql`${items.salePriceCents} is not null`))
        .orderBy(asc(items.category), asc(items.name)),
    ]);
    return { facilities, products };
  });

  r.post('/api/hq/commissions/approve', { schema: { body: z.object({ ids: z.array(uuid).min(1).max(500) }) } }, async (req) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    return db.transaction(async (tx) => {
      const rows = await tx
        .select({ id: commissions.id, amount: commissions.amountCents })
        .from(commissions)
        .innerJoin(locations, eq(locations.id, commissions.locationId))
        .where(and(scope, inArray(commissions.id, req.body.ids), eq(commissions.status, 'accrued')));
      if (!rows.length) throw blocked('None of these commissions is waiting for approval', [{ code: 'nothing_to_approve' }]);
      const now = new Date();
      await tx
        .update(commissions)
        .set({ status: 'approved', approvedAt: now, approvedBy: actor.userId, updatedAt: now, lockVersion: sql`${commissions.lockVersion} + 1` })
        .where(inArray(commissions.id, rows.map((x) => x.id)));
      const cents = rows.reduce((t, x) => t + x.amount, 0);
      await audit(tx, actor, { action: 'commission.approved', entityType: 'commission', summary: `${rows.length} commissions approved (${(cents / 100).toFixed(2)} €)`, data: { ids: rows.map((x) => x.id), cents } });
      return { approved: rows.length, skipped: req.body.ids.length - rows.length, cents };
    });
  });

  r.post('/api/hq/commissions/:id/cancel', { schema: { params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(5).max(500), lockVersion: z.number().int() }) } }, async (req) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    return db.transaction(async (tx) => {
      const [row] = await tx.select({ c: commissions }).from(commissions).innerJoin(locations, eq(locations.id, commissions.locationId)).where(and(scope, eq(commissions.id, req.params.id)));
      if (!row) throw notFound();
      const c = row.c;
      assertLockVersion(c.lockVersion, req.body.lockVersion);
      if (c.status === 'cancelled') throw blocked('Already cancelled', [{ code: 'commission_status' }]);
      const outcome = await cancelCommission(tx, c, actor.userId, req.body.reason, tz);
      if (outcome === 'none') throw blocked('A reversal for this commission already exists', [{ code: 'already_reversed' }]);
      await audit(tx, actor, { action: outcome === 'reversed' ? 'commission.reversed' : 'commission.cancelled', entityType: 'commission', entityId: c.id, summary: `${c.number ?? 'Estimate'} ${outcome}: ${req.body.reason}`, data: { amountCents: c.amountCents, status: c.status } });
      if (outcome === 'reversed') await notifyAdjustment(tx, c.locationId, actor.userId, -c.amountCents, req.body.reason);
      return { outcome };
    });
  });

  r.post(
    '/api/hq/commissions/adjustments',
    { schema: { body: z.object({ locationId: uuid, amountCents: z.number().int().min(-MAX_FIXED_CENTS * 10).max(MAX_FIXED_CENTS * 10), reason: z.string().trim().min(5).max(500), reservationId: uuid.nullish() }) } },
    async (req, reply) => {
      const actor = actorOf(req);
      const scope = hqScope(actor);
      const b = req.body;
      if (b.amountCents === 0) throw badRequest('Enter an amount other than zero', { amountCents: 'zero' });
      const created = await db.transaction(async (tx) => {
        const [loc] = await tx.select({ id: locations.id }).from(locations).where(and(scope, eq(locations.id, b.locationId)));
        if (!loc) throw notFound();
        let contractValue: number | null = null;
        if (b.reservationId) {
          const [res] = await tx.select({ id: reservations.id, total: reservations.totalCents }).from(reservations).where(and(eq(reservations.id, b.reservationId), eq(reservations.locationId, b.locationId)));
          if (!res) throw badRequest('That contract is not from this facility', { reservationId: 'other_facility' });
          contractValue = res.total;
        }
        const today = todayIn(tz);
        const now = new Date();
        const [row] = await tx
          .insert(commissions)
          .values({
            number: commissionNumber(await nextSeq(tx, 'commission_number_seq'), today.slice(0, 4)),
            kind: 'adjustment',
            locationId: b.locationId,
            reservationId: b.reservationId ?? null,
            status: 'approved',
            amountCents: b.amountCents,
            contractValueCents: contractValue,
            accruedOn: today,
            approvedAt: now,
            approvedBy: actor.userId,
            reason: b.reason,
            createdBy: actor.userId,
          })
          .returning();
        await audit(tx, actor, { action: 'commission.adjusted', entityType: 'commission', entityId: row!.id, summary: `Adjustment ${row!.number}: ${(b.amountCents / 100).toFixed(2)} €`, data: { locationId: b.locationId, amountCents: b.amountCents, reason: b.reason } });
        await notifyAdjustment(tx, b.locationId, actor.userId, b.amountCents, b.reason);
        return row!;
      });
      reply.code(201);
      return { id: created.id, number: created.number };
    },
  );

  async function notifyAdjustment(tx: Tx, locationId: string, actorId: string, cents: number, reason: string) {
    const [loc] = await tx.select({ id: locations.id, regionId: locations.regionId }).from(locations).where(eq(locations.id, locationId));
    if (!loc) return;
    await notifyMany(tx, await usersWithPermissionFor(tx, 'commission.view', loc), actorId, {
      kind: 'commission_adjusted',
      title: `Commission adjustment: ${(cents / 100).toFixed(2)} €`,
      link: '/centre/commissions',
      eventKey: `commission-adjustment:${locationId}:${Date.now()}`,
      params: { cents, reason: reason.slice(0, 120) },
    });
  }

  // -------------------------------------------------------------------------
  // Head office: payments

  r.get('/api/hq/commission-payments', { schema: { querystring: z.object({ status: z.enum(['awaiting', 'paid', 'cancelled', 'all']).default('all'), locationId: uuid.optional() }) } }, async (req) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    const where = and(scope, req.query.status === 'all' ? undefined : eq(commissionPayments.status, req.query.status), req.query.locationId ? eq(commissionPayments.locationId, req.query.locationId) : undefined);
    const [payments, ready] = await Promise.all([
      paymentRows(db, where, 300),
      // Approved and not yet in a run, per facility: what a new payment run would take.
      db
        .select({ location: { id: locations.id, name: locations.name, code: locations.code, town: locations.town }, count: sql<number>`count(*)::int`, cents: sql<number>`sum(${commissions.amountCents})::bigint`, from: sql<string>`min(${commissions.accruedOn})::text`, to: sql<string>`max(${commissions.accruedOn})::text` })
        .from(commissions)
        .innerJoin(locations, eq(locations.id, commissions.locationId))
        .where(and(scope, eq(commissions.status, 'approved'), isNull(commissions.paymentId)))
        .groupBy(locations.id, locations.name, locations.code, locations.town)
        .orderBy(desc(sql`sum(${commissions.amountCents})`)),
    ]);
    return { payments, ready: ready.map((x) => ({ ...x, cents: Number(x.cents) })) };
  });

  r.get('/api/hq/commission-payments/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    const [p] = await paymentRows(db, and(scope, eq(commissionPayments.id, req.params.id)), 1);
    if (!p) throw notFound();
    return { payment: p, items: await commissionRows(db, eq(commissions.paymentId, p.id), tz, { patientNames: false }) };
  });

  r.post('/api/hq/commission-payments', { schema: { body: z.object({ locationId: uuid, note: z.string().trim().max(500).nullish() }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    const created = await db.transaction(async (tx) => {
      const [loc] = await tx.select({ id: locations.id, name: locations.name }).from(locations).where(and(scope, eq(locations.id, req.body.locationId)));
      if (!loc) throw notFound();
      // Lock the facility's approved rows so two people cannot put them in two runs.
      const rows = await tx
        .select({ id: commissions.id, amount: commissions.amountCents })
        .from(commissions)
        .where(and(eq(commissions.locationId, loc.id), eq(commissions.status, 'approved'), isNull(commissions.paymentId)))
        .for('update');
      if (!rows.length) throw blocked('Nothing approved to pay for this facility', [{ code: 'nothing_to_pay' }]);
      const total = rows.reduce((t, x) => t + x.amount, 0);
      if (total <= 0) throw blocked('The deductions are larger than the commissions: there is nothing to pay yet', [{ code: 'negative_total' }]);
      const today = todayIn(tz);
      const [p] = await tx
        .insert(commissionPayments)
        .values({ number: commissionPaymentNumber(await nextSeq(tx, 'commission_payment_seq'), today.slice(0, 4)), locationId: loc.id, status: 'awaiting', totalCents: total, note: req.body.note || null, createdBy: actor.userId })
        .returning();
      await tx
        .update(commissions)
        .set({ status: 'awaiting_payment', paymentId: p!.id, updatedAt: new Date(), lockVersion: sql`${commissions.lockVersion} + 1` })
        .where(inArray(commissions.id, rows.map((x) => x.id)));
      await audit(tx, actor, { action: 'commission.payment_created', entityType: 'commission_payment', entityId: p!.id, summary: `Payment ${p!.number} for ${loc.name}: ${(total / 100).toFixed(2)} € (${rows.length} entries)`, data: { totalCents: total, count: rows.length } });
      return p!;
    });
    reply.code(201);
    return { id: created.id, number: created.number };
  });

  r.post(
    '/api/hq/commission-payments/:id/paid',
    { schema: { params: z.object({ id: uuid }), body: z.object({ paidOn: day, reference: z.string().trim().min(3).max(120), note: z.string().trim().max(500).nullish(), lockVersion: z.number().int() }) } },
    async (req) => {
      const actor = actorOf(req);
      const scope = hqScope(actor);
      const b = req.body;
      if (b.paidOn > todayIn(tz)) throw badRequest('The payment date cannot be in the future', { paidOn: 'future' });
      return db.transaction(async (tx) => {
        const [row] = await tx.select({ p: commissionPayments, loc: { id: locations.id, regionId: locations.regionId, name: locations.name } }).from(commissionPayments).innerJoin(locations, eq(locations.id, commissionPayments.locationId)).where(and(scope, eq(commissionPayments.id, req.params.id)));
        if (!row) throw notFound();
        const p = row.p;
        assertLockVersion(p.lockVersion, b.lockVersion);
        if (p.status !== 'awaiting') throw blocked('This payment is not waiting to be paid', [{ code: 'payment_status' }]);
        const now = new Date();
        await tx
          .update(commissionPayments)
          .set({ status: 'paid', paidOn: b.paidOn, reference: b.reference, note: b.note === undefined ? p.note : b.note || null, paidAt: now, paidBy: actor.userId, updatedAt: now, lockVersion: p.lockVersion + 1 })
          .where(eq(commissionPayments.id, p.id));
        await tx.update(commissions).set({ status: 'paid', updatedAt: now, lockVersion: sql`${commissions.lockVersion} + 1` }).where(eq(commissions.paymentId, p.id));
        await audit(tx, actor, { action: 'commission.paid', entityType: 'commission_payment', entityId: p.id, summary: `Payment ${p.number} paid on ${b.paidOn} (${b.reference})`, data: { totalCents: p.totalCents, paidOn: b.paidOn, reference: b.reference } });
        await notifyMany(tx, await usersWithPermissionFor(tx, 'commission.view', row.loc), actor.userId, {
          kind: 'commission_paid',
          title: `Commission payment ${p.number}: ${(p.totalCents / 100).toFixed(2)} € paid`,
          link: '/centre/commissions?tab=payments',
          eventKey: `commission-payment:${p.id}:paid`,
          params: { number: p.number, cents: p.totalCents, date: b.paidOn },
        });
        return { ok: true };
      });
    },
  );

  r.post('/api/hq/commission-payments/:id/cancel', { schema: { params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(5).max(500), lockVersion: z.number().int() }) } }, async (req) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    return db.transaction(async (tx) => {
      const [row] = await tx.select({ p: commissionPayments }).from(commissionPayments).innerJoin(locations, eq(locations.id, commissionPayments.locationId)).where(and(scope, eq(commissionPayments.id, req.params.id)));
      if (!row) throw notFound();
      const p = row.p;
      assertLockVersion(p.lockVersion, req.body.lockVersion);
      if (p.status !== 'awaiting') throw blocked('Only a payment not yet made can be cancelled', [{ code: 'payment_status' }]);
      const now = new Date();
      await tx.update(commissions).set({ status: 'approved', paymentId: null, updatedAt: now, lockVersion: sql`${commissions.lockVersion} + 1` }).where(eq(commissions.paymentId, p.id));
      await tx
        .update(commissionPayments)
        .set({ status: 'cancelled', cancelledAt: now, cancelledBy: actor.userId, cancelReason: req.body.reason, updatedAt: now, lockVersion: p.lockVersion + 1 })
        .where(eq(commissionPayments.id, p.id));
      await audit(tx, actor, { action: 'commission.payment_cancelled', entityType: 'commission_payment', entityId: p.id, summary: `Payment ${p.number} cancelled: ${req.body.reason}` });
      return { ok: true };
    });
  });

  // -------------------------------------------------------------------------
  // Head office: rules and agreements

  r.get('/api/hq/commission-rules', { schema: { querystring: z.object({ itemId: uuid.optional() }) } }, async (req) => {
    const actor = actorOf(req);
    // The catalogue shows, on each product, the rules that apply to it (read only for catalogue managers).
    if (!(req.query.itemId && hasPermission(actor, 'catalogue.manage'))) hqScope(actor);
    const rows = await db
      .select({
        r: commissionRules,
        location: { id: locations.id, name: locations.name, code: locations.code },
        itemName: items.name,
        itemCategory: items.category,
        updatedByName: users.name,
        contracts: sql<number>`(select count(distinct c.reservation_id)::int from ${commissions} c where c.rule_id = ${commissionRules.id} and c.status <> 'cancelled')`,
        earnedCents: sql<number>`(select coalesce(sum(c.amount_cents), 0)::bigint from ${commissions} c where c.rule_id = ${commissionRules.id} and c.status in ('accrued','approved','awaiting_payment','paid'))`,
        expectedCents: sql<number>`(select coalesce(sum(c.amount_cents), 0)::bigint from ${commissions} c where c.rule_id = ${commissionRules.id} and c.status in ('estimated','pending'))`,
      })
      .from(commissionRules)
      .leftJoin(locations, eq(locations.id, commissionRules.locationId))
      .leftJoin(items, eq(items.id, commissionRules.itemId))
      .leftJoin(users, eq(users.id, sql`coalesce(${commissionRules.updatedBy}, ${commissionRules.createdBy})`))
      // Network agreements first, then each facility's; hearing aids before the rest.
      .orderBy(desc(commissionRules.active), asc(commissionRules.promo), sql`${commissionRules.locationId} is not null`, sql`case ${commissionRules.products} when 'hearing_aids' then 0 when 'item' then 1 when 'all' then 2 else 3 end`, asc(commissionRules.name));
    let list = rows.map((x) => ({
      ...x.r,
      location: x.location?.id ? x.location : null,
      itemName: x.itemName,
      updatedByName: x.updatedByName,
      contracts: x.contracts,
      earnedCents: Number(x.earnedCents),
      expectedCents: Number(x.expectedCents),
      label: { it: ruleLabel(x.r, 'it'), en: ruleLabel(x.r, 'en') },
    }));
    // The rules that can apply to one catalogue item (shown on the item in the catalogue).
    if (req.query.itemId) {
      const [it] = await db.select({ id: items.id, category: items.category }).from(items).where(eq(items.id, req.query.itemId));
      if (!it) throw notFound();
      const hearing = it.category === 'hearing_aids';
      list = list.filter((x) => x.active && (x.products === 'all' || (x.products === 'item' && x.itemId === it.id) || (x.products === 'hearing_aids' && hearing) || (x.products === 'accessories' && !hearing)));
    }
    return { items: list, today: todayIn(tz) };
  });

  const toRuleInput = (b: RuleBody, id: string, createdAt: Date): CommissionRuleInput => ({
    id,
    name: b.name,
    kind: b.kind,
    value: b.value,
    base: b.base,
    products: b.products,
    itemId: b.products === 'item' ? (b.itemId ?? null) : null,
    locationId: b.locationId ?? null,
    eligibility: b.eligibility,
    validFrom: b.validFrom ?? null,
    validTo: b.validTo ?? null,
    promo: b.promo,
    active: b.active,
    createdAt,
  });

  async function checkRefs(tx: Tx, scope: SQL, b: RuleBody) {
    if (b.products === 'item') {
      const [it] = await tx.select({ id: items.id, kind: items.kind }).from(items).where(eq(items.id, b.itemId!));
      if (!it || it.kind !== 'product') throw badRequest('Choose a product from the price list', { itemId: 'unknown' });
    }
    if (b.locationId) {
      const [loc] = await tx.select({ id: locations.id }).from(locations).where(and(scope, eq(locations.id, b.locationId)));
      if (!loc) throw badRequest('Unknown facility', { locationId: 'unknown' });
    }
  }

  r.post('/api/hq/commission-rules/preview', { schema: { body: z.object({ id: uuid.nullish(), rule: RuleBody }) } }, async (req) => {
    const actor = actorOf(req);
    hqScope(actor);
    let before: RuleRow | null = null;
    if (req.body.id) {
      const [row] = await db.select().from(commissionRules).where(eq(commissionRules.id, req.body.id));
      if (!row) throw notFound();
      before = row;
    }
    const id = before?.id ?? '00000000-0000-4000-8000-000000000000';
    return previewRuleChange(db, tz, { before, after: toRuleInput(req.body.rule, id, before?.createdAt ?? new Date()) });
  });

  r.post('/api/hq/commission-rules', { schema: { body: RuleBody } }, async (req, reply) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    const b = req.body;
    const out = await db.transaction(async (tx) => {
      await checkRefs(tx, scope, b);
      const input = toRuleInput(b, '', new Date());
      const [row] = await tx
        .insert(commissionRules)
        .values({ ...input, id: undefined, createdAt: undefined, description: b.description || null, createdBy: actor.userId, updatedBy: actor.userId })
        .returning();
      await audit(tx, actor, { action: 'commission.rule_created', entityType: 'commission_rule', entityId: row!.id, summary: `Commission rule "${row!.name}" created`, data: ruleAudit(row!) });
      const accruals = await syncScope(tx, ruleScope(tz, row), { tz, actorId: actor.userId });
      return { rule: row!, accrued: accruals.reduce((t, a) => t + a.count, 0) };
    });
    reply.code(201);
    return out;
  });

  r.patch('/api/hq/commission-rules/:id', { schema: { params: z.object({ id: uuid }), body: RuleBody.and(z.object({ lockVersion: z.number().int() })) } }, async (req) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    const b = req.body;
    return db.transaction(async (tx) => {
      const [before] = await tx.select().from(commissionRules).where(eq(commissionRules.id, req.params.id));
      if (!before) throw notFound();
      assertLockVersion(before.lockVersion, b.lockVersion);
      await checkRefs(tx, scope, b);
      const input = toRuleInput(b, before.id, before.createdAt);
      const [row] = await tx
        .update(commissionRules)
        .set({ ...input, id: undefined, createdAt: undefined, description: b.description || null, updatedBy: actor.userId, updatedAt: new Date(), lockVersion: before.lockVersion + 1 })
        .where(and(eq(commissionRules.id, before.id), eq(commissionRules.lockVersion, before.lockVersion)))
        .returning();
      if (!row) assertLockVersion(before.lockVersion + 1, before.lockVersion);
      await audit(tx, actor, { action: before.active && !row!.active ? 'commission.rule_deactivated' : 'commission.rule_updated', entityType: 'commission_rule', entityId: row!.id, summary: `Commission rule "${row!.name}" ${before.active && !row!.active ? 'deactivated' : 'updated'}`, data: { before: ruleAudit(before), after: ruleAudit(row!) } });
      const accruals = await syncScope(tx, ruleScope(tz, before, row), { tz, actorId: actor.userId });
      return { rule: row!, accrued: accruals.reduce((t, a) => t + a.count, 0) };
    });
  });

  r.delete('/api/hq/commission-rules/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    hqScope(actor);
    return db.transaction(async (tx) => {
      const [rule] = await tx.select().from(commissionRules).where(eq(commissionRules.id, req.params.id));
      if (!rule) throw notFound();
      const [used] = await tx.select({ n: sql<number>`count(*)::int` }).from(commissions).where(and(eq(commissions.ruleId, rule.id), inArray(commissions.status, ['accrued', 'approved', 'awaiting_payment', 'paid', 'cancelled'])));
      if (used!.n > 0) throw blocked('Commissions have already accrued under this rule: deactivate it instead, so the history stays', [{ code: 'rule_in_use' }]);
      await tx.delete(commissions).where(eq(commissions.ruleId, rule.id));
      await tx.delete(commissionRules).where(eq(commissionRules.id, rule.id));
      await audit(tx, actor, { action: 'commission.rule_deleted', entityType: 'commission_rule', entityId: rule.id, summary: `Commission rule "${rule.name}" deleted`, data: ruleAudit(rule) });
      await syncScope(tx, ruleScope(tz, rule), { tz, actorId: actor.userId });
      return { ok: true };
    });
  });

  // -------------------------------------------------------------------------
  // Statements

  async function sendStatement(
    reply: FastifyReply,
    actor: Actor,
    q: { format: 'xlsx' | 'pdf'; lang: Lang },
    rows: CommissionItem[],
    o: { facility: { name: string; code: string } | null; period: string; fileTag: string; payment?: Parameters<typeof renderStatement>[0]['payment'] },
  ) {
    const lang = q.lang;
    const base = `${lang === 'en' ? 'commissions' : 'provvigioni'}-${o.fileTag.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}-${todayIn(tz)}`;
    await audit(db, actor, { action: 'commission.exported', entityType: 'commission', summary: `${rows.length} rows ${q.format.toUpperCase()} (${o.facility?.name ?? 'network'}, ${o.period})`, data: { format: q.format, rows: rows.length, payment: o.payment?.number ?? null } });
    reply.header('cache-control', 'no-store');
    const ruleText = (row: CommissionItem) => (row.kind === 'adjustment' ? (lang === 'en' ? 'Manual adjustment' : 'Rettifica manuale') : row.rule ? `${row.rule.name} · ${ruleLabel(row.rule, lang)}` : '');
    const statementRows: StatementRow[] = rows.map((row) => ({
      number: row.number,
      date: row.periodOn,
      kind: row.kind,
      contract: row.contract?.number ?? null,
      patient: row.patient?.code ?? null,
      facility: o.facility ? null : row.location.name,
      products: row.products.join(', '),
      rule: ruleText(row),
      amountCents: row.amountCents,
      status: row.status,
      payment: row.payment ? `${row.payment.number}${row.payment.paidOn ? ` · ${fmtDay(row.payment.paidOn)}` : ''}` : null,
      note: row.reason,
    }));
    if (q.format === 'pdf') {
      const pdf = await renderStatement({ lang, facility: o.facility, period: o.period, payment: o.payment ?? null, summary: commissionSummary(rows), rows: statementRows });
      reply.header('content-type', 'application/pdf');
      reply.header('content-disposition', `attachment; filename="${base}.pdf"`);
      return reply.send(pdf);
    }
    const H = lang === 'en'
      ? ['Number', 'Type', 'Date', 'Facility', 'Facility code', 'Contract', 'Contract date', 'Patient code', 'Products', 'Contract value', 'Rule', 'Terms', 'Units', 'Base', 'Amount', 'Status', 'Accrued on', 'Payment', 'Paid on', 'Payment reference', 'Notes']
      : ['Numero', 'Tipo', 'Data', 'Struttura', 'Codice struttura', 'Contratto', 'Data contratto', 'Codice paziente', 'Prodotti', 'Valore contratto', 'Regola', 'Condizioni', 'Unità', 'Base di calcolo', 'Importo', 'Stato', 'Maturata il', 'Pagamento', 'Pagata il', 'Riferimento pagamento', 'Note'];
    const columns: XlsxColumn[] = [
      { header: H[0]!, width: 17 },
      { header: H[1]!, width: 13 },
      { header: H[2]!, width: 12, type: 'date' },
      ...(o.facility ? [] : [{ header: H[3]!, width: 28 }, { header: H[4]!, width: 12 }]),
      { header: H[5]!, width: 15 },
      { header: H[6]!, width: 13, type: 'date' },
      { header: H[7]!, width: 13 },
      { header: H[8]!, width: 30 },
      { header: H[9]!, width: 14, type: 'money' },
      { header: H[10]!, width: 28 },
      { header: H[11]!, width: 24 },
      { header: H[12]!, width: 8, type: 'number' },
      { header: H[13]!, width: 14, type: 'money' },
      { header: H[14]!, width: 13, type: 'money' },
      { header: H[15]!, width: 20 },
      { header: H[16]!, width: 12, type: 'date' },
      { header: H[17]!, width: 14 },
      { header: H[18]!, width: 12, type: 'date' },
      { header: H[19]!, width: 22 },
      { header: H[20]!, width: 36 },
    ];
    const asDate = (d: string | null | undefined) => (d ? new Date(`${d.slice(0, 10)}T12:00:00Z`) : null);
    const kindLabel = (k: string) => (k === 'adjustment' ? (lang === 'en' ? 'Adjustment' : 'Rettifica') : lang === 'en' ? 'Commission' : 'Provvigione');
    const table: Cell[][] = rows.map((row) => [
      row.number ?? (lang === 'en' ? 'Estimate' : 'Stima'),
      kindLabel(row.kind),
      asDate(row.periodOn),
      ...(o.facility ? [] : [row.location.name, row.location.code]),
      row.contract?.number ?? '',
      asDate(row.contract?.date),
      row.patient?.code ?? '',
      row.products.join(', '),
      row.contractValueCents !== null ? row.contractValueCents / 100 : null,
      row.kind === 'adjustment' ? kindLabel('adjustment') : (row.rule?.name ?? ''),
      row.rule ? ruleLabel(row.rule, lang) : '',
      row.units || null,
      row.baseCents ? row.baseCents / 100 : null,
      row.amountCents / 100,
      STATUS[lang][row.status] ?? row.status,
      asDate(row.accruedOn),
      row.payment?.number ?? '',
      asDate(row.payment?.paidOn),
      row.payment?.reference ?? '',
      row.reason ?? row.cancelReason ?? '',
    ]);
    const title = `${lang === 'en' ? 'Commission statement' : 'Estratto provvigioni'} – ${o.facility ? `${o.facility.name} · ${o.facility.code}` : lang === 'en' ? 'Otofarma network' : 'Rete Otofarma'} – ${o.period}`;
    const file = buildXlsx({ sheetName: lang === 'en' ? 'Commissions' : 'Provvigioni', title, columns, rows: table, timeZone: tz });
    reply.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    reply.header('content-disposition', `attachment; filename="${base}.xlsx"`);
    return reply.send(Buffer.from(file));
  }
}

const fmtDay = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};

const MONTHS: Record<Lang, string[]> = {
  it: ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

function periodLabel(f: CommissionFilters, year: number, lang: Lang) {
  return f.month ? `${MONTHS[lang][f.month - 1]} ${year}` : lang === 'en' ? `Year ${year}` : `Anno ${year}`;
}

function ruleAudit(r: RuleRow) {
  return { name: r.name, kind: r.kind, value: r.value, base: r.base, products: r.products, itemId: r.itemId, locationId: r.locationId, eligibility: r.eligibility, validFrom: r.validFrom, validTo: r.validTo, promo: r.promo, active: r.active };
}

/** The agreement a facility works under today: the network's rules and its own, active now or starting later. */
async function agreementFor(db: Tx | AppContext['db'], locationId: string, today: string) {
  const rows = await db
    .select({ r: commissionRules, itemName: items.name })
    .from(commissionRules)
    .leftJoin(items, eq(items.id, commissionRules.itemId))
    .where(and(eq(commissionRules.active, true), or(isNull(commissionRules.locationId), eq(commissionRules.locationId, locationId)), or(isNull(commissionRules.validTo), gte(commissionRules.validTo, today))))
    .orderBy(asc(commissionRules.promo), sql`${commissionRules.locationId} is not null`, sql`case ${commissionRules.products} when 'hearing_aids' then 0 when 'item' then 1 when 'all' then 2 else 3 end`, asc(commissionRules.name));
  return rows.map(({ r, itemName }) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    kind: r.kind,
    value: r.value,
    base: r.base,
    products: r.products,
    itemName,
    eligibility: r.eligibility,
    validFrom: r.validFrom,
    validTo: r.validTo,
    promo: r.promo,
    own: r.locationId === locationId,
    upcoming: !!r.validFrom && r.validFrom > today,
  }));
}

