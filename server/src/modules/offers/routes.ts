import { aliasedTable, and, asc, desc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  ACQUISITION_TYPES,
  agreedPriceCents,
  FREQUENCIES,
  OBLIGATION_BASIS,
  OBLIGATION_TYPES,
  OFFER_KINDS,
  PAY_FIGURE_KINDS,
  PAYMENT_KINDS,
  PRICE_TREATMENT,
} from '@oto/shared';
import { actorOf, idempotencyKey, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import {
  approvalRules,
  approvals,
  dealParties,
  deals,
  dealSites,
  docTemplates,
  documentBlobs,
  documents,
  offerObligations,
  offerPayFigures,
  offerPayments,
  offerSites,
  offerVersions,
  users,
} from '../../db/schema.js';
import { canOnDeal, dealScopeCondition, dealVisibility, requireOnDeal, type Actor } from '../../lib/access.js';
import { badRequest, blocked, notFound } from '../../lib/errors.js';
import { assertLockVersion, audit, notify, runIdempotent, sha256, todayIn } from '../../lib/platform.js';
import { logActivity } from '../deals/routes.js';
import { bumpDeal, loadDealFor } from '../deals/service.js';
import { diffVersions, type ComparableVersion } from './diff.js';
import { renderOfferPdf } from './pdf.js';

const uuid = z.string().uuid();
const isoDate = z.string().date();
const cents = z.number().int().min(0).max(1_000_000_000_00);

const OfferInput = z
  .object({
    kind: z.enum(OFFER_KINDS),
    title: z.string().trim().min(2).max(200),
    validUntil: isoDate.nullable().optional(),
    acquisitionType: z.enum(ACQUISITION_TYPES),
    percentAcquired: z.number().min(0).max(100).nullable().optional(),
    fixedConsiderationCents: cents,
    payableToSellersCents: cents.default(0),
    payableTreatment: z.enum(PRICE_TREATMENT).default('included'),
    debtAssumedCents: cents.default(0),
    debtTreatment: z.enum(PRICE_TREATMENT).default('included'),
    terms: z.string().trim().max(10000).nullable().optional(),
    changeSummary: z.string().trim().max(1000).nullable().optional(),
    siteIds: z.array(uuid).min(1, 'Choose at least one site').max(50),
    obligations: z
      .array(
        z
          .object({
            type: z.enum(OBLIGATION_TYPES),
            description: z.string().trim().max(500).nullable().optional(),
            payer: z.string().trim().min(2).max(120),
            payee: z.string().trim().min(2).max(120),
            basis: z.enum(OBLIGATION_BASIS),
            amountCents: cents.nullable().optional(),
            percent: z.number().min(0).max(100).nullable().optional(),
            frequency: z.enum(FREQUENCIES),
            startOn: isoDate.nullable().optional(),
            endOn: isoDate.nullable().optional(),
            ownerId: uuid.nullable().optional(),
          })
          .superRefine((o, c) => {
            if (o.basis === 'percent_of_revenue' && o.percent == null) c.addIssue({ code: 'custom', path: ['percent'], message: 'Enter the percentage' });
            if (o.basis !== 'percent_of_revenue' && o.amountCents == null) c.addIssue({ code: 'custom', path: ['amountCents'], message: 'Enter the amount' });
            if (o.startOn && o.endOn && o.endOn < o.startOn) c.addIssue({ code: 'custom', path: ['endOn'], message: 'End is before start' });
          }),
      )
      .max(50)
      .default([]),
    payments: z
      .array(
        z.object({
          kind: z.enum(PAYMENT_KINDS),
          description: z.string().trim().max(300).nullable().optional(),
          amountCents: cents,
          dueOn: isoDate.nullable().optional(),
          milestone: z.string().trim().max(200).nullable().optional(),
          settlementRef: z.string().trim().max(120).nullable().optional(),
        }),
      )
      .max(60)
      .default([]),
    payFigures: z
      .array(
        z.object({
          personLabel: z.string().trim().min(2).max(120),
          figureKind: z.enum(PAY_FIGURE_KINDS),
          amountCents: cents,
          frequency: z.enum(['monthly', 'yearly']).default('yearly'),
        }),
      )
      .max(60)
      .default([]),
  })
  .superRefine((v, c) => {
    if (v.acquisitionType === 'share' && (v.percentAcquired == null || v.percentAcquired <= 0)) {
      c.addIssue({ code: 'custom', path: ['percentAcquired'], message: 'Enter the percentage acquired' });
    }
  });
type OfferInputT = z.infer<typeof OfferInput>;

/** Loads a version, its deal (scope-checked) and the actor's visibility. Terms are restricted. */
async function loadVersion(tx: Tx, actor: Actor, id: string, forUpdate = false) {
  const q = tx.select().from(offerVersions).where(eq(offerVersions.id, id)).limit(1);
  const [v] = forUpdate ? await q.for('update') : await q;
  if (!v) throw notFound('Version not found');
  const deal = await loadDealFor(tx, actor, v.dealId, { forUpdate });
  const vis = dealVisibility(actor, deal);
  if (!vis.terms) throw notFound('Version not found');
  return { v, deal, vis };
}

async function writeChildren(tx: Tx, versionId: string, dealId: string, b: OfferInputT) {
  const sites = await tx.select({ id: dealSites.id }).from(dealSites).where(and(eq(dealSites.dealId, dealId), inArray(dealSites.id, b.siteIds)));
  if (sites.length !== new Set(b.siteIds).size) throw badRequest('Some sites do not belong to this deal', { siteIds: 'Unknown site' });
  await tx.delete(offerSites).where(eq(offerSites.offerVersionId, versionId));
  await tx.delete(offerObligations).where(eq(offerObligations.offerVersionId, versionId));
  await tx.delete(offerPayments).where(eq(offerPayments.offerVersionId, versionId));
  await tx.delete(offerPayFigures).where(eq(offerPayFigures.offerVersionId, versionId));
  await tx.insert(offerSites).values([...new Set(b.siteIds)].map((s) => ({ offerVersionId: versionId, dealSiteId: s })));
  if (b.obligations.length)
    await tx.insert(offerObligations).values(
      b.obligations.map((o, i) => ({
        offerVersionId: versionId,
        type: o.type,
        description: o.description ?? null,
        payer: o.payer,
        payee: o.payee,
        basis: o.basis,
        amountCents: o.basis === 'percent_of_revenue' ? null : (o.amountCents ?? null),
        percentBp: o.basis === 'percent_of_revenue' ? Math.round((o.percent ?? 0) * 100) : null,
        frequency: o.frequency,
        startOn: o.startOn ?? null,
        endOn: o.endOn ?? null,
        ownerId: o.ownerId ?? null,
        sort: i,
      })),
    );
  if (b.payments.length)
    await tx.insert(offerPayments).values(
      b.payments.map((p, i) => ({ offerVersionId: versionId, kind: p.kind, description: p.description ?? null, amountCents: p.amountCents, dueOn: p.dueOn ?? null, milestone: p.milestone ?? null, settlementRef: p.settlementRef ?? null, sort: i })),
    );
  if (b.payFigures.length)
    await tx.insert(offerPayFigures).values(b.payFigures.map((p, i) => ({ offerVersionId: versionId, ...p, sort: i })));
}

function headerValues(b: OfferInputT) {
  return {
    kind: b.kind,
    title: b.title,
    validUntil: b.validUntil ?? null,
    acquisitionType: b.acquisitionType,
    percentAcquiredBp: b.acquisitionType === 'share' && b.percentAcquired != null ? Math.round(b.percentAcquired * 100) : null,
    fixedConsiderationCents: b.fixedConsiderationCents,
    payableToSellersCents: b.payableToSellersCents,
    payableTreatment: b.payableTreatment,
    debtAssumedCents: b.debtAssumedCents,
    debtTreatment: b.debtTreatment,
    agreedPriceCents: agreedPriceCents(b),
    terms: b.terms ?? null,
    changeSummary: b.changeSummary ?? null,
  };
}

function kindsForStage(stage: string): string[] {
  if (stage === 'offer') return ['offer', 'loi'];
  if (stage === 'final_agreement') return ['final_agreement'];
  return [];
}

/** Full version with children; pay figures only for those who can see payroll terms. */
export async function versionFull(tx: Tx, v: typeof offerVersions.$inferSelect, payroll: boolean) {
  // Sequential on purpose: this may run inside a transaction (single connection).
  const sites = await tx
      .select({ id: dealSites.id, label: dealSites.label, addressLine: dealSites.addressLine, city: dealSites.city })
      .from(offerSites)
      .innerJoin(dealSites, eq(dealSites.id, offerSites.dealSiteId))
      .where(eq(offerSites.offerVersionId, v.id))
      .orderBy(dealSites.label);
  const obligations = await tx.select().from(offerObligations).where(eq(offerObligations.offerVersionId, v.id)).orderBy(offerObligations.sort);
  const payments = await tx.select().from(offerPayments).where(eq(offerPayments.offerVersionId, v.id)).orderBy(offerPayments.sort);
  const payFigures = await (payroll ? tx.select().from(offerPayFigures).where(eq(offerPayFigures.offerVersionId, v.id)).orderBy(offerPayFigures.sort) : Promise.resolve([]));
  const approvalRows = await tx
      .select({ ap: approvals, approverName: users.name })
      .from(approvals)
      .leftJoin(users, eq(users.id, approvals.approverId))
      .where(and(eq(approvals.subjectType, 'offer_version'), eq(approvals.subjectId, v.id)))
      .orderBy(desc(approvals.createdAt));
  const pdf = await (v.pdfDocumentId ? tx.select({ id: documents.id, filename: documents.filename }).from(documents).where(eq(documents.id, v.pdfDocumentId)) : Promise.resolve([]));
  const names = await tx
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(inArray(users.id, [v.submittedBy, v.decidedBy, v.issuedBy, v.createdBy, v.designatedApproverId].filter((x): x is string => !!x)));
  const nameOf = (id: string | null) => (id ? (names.find((n) => n.id === id)?.name ?? null) : null);
  return {
    ...v,
    sites,
    obligations,
    payments,
    payFigures,
    payrollVisible: payroll,
    approvals: approvalRows.map((x) => ({ ...x.ap, approverName: x.approverName })),
    pdf: pdf[0] ?? null,
    submittedByName: nameOf(v.submittedBy),
    decidedByName: nameOf(v.decidedBy),
    issuedByName: nameOf(v.issuedBy),
    createdByName: nameOf(v.createdBy),
    designatedApproverName: nameOf(v.designatedApproverId),
    cashByPeriod: cashByPeriod(payments),
  };
}

/** Cash due per calendar quarter (brief section 3: "Show cash due by period"). */
export function cashByPeriod(payments: { amountCents: number; dueOn: string | null }[]) {
  const map = new Map<string, number>();
  for (const p of payments) {
    const key = p.dueOn ? `${p.dueOn.slice(0, 4)}-Q${Math.floor((Number(p.dueOn.slice(5, 7)) - 1) / 3) + 1}` : 'Unscheduled';
    map.set(key, (map.get(key) ?? 0) + p.amountCents);
  }
  return [...map.entries()].sort(([a], [b]) => (a === 'Unscheduled' ? 1 : b === 'Unscheduled' ? -1 : a.localeCompare(b))).map(([period, amountCents]) => ({ period, amountCents }));
}

function comparable(full: Awaited<ReturnType<typeof versionFull>>): ComparableVersion {
  return {
    ...full,
    sites: full.sites.map((s) => ({ id: s.id, label: s.label })),
    obligations: full.obligations,
    payments: full.payments,
    payFigures: full.payrollVisible ? full.payFigures : undefined,
  };
}

/** The approval rule that covers an amount: active, matching kind, narrowest band first. */
async function findRule(tx: Tx, kind: string, amount: number) {
  const rules = await tx
    .select()
    .from(approvalRules)
    .where(
      and(
        eq(approvalRules.active, true),
        or(eq(approvalRules.appliesTo, 'any'), eq(approvalRules.appliesTo, kind)),
        lte(approvalRules.minAmountCents, amount),
        or(isNull(approvalRules.maxAmountCents), gt(approvalRules.maxAmountCents, amount)),
      ),
    )
    .orderBy(desc(approvalRules.minAmountCents), sql`case when ${approvalRules.appliesTo} = 'any' then 1 else 0 end`);
  return rules[0];
}

export function registerOfferRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  // --- Create a draft --------------------------------------------------------------

  r.post('/api/deals/:id/offers', { schema: { params: z.object({ id: uuid }), body: OfferInput } }, async (req, reply) => {
    const actor = actorOf(req);
    const out = await db.transaction(async (tx) => {
      const deal = await loadDealFor(tx, actor, req.params.id, { forUpdate: true });
      requireOnDeal(actor, deal, 'offer.prepare');
      if (!dealVisibility(actor, deal).terms) throw notFound();
      const allowed = kindsForStage(deal.stage);
      if (!allowed.includes(req.body.kind)) throw blocked(allowed.length ? `At this stage you can prepare: ${allowed.join(', ')}` : 'Offers are prepared at the Offer or Final agreement stage');
      const drafts = await tx
        .select({ id: offerVersions.id })
        .from(offerVersions)
        .where(and(eq(offerVersions.dealId, deal.id), inArray(offerVersions.status, ['draft', 'submitted'])));
      if (drafts.length) throw blocked('Finish or withdraw the version already in progress first');
      const [{ next }] = (await tx
        .select({ next: sql<number>`coalesce(max(${offerVersions.versionNo}), 0)::int + 1` })
        .from(offerVersions)
        .where(eq(offerVersions.dealId, deal.id))) as [{ next: number }];
      const [tpl] = await tx.select().from(docTemplates).where(and(eq(docTemplates.kind, req.body.kind), eq(docTemplates.active, true)));
      const [v] = await tx
        .insert(offerVersions)
        .values({ ...headerValues(req.body), dealId: deal.id, versionNo: next, status: 'draft', createdBy: actor.userId, templateId: tpl?.id ?? null, templateVersion: tpl?.version ?? null })
        .returning();
      await writeChildren(tx, v!.id, deal.id, req.body);
      await bumpDeal(tx, deal.id, actor.userId);
      await logActivity(tx, deal.id, actor, 'system', `Prepared ${req.body.kind} version ${next}`, { msg: 'prepared', params: { kind: req.body.kind, n: next } });
      await audit(tx, actor, { action: 'offer.created', entityType: 'offer_version', entityId: v!.id, dealId: deal.id, data: { versionNo: next, kind: req.body.kind, agreedPriceCents: v!.agreedPriceCents } });
      return v!;
    });
    reply.code(201);
    return out;
  });

  // --- Read ------------------------------------------------------------------------

  r.get('/api/offers/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { v, deal, vis } = await loadVersion(db, actor, req.params.id);
    const full = await versionFull(db, v, vis.docClasses.has('payroll'));
    const previous = v.basedOnId
      ? (await db.select().from(offerVersions).where(eq(offerVersions.id, v.basedOnId)))[0]
      : (await db.select().from(offerVersions).where(and(eq(offerVersions.dealId, v.dealId), sql`${offerVersions.versionNo} < ${v.versionNo}`)).orderBy(desc(offerVersions.versionNo)).limit(1))[0];
    const diff = previous ? diffVersions(comparable(await versionFull(db, previous, vis.docClasses.has('payroll'))), comparable(full)) : [];
    const latestOfKind = (await db.select({ id: offerVersions.id }).from(offerVersions).where(eq(offerVersions.dealId, v.dealId)).orderBy(desc(offerVersions.versionNo)).limit(1))[0];
    return {
      version: full,
      deal: { id: deal.id, number: deal.number, name: deal.name, stage: deal.stage, lockVersion: deal.lockVersion },
      previous: previous ? { id: previous.id, versionNo: previous.versionNo, status: previous.status } : null,
      diff,
      isLatest: latestOfKind?.id === v.id,
      permissions: {
        edit: v.status === 'draft' && canOnDeal(actor, deal, 'offer.prepare'),
        submit: v.status === 'draft' && canOnDeal(actor, deal, 'offer.submit'),
        withdraw: v.status === 'submitted' && v.submittedBy === actor.userId,
        decide: v.status === 'submitted' && v.designatedApproverId === actor.userId && v.submittedBy !== actor.userId && canOnDeal(actor, deal, 'offer.approve'),
        issue: v.status === 'approved' && latestOfKind?.id === v.id && canOnDeal(actor, deal, 'offer.issue'),
        revise: ['approved', 'issued', 'rejected', 'submitted'].includes(v.status) && latestOfKind?.id === v.id && canOnDeal(actor, deal, 'offer.prepare') && kindsForStage(deal.stage).length > 0,
      },
    };
  });

  // --- Edit a draft (optimistic locking) -------------------------------------------------

  r.put('/api/offers/:id', { schema: { params: z.object({ id: uuid }), body: z.intersection(OfferInput, z.object({ lockVersion: z.number().int() })) } }, async (req) => {
    const actor = actorOf(req);
    return db.transaction(async (tx) => {
      const { v, deal } = await loadVersion(tx, actor, req.params.id, true);
      requireOnDeal(actor, deal, 'offer.prepare');
      assertLockVersion(v.lockVersion, req.body.lockVersion);
      // Approval follows the version: anything not in draft is frozen. Changes need a new revision.
      if (v.status !== 'draft') throw blocked('Only drafts can be edited. Create a new revision to change approved terms.');
      if (req.body.kind !== v.kind && !kindsForStage(deal.stage).includes(req.body.kind)) throw blocked('That document type is not allowed at this stage');
      const [updated] = await tx
        .update(offerVersions)
        .set({ ...headerValues(req.body), updatedAt: new Date(), lockVersion: v.lockVersion + 1 })
        .where(eq(offerVersions.id, v.id))
        .returning();
      await writeChildren(tx, v.id, deal.id, req.body);
      await bumpDeal(tx, deal.id, actor.userId);
      await audit(tx, actor, { action: 'offer.updated', entityType: 'offer_version', entityId: v.id, dealId: deal.id, data: { agreedPriceCents: updated!.agreedPriceCents } });
      return updated;
    });
  });

  // --- Revise: a change to approved terms creates a new version needing fresh approval ---

  r.post('/api/offers/:id/revise', { schema: { params: z.object({ id: uuid }), body: z.object({ changeSummary: z.string().trim().min(3).max(1000) }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const out = await db.transaction(async (tx) => {
      const { v, deal } = await loadVersion(tx, actor, req.params.id, true);
      requireOnDeal(actor, deal, 'offer.prepare');
      const allowed = kindsForStage(deal.stage);
      if (!allowed.length) throw blocked('Offers are prepared at the Offer or Final agreement stage');
      const [latest] = await tx.select().from(offerVersions).where(eq(offerVersions.dealId, deal.id)).orderBy(desc(offerVersions.versionNo)).limit(1);
      if (latest?.id !== v.id) throw blocked('Revise the latest version');
      if (v.status === 'draft') throw blocked('This version is still a draft; edit it directly');
      const full = await versionFull(tx, v, true);
      const kind = allowed.includes(v.kind) ? v.kind : allowed[0]!;
      // The earlier version stays available to authorised HQ users, but can no longer be issued.
      if (['submitted', 'approved'].includes(v.status)) {
        await tx.update(offerVersions).set({ status: 'superseded', updatedAt: new Date() }).where(eq(offerVersions.id, v.id));
        await tx.update(approvals).set({ status: 'cancelled', decidedAt: new Date() }).where(and(eq(approvals.subjectId, v.id), eq(approvals.status, 'pending')));
      }
      const [n] = await tx
        .insert(offerVersions)
        .values({
          dealId: deal.id,
          versionNo: v.versionNo + 1,
          kind,
          status: 'draft',
          title: v.title,
          validUntil: v.validUntil,
          currency: v.currency,
          acquisitionType: v.acquisitionType,
          percentAcquiredBp: v.percentAcquiredBp,
          fixedConsiderationCents: v.fixedConsiderationCents,
          payableToSellersCents: v.payableToSellersCents,
          payableTreatment: v.payableTreatment,
          debtAssumedCents: v.debtAssumedCents,
          debtTreatment: v.debtTreatment,
          agreedPriceCents: v.agreedPriceCents,
          terms: v.terms,
          changeSummary: req.body.changeSummary,
          basedOnId: v.id,
          createdBy: actor.userId,
          templateId: v.templateId,
          templateVersion: v.templateVersion,
        })
        .returning();
      const copy: OfferInputT = {
        kind: kind as OfferInputT['kind'],
        title: v.title,
        acquisitionType: v.acquisitionType as OfferInputT['acquisitionType'],
        fixedConsiderationCents: v.fixedConsiderationCents,
        payableToSellersCents: v.payableToSellersCents,
        payableTreatment: v.payableTreatment as 'included',
        debtAssumedCents: v.debtAssumedCents,
        debtTreatment: v.debtTreatment as 'included',
        siteIds: full.sites.map((s) => s.id),
        obligations: full.obligations.map((o) => ({
          type: o.type as never,
          description: o.description,
          payer: o.payer,
          payee: o.payee,
          basis: o.basis as never,
          amountCents: o.amountCents,
          percent: o.percentBp == null ? null : o.percentBp / 100,
          frequency: o.frequency as never,
          startOn: o.startOn,
          endOn: o.endOn,
          ownerId: o.ownerId,
        })),
        payments: full.payments.map((p) => ({ kind: p.kind as never, description: p.description, amountCents: p.amountCents, dueOn: p.dueOn, milestone: p.milestone, settlementRef: p.settlementRef })),
        payFigures: full.payFigures.map((p) => ({ personLabel: p.personLabel, figureKind: p.figureKind as never, amountCents: p.amountCents, frequency: p.frequency as never })),
      };
      await writeChildren(tx, n!.id, deal.id, copy);
      await bumpDeal(tx, deal.id, actor.userId);
      await logActivity(tx, deal.id, actor, 'system', `Created version ${n!.versionNo} from version ${v.versionNo}: ${req.body.changeSummary}`, { msg: 'revised', params: { n: n!.versionNo, prev: v.versionNo, summary: req.body.changeSummary } });
      await audit(tx, actor, { action: 'offer.revised', entityType: 'offer_version', entityId: n!.id, dealId: deal.id, data: { from: v.versionNo, to: n!.versionNo } });
      return n!;
    });
    reply.code(201);
    return out;
  });

  // --- Submit for approval --------------------------------------------------------------

  r.post('/api/offers/:id/submit', { schema: { params: z.object({ id: uuid }), body: z.object({ lockVersion: z.number().int() }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const res = await runIdempotent(db, actor, `offer.submit:${req.params.id}`, idempotencyKey(req), async (tx) => {
      const { v, deal } = await loadVersion(tx, actor, req.params.id, true);
      requireOnDeal(actor, deal, 'offer.submit');
      assertLockVersion(v.lockVersion, req.body.lockVersion);
      if (v.status !== 'draft') throw blocked('Only drafts can be submitted');
      if (v.agreedPriceCents <= 0 && v.kind !== 'final_agreement' && deal.dealModel !== 'franchise' && deal.dealModel !== 'hosted') {
        throw blocked('Enter the price before submitting');
      }
      const rule = await findRule(tx, v.kind, v.agreedPriceCents);
      if (!rule) throw blocked('No approval rule covers this amount. Ask an HQ administrator to set one.');
      // Separation of duties: the person who submits terms can never approve them.
      if (rule.approverId === actor.userId) {
        throw blocked('You are the designated approver for this amount and cannot approve your own submission. Ask HQ to designate another approver.');
      }
      const [updated] = await tx
        .update(offerVersions)
        .set({
          status: 'submitted',
          submittedBy: actor.userId,
          submittedAt: new Date(),
          approvalRuleId: rule.id,
          mandate: rule.mandate ?? rule.name,
          designatedApproverId: rule.approverId,
          updatedAt: new Date(),
          lockVersion: v.lockVersion + 1,
        })
        .where(eq(offerVersions.id, v.id))
        .returning();
      await tx.insert(approvals).values({
        subjectType: 'offer_version',
        subjectId: v.id,
        dealId: deal.id,
        requestedBy: actor.userId,
        approverId: rule.approverId,
        ruleId: rule.id,
        amountCents: v.agreedPriceCents,
      });
      await bumpDeal(tx, deal.id, actor.userId);
      await logActivity(tx, deal.id, actor, 'system', `Submitted version ${v.versionNo} for approval`, { msg: 'submitted', params: { n: v.versionNo } });
      await audit(tx, actor, { action: 'offer.submitted', entityType: 'offer_version', entityId: v.id, dealId: deal.id, data: { ruleId: rule.id, approverId: rule.approverId, agreedPriceCents: v.agreedPriceCents } });
      await notify(tx, rule.approverId, {
        kind: 'approval_requested',
        title: `Approval needed: ${deal.name} v${v.versionNo}`,
        body: `${actor.name} submitted ${v.kind.replace('_', ' ')} terms`,
        link: `/hq/approvals?version=${v.id}`,
        eventKey: `approval:${v.id}`,
        params: { deal: deal.name, n: v.versionNo, name: actor.name, kind: v.kind },
      });
      return { status: 200, body: updated };
    });
    reply.code(res.status);
    return res.body;
  });

  r.post('/api/offers/:id/withdraw', { schema: { params: z.object({ id: uuid }), body: z.object({ lockVersion: z.number().int() }) } }, async (req) => {
    const actor = actorOf(req);
    return db.transaction(async (tx) => {
      const { v, deal } = await loadVersion(tx, actor, req.params.id, true);
      assertLockVersion(v.lockVersion, req.body.lockVersion);
      if (v.status !== 'submitted' || v.submittedBy !== actor.userId) throw blocked('Only the person who submitted can withdraw it, before a decision');
      const [updated] = await tx
        .update(offerVersions)
        .set({ status: 'draft', submittedAt: null, submittedBy: null, designatedApproverId: null, approvalRuleId: null, updatedAt: new Date(), lockVersion: v.lockVersion + 1 })
        .where(eq(offerVersions.id, v.id))
        .returning();
      await tx.update(approvals).set({ status: 'cancelled', decidedAt: new Date() }).where(and(eq(approvals.subjectId, v.id), eq(approvals.status, 'pending')));
      await logActivity(tx, deal.id, actor, 'system', `Withdrew version ${v.versionNo} from approval`, { msg: 'withdrawn', params: { n: v.versionNo } });
      await audit(tx, actor, { action: 'offer.withdrawn', entityType: 'offer_version', entityId: v.id, dealId: deal.id });
      return updated;
    });
  });

  // --- Decide (designated approver only) ----------------------------------------------

  r.post(
    '/api/offers/:id/decide',
    { schema: { params: z.object({ id: uuid }), body: z.object({ lockVersion: z.number().int(), decision: z.enum(['approve', 'reject']), comment: z.string().trim().max(2000).optional() }) } },
    async (req, reply) => {
      const actor = actorOf(req);
      const res = await runIdempotent(db, actor, `offer.decide:${req.params.id}`, idempotencyKey(req), async (tx) => {
        const { v, deal } = await loadVersion(tx, actor, req.params.id, true);
        requireOnDeal(actor, deal, 'offer.approve');
        assertLockVersion(v.lockVersion, req.body.lockVersion);
        if (v.status !== 'submitted') throw blocked('This version is not waiting for a decision');
        if (v.submittedBy === actor.userId) throw blocked('You cannot approve your own submission');
        if (v.designatedApproverId !== actor.userId) throw blocked('Only the designated approver can decide this version');
        if (req.body.decision === 'reject' && !req.body.comment) throw badRequest('Say why it was rejected', { comment: 'Required when rejecting' });
        const status = req.body.decision === 'approve' ? 'approved' : 'rejected';
        const [updated] = await tx
          .update(offerVersions)
          .set({ status, decidedBy: actor.userId, decidedAt: new Date(), decisionNote: req.body.comment ?? null, updatedAt: new Date(), lockVersion: v.lockVersion + 1 })
          .where(eq(offerVersions.id, v.id))
          .returning();
        await tx
          .update(approvals)
          .set({ status: status === 'approved' ? 'approved' : 'rejected', comment: req.body.comment ?? null, decidedAt: new Date() })
          .where(and(eq(approvals.subjectId, v.id), eq(approvals.status, 'pending')));
        await bumpDeal(tx, deal.id, actor.userId);
        await logActivity(tx, deal.id, actor, 'decision', `${status === 'approved' ? 'Approved' : 'Rejected'} version ${v.versionNo}${req.body.comment ? `: ${req.body.comment}` : ''}`, { msg: `${status}${req.body.comment ? 'WithComment' : ''}`, params: { n: v.versionNo, comment: req.body.comment ?? '' } });
        await audit(tx, actor, { action: `offer.${status}`, entityType: 'offer_version', entityId: v.id, dealId: deal.id, data: { versionNo: v.versionNo } });
        if (v.submittedBy) {
          await notify(tx, v.submittedBy, { kind: 'approval_decided', title: `${deal.name} v${v.versionNo} ${status}`, body: req.body.comment, link: `/hq/deals/${deal.id}?tab=offers`, eventKey: `decided:${v.id}`, params: { deal: deal.name, n: v.versionNo, status } });
        }
        return { status: 200, body: updated };
      });
      reply.code(res.status);
      return res.body;
    },
  );

  // --- Issue (dated PDF from the HQ template; only the latest approved version) ----------

  r.post(
    '/api/offers/:id/issue',
    { schema: { params: z.object({ id: uuid }), body: z.object({ lockVersion: z.number().int(), recipients: z.array(z.string().trim().min(2).max(200)).min(1).max(20) }) } },
    async (req, reply) => {
      const actor = actorOf(req);
      const res = await runIdempotent(db, actor, `offer.issue:${req.params.id}`, idempotencyKey(req), async (tx) => {
        const { v, deal } = await loadVersion(tx, actor, req.params.id, true);
        requireOnDeal(actor, deal, 'offer.issue');
        assertLockVersion(v.lockVersion, req.body.lockVersion);
        if (v.status !== 'approved') throw blocked('Only an approved version can be issued');
        const [latest] = await tx.select({ id: offerVersions.id }).from(offerVersions).where(eq(offerVersions.dealId, deal.id)).orderBy(desc(offerVersions.versionNo)).limit(1);
        if (latest?.id !== v.id) throw blocked('A newer version exists; it must be approved before anything is issued');
        const today = todayIn(config.TIME_ZONE);
        const pdf = await buildPdf(tx, v, deal, false, today);
        const [doc] = await tx
          .insert(documents)
          .values({
            dealId: deal.id,
            offerVersionId: v.id,
            kind: 'offer_pdf',
            title: `${v.title} v${v.versionNo}`,
            filename: `${deal.number}-v${v.versionNo}-${v.kind}.pdf`,
            mime: 'application/pdf',
            sizeBytes: pdf.length,
            sha256: sha256(pdf),
            docClass: 'finance',
            uploadedBy: actor.userId,
          })
          .returning();
        await tx.insert(documentBlobs).values({ documentId: doc!.id, content: pdf });
        const [updated] = await tx
          .update(offerVersions)
          .set({ status: 'issued', issuedBy: actor.userId, issuedAt: new Date(), issuedTo: req.body.recipients, pdfDocumentId: doc!.id, updatedAt: new Date(), lockVersion: v.lockVersion + 1 })
          .where(eq(offerVersions.id, v.id))
          .returning();
        await bumpDeal(tx, deal.id, actor.userId);
        await logActivity(tx, deal.id, actor, 'email', `Issued version ${v.versionNo} to ${req.body.recipients.join(', ')}`, { msg: 'issued', params: { n: v.versionNo, recipients: req.body.recipients.join(', ') } });
        await audit(tx, actor, { action: 'offer.issued', entityType: 'offer_version', entityId: v.id, dealId: deal.id, data: { recipients: req.body.recipients.length } });
        return { status: 200, body: updated };
      });
      reply.code(res.status);
      return res.body;
    },
  );

  async function buildPdf(tx: Tx, v: typeof offerVersions.$inferSelect, deal: typeof deals.$inferSelect, draft: boolean, today: string) {
    const full = await versionFull(tx, v, false);
    const [tpl] = v.templateId
      ? await tx.select().from(docTemplates).where(eq(docTemplates.id, v.templateId))
      : await tx.select().from(docTemplates).where(and(eq(docTemplates.kind, v.kind), eq(docTemplates.active, true)));
    const [seller] = await tx
      .select({ name: dealParties.name })
      .from(dealParties)
      .where(and(eq(dealParties.dealId, deal.id), eq(dealParties.role, 'selling_entity')))
      .orderBy(asc(dealParties.createdAt))
      .limit(1);
    return renderOfferPdf({
      draft,
      template: tpl ? { name: tpl.name, body: tpl.body, version: tpl.version } : { name: 'Default', body: 'Dear {{counterparty}},\n\nPlease find our terms below.', version: 1 },
      deal: { number: deal.number, name: deal.name, town: deal.town },
      counterparty: seller?.name ?? null,
      version: v,
      sites: full.sites,
      obligations: full.obligations,
      payments: full.payments,
      issuedOn: today,
      approverName: full.decidedByName,
    });
  }

  r.get('/api/offers/:id/pdf', { schema: { params: z.object({ id: uuid }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const { v, deal } = await loadVersion(db, actor, req.params.id);
    let pdf: Buffer;
    if (v.pdfDocumentId) {
      const [blob] = await db.select().from(documentBlobs).where(eq(documentBlobs.documentId, v.pdfDocumentId));
      pdf = blob!.content;
    } else {
      pdf = await buildPdf(db, v, deal, true, todayIn(config.TIME_ZONE));
    }
    await db.transaction((tx) => audit(tx, actor, { action: 'offer.pdf_viewed', entityType: 'offer_version', entityId: v.id, dealId: deal.id }));
    reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', `inline; filename="${deal.number}-v${v.versionNo}${v.pdfDocumentId ? '' : '-draft'}.pdf"`)
      .header('cache-control', 'private, no-store');
    return reply.send(pdf);
  });

  // --- Compare any two versions of the same deal -------------------------------------------

  r.get('/api/offers/compare', { schema: { querystring: z.object({ from: uuid, to: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const a = await loadVersion(db, actor, req.query.from);
    const b = await loadVersion(db, actor, req.query.to);
    if (a.v.dealId !== b.v.dealId) throw badRequest('Versions belong to different deals');
    const payroll = a.vis.docClasses.has('payroll');
    return {
      from: { id: a.v.id, versionNo: a.v.versionNo, status: a.v.status },
      to: { id: b.v.id, versionNo: b.v.versionNo, status: b.v.status },
      diff: diffVersions(comparable(await versionFull(db, a.v, payroll)), comparable(await versionFull(db, b.v, payroll))),
    };
  });

  // --- Approval inbox -------------------------------------------------------------------------

  r.get('/api/approvals', { schema: { querystring: z.object({ status: z.enum(['pending', 'decided', 'submitted']).default('pending') }) } }, async (req) => {
    const actor = actorOf(req);
    const requester = aliasedTable(users, 'requester');
    const where =
      req.query.status === 'pending'
        ? and(eq(approvals.approverId, actor.userId), eq(approvals.status, 'pending'))
        : req.query.status === 'submitted'
          ? eq(approvals.requestedBy, actor.userId)
          : and(eq(approvals.approverId, actor.userId), sql`${approvals.status} in ('approved','rejected')`);
    const rows = await db
      .select({
        approval: approvals,
        requesterName: requester.name,
        dealName: deals.name,
        dealNumber: deals.number,
        dealStage: deals.stage,
        versionNo: offerVersions.versionNo,
        kind: offerVersions.kind,
        title: offerVersions.title,
        agreedPriceCents: offerVersions.agreedPriceCents,
        validUntil: offerVersions.validUntil,
        changeSummary: offerVersions.changeSummary,
        mandate: offerVersions.mandate,
        lockVersion: offerVersions.lockVersion,
        versionStatus: offerVersions.status,
      })
      .from(approvals)
      .innerJoin(offerVersions, eq(offerVersions.id, approvals.subjectId))
      .innerJoin(deals, eq(deals.id, approvals.dealId))
      .leftJoin(requester, eq(requester.id, approvals.requestedBy))
      .where(and(where, dealScopeCondition(actor, 'deal.view')))
      .orderBy(desc(approvals.createdAt))
      .limit(200);
    return rows.map((r0) => ({ ...r0.approval, ...r0, approval: undefined }));
  });
}
