import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import {
  DELIVERY_DOC,
  DELIVERY_RECEIPT_MAX_PAGES,
  FINANCING_STATUSES,
  MULTI_PAGE_DOCS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  RESERVATION_DOCS,
  docsRequiredFor,
  RESERVATION_NEXT,
  RESERVATION_SIDES,
  RESERVATION_STATUSES,
  SERIAL_PATTERN,
  CONTRACT_SIGNATURES,
  PRESCRIPTION_SOURCES,
  requiredContractSignatures,
  type ReservationStatus,
} from '@oto/shared';
import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import { locations, patients, reservationDocumentBlobs, reservationDocuments, reservationLines, reservationSignatures, reservations, screenings, users } from '../../db/schema.js';
import { canOnLocation, hasPermission, locationScopeCondition, requireGlobalPermission, requirePermission, type Actor } from '../../lib/access.js';

/** Finance (commissions) may open the contract behind a commission, read-only and without the identity documents. */
const canReadAsFinance = (actor: Actor, loc: { id: string; regionId: string | null }) => canOnLocation(actor, loc, 'commission.manage');
import { AppError, badRequest, blocked, forbidden, notFound } from '../../lib/errors.js';
import { assertLockVersion, audit, sha256, todayIn } from '../../lib/platform.js';
import { patientBrief, requireCentre, requireReadyPatient, uuid } from '../care/common.js';
import { scanBuffer } from '../deals/subroutes.js';
import { notifyMany, usersWithPermissionFor } from '../supplies/service.js';
import { activeLocation } from '../supplies/centre.js';
import { renderDeliveryReceipt } from '../sales/pdf.js';
import { syncContract } from '../commissions/hooks.js';
import {
  addEvent,
  canReview,
  contractNumber,
  DELIVERY_DETAIL_STATUSES,
  deliveryReceiptRequired,
  loadReservation,
  RECEIPT_STATUSES,
  patientSnapshot,
  priceLines,
  requiredDocs,
  reservationChecks,
  reservationView,
  setDeliveryReceiptRequired,
  setRequiredDocs,
  subtotalOf,
  contractHash,
  refreshContractSignature,
  type Reservation,
} from './service.js';
import { renderOdiensContract } from './contractPdf.js';
import { contractPdfInput } from './contractData.js';
import { SignatureInput } from '../care/signature.js';

const MAGIC: Record<string, (b: Buffer) => boolean> = {
  'application/pdf': (b) => b.subarray(0, 4).toString() === '%PDF',
  'image/png': (b) => b[0] === 0x89 && b.subarray(1, 4).toString() === 'PNG',
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
};
const MAX_PAGES = 12;

/** Reads one uploaded photo or PDF: the form fields come before the file, the type is checked from its first bytes. */
export async function readUpload(req: FastifyRequest) {
  const part = await req.file();
  if (!part) throw badRequest('Choose a file to upload');
  const buffer = await part.toBuffer();
  const field = (n: string) => {
    const f = part.fields[n] as { value?: unknown } | undefined;
    return typeof f?.value === 'string' && f.value.length ? f.value : undefined;
  };
  const mime = Object.keys(MAGIC).find((m) => MAGIC[m]!(buffer));
  if (!mime || buffer.length === 0) throw badRequest('Upload a photo (JPG or PNG) or a PDF', { file: 'type' });
  if (scanBuffer(buffer) === 'infected') throw new AppError(422, 'infected', 'This file failed the malware scan and was not stored');
  const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg';
  return { buffer, mime, ext, field };
}

const qualityFlags = (q: string | undefined) => (q ?? '').split(',').map((x) => x.trim()).filter((x) => ['blurry', 'dark', 'small', 'bright'].includes(x));
const money = z.number().int().min(0).max(100_000_000);

const VIEWS: Record<string, readonly ReservationStatus[] | null> = {
  action: ['draft', 'docs_required'],
  review: ['submitted', 'under_review'],
  progress: ['approved', 'payment_pending', 'in_production', 'ready_to_ship', 'shipped', 'ready_for_delivery'],
  done: ['delivered', 'cancelled'],
  all: null,
};

async function facilityAudience(tx: Tx, r: Reservation): Promise<string[]> {
  const [loc] = await tx.select({ id: locations.id, regionId: locations.regionId }).from(locations).where(eq(locations.id, r.locationId));
  const managers = loc ? await usersWithPermissionFor(tx, 'centre.team', loc) : [];
  return [...managers, ...(r.createdBy ? [r.createdBy] : []), ...(r.submittedBy ? [r.submittedBy] : [])];
}

async function listRows(tx: Tx, where: SQL | undefined) {
  const rows = await tx
    .select({ r: reservations, p: patients, l: { id: locations.id, name: locations.name, code: locations.code, town: locations.town } })
    .from(reservations)
    .innerJoin(patients, eq(patients.id, reservations.patientId))
    .innerJoin(locations, eq(locations.id, reservations.locationId))
    .where(where)
    .orderBy(desc(reservations.statusChangedAt))
    .limit(300);
  const ids = rows.map((x) => x.r.id);
  const lines = ids.length ? await tx.select({ reservationId: reservationLines.reservationId, kind: reservationLines.kind, side: reservationLines.side, name: reservationLines.name }).from(reservationLines).where(inArray(reservationLines.reservationId, ids)).orderBy(asc(reservationLines.sort)) : [];
  return rows.map(({ r, p, l }) => {
    const aids = lines.filter((x) => x.reservationId === r.id && x.kind === 'hearing_aid');
    return {
      id: r.id,
      number: r.number,
      status: r.status,
      totalCents: r.totalCents,
      paymentStatus: r.paymentStatus,
      sides: aids.map((a) => a.side),
      products: [...new Set(aids.map((a) => a.name))],
      statusChangedAt: r.statusChangedAt,
      submittedAt: r.submittedAt,
      createdAt: r.createdAt,
      patient: patientBrief(p),
      location: l,
    };
  });
}

async function countsBy(tx: Tx, where: SQL | undefined) {
  const rows = await tx.select({ status: reservations.status, n: sql<number>`count(*)::int` }).from(reservations).innerJoin(locations, eq(locations.id, reservations.locationId)).where(where).groupBy(reservations.status);
  const out = Object.fromEntries(RESERVATION_STATUSES.map((s) => [s, 0])) as Record<ReservationStatus, number>;
  for (const r of rows) out[r.status as ReservationStatus] = r.n;
  return out;
}

export function registerReservationRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  const view = (res: Reservation, actor: Actor, hq: boolean) => reservationView(db, res, actor, { hq, timeZone: config.TIME_ZONE });
  const facility = async (actor: Actor) => {
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'reservation.manage');
    return active;
  };
  const own = async (actor: Actor, id: string) => {
    const active = await facility(actor);
    const res = await loadReservation(db, id, active.id);
    if (!res) throw notFound();
    return { active, res };
  };
  const editable = (res: Reservation) => {
    if (res.status !== 'draft' && res.status !== 'docs_required') throw blocked('This reservation can no longer be changed', [{ code: 'reservation_locked' }]);
  };

  // -------------------------------------------------------------------------
  // Facility

  r.get('/api/centre/reservations', { schema: { querystring: z.object({ view: z.enum(['action', 'review', 'progress', 'done', 'all']).default('all') }) } }, async (req) => {
    const actor = actorOf(req);
    const active = await facility(actor);
    const statuses = VIEWS[req.query.view];
    const base = eq(reservations.locationId, active.id);
    const [items, counts] = await Promise.all([listRows(db, statuses ? and(base, inArray(reservations.status, [...statuses])) : base), countsBy(db, base)]);
    const sum = (k: string) => (VIEWS[k] ?? []).reduce((s, x) => s + counts[x as ReservationStatus], 0);
    return { items, counts: { action: sum('action'), review: sum('review'), progress: sum('progress'), done: sum('done'), all: Object.values(counts).reduce((a, b) => a + b, 0) } };
  });

  r.post('/api/centre/reservations', { schema: { body: z.object({ patientId: uuid, screeningId: uuid.nullish() }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const active = await facility(actor);
    if (active.status === 'suspended' || active.status === 'closed') throw blocked('This facility is not active', [{ code: 'location_inactive' }]);
    const [p] = await db.select().from(patients).where(and(eq(patients.id, req.body.patientId), eq(patients.locationId, active.id)));
    if (!p) throw notFound();
    requireReadyPatient(p);
    let screeningId = req.body.screeningId ?? null;
    if (screeningId) {
      const [s] = await db.select({ id: screenings.id }).from(screenings).where(and(eq(screenings.id, screeningId), eq(screenings.patientId, p.id)));
      if (!s) screeningId = null;
    } else {
      const [s] = await db.select({ id: screenings.id }).from(screenings).where(and(eq(screenings.patientId, p.id), eq(screenings.status, 'completed'))).orderBy(desc(screenings.completedAt)).limit(1);
      screeningId = s?.id ?? null;
    }
    const created = await db.transaction(async (tx) => {
      const [res] = await tx.insert(reservations).values({ locationId: active.id, patientId: p.id, screeningId, createdBy: actor.userId }).returning();
      await addEvent(tx, res!.id, actor.userId, 'created', { to: 'draft' });
      await audit(tx, actor, { action: 'reservation.created', entityType: 'reservation', entityId: res!.id, summary: `Hearing aid reservation started for ${p.code} at ${active.name}` });
      return res!;
    });
    reply.code(201);
    return { reservation: await view(created, actor, false) };
  });

  r.get('/api/centre/reservations/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { res } = await own(actor, req.params.id);
    // The patient's details may have been edited since the contract was signed.
    if (res.contractSignMethod === 'screen' && (await db.transaction((tx) => refreshContractSignature(tx, res.id)))) {
      const [fresh] = await db.select().from(reservations).where(eq(reservations.id, res.id));
      return { reservation: await view(fresh!, actor, false) };
    }
    return { reservation: await view(res, actor, false) };
  });

  const Update = z.object({
    lockVersion: z.number().int(),
    lines: z
      .array(z.object({ itemId: uuid, kind: z.enum(['hearing_aid', 'accessory']), side: z.enum(RESERVATION_SIDES).nullish(), quantity: z.number().int().min(1).max(20) }))
      .max(20)
      .optional(),
    discount: z.object({ cents: money, reason: z.string().trim().max(300).nullish() }).optional(),
    payment: z
      .object({
        method: z.enum(PAYMENT_METHODS).nullable(),
        other: z.string().trim().max(200).nullish(),
        financingProvider: z.string().trim().max(120).nullish(),
        installmentsCount: z.number().int().min(1).max(120).nullish(),
        installmentCents: money.nullish(),
        initialDepositCents: money.nullish(),
        financingStatus: z.enum(FINANCING_STATUSES).nullish(),
        depositReceivedCents: money.optional(),
        status: z.enum(PAYMENT_STATUSES).optional(),
        notes: z.string().trim().max(1000).nullish(),
      })
      .optional(),
    requirements: z.string().trim().max(2000).nullish(),
    notes: z.string().trim().max(2000).nullish(),
    // The ODIENS form's own boxes.
    contract: z
      .object({
        prescriptionSource: z.enum(PRESCRIPTION_SOURCES).nullish(),
        insurance: z.boolean().nullish(),
        aslPractice: z.boolean().optional(),
        asl: z.string().trim().max(80).nullish(),
        audioprosthetist: z.string().trim().max(120).nullish(),
      })
      .optional(),
  });

  r.patch('/api/centre/reservations/:id', { schema: { params: z.object({ id: uuid }), body: Update } }, async (req) => {
    const actor = actorOf(req);
    const { active, res } = await own(actor, req.params.id);
    editable(res);
    assertLockVersion(res.lockVersion, req.body.lockVersion);
    const b = req.body;
    const updated = await db.transaction(async (tx) => {
      const set: Partial<typeof reservations.$inferInsert> = {};
      const existing = await tx.select().from(reservationLines).where(eq(reservationLines.reservationId, res.id));
      let subtotal = res.subtotalCents;
      if (b.lines) {
        const priced = await priceLines(tx, b.lines, existing);
        await tx.delete(reservationLines).where(eq(reservationLines.reservationId, res.id));
        if (priced.length) await tx.insert(reservationLines).values(priced.map((l) => ({ ...l, reservationId: res.id })));
        subtotal = subtotalOf(priced);
        set.subtotalCents = subtotal;
      }
      let discount = res.discountCents;
      if (b.discount) {
        if (b.discount.cents !== res.discountCents || (b.discount.reason ?? null) !== res.discountReason) {
          if (!canOnLocation(actor, active, 'reservation.discount')) throw forbidden('Only the facility manager or head office can apply a discount');
          if (b.discount.cents > 0 && (!b.discount.reason || b.discount.reason.length < 3)) throw badRequest('Say why the discount is given', { discountReason: 'required' });
          discount = b.discount.cents;
          set.discountCents = discount;
          set.discountReason = discount > 0 ? b.discount.reason! : null;
          set.discountBy = discount > 0 ? actor.userId : null;
          await addEvent(tx, res.id, actor.userId, 'discount', { body: discount > 0 ? b.discount.reason : null, data: { cents: discount } });
          await audit(tx, actor, { action: 'reservation.discount', entityType: 'reservation', entityId: res.id, summary: `Discount ${(discount / 100).toFixed(2)} € on reservation`, data: { cents: discount, reason: b.discount.reason ?? null } });
        }
      }
      if (discount > subtotal) {
        if (b.discount) throw badRequest('The discount is larger than the total', { discount: 'too_large' });
        discount = subtotal;
        set.discountCents = discount;
      }
      set.totalCents = subtotal - discount;
      if (b.payment) {
        const pm = b.payment;
        set.paymentMethod = pm.method;
        set.paymentOther = pm.method === 'other' ? (pm.other || null) : null;
        const inst = pm.method === 'installments';
        set.financingProvider = inst ? (pm.financingProvider || null) : null;
        set.installmentsCount = inst ? (pm.installmentsCount ?? null) : null;
        set.installmentCents = inst ? (pm.installmentCents ?? null) : null;
        set.initialDepositCents = inst ? (pm.initialDepositCents ?? null) : null;
        set.financingStatus = inst ? (pm.financingStatus ?? 'not_requested') : null;
        if (pm.depositReceivedCents !== undefined) set.depositReceivedCents = pm.depositReceivedCents;
        if (pm.status !== undefined) set.paymentStatus = pm.status;
        if (pm.notes !== undefined) set.paymentNotes = pm.notes || null;
      }
      if (b.requirements !== undefined) set.requirements = b.requirements || null;
      if (b.notes !== undefined) set.notes = b.notes || null;
      if (b.contract) {
        const c = b.contract;
        if (c.prescriptionSource !== undefined) set.prescriptionSource = c.prescriptionSource ?? null;
        if (c.insurance !== undefined) set.insurance = c.insurance ?? null;
        if (c.aslPractice !== undefined) set.aslPractice = c.aslPractice;
        if (c.asl !== undefined) set.asl = c.asl || null;
        if (c.audioprosthetist !== undefined) set.audioprosthetist = c.audioprosthetist || null;
      }
      const [u] = await tx
        .update(reservations)
        .set({ ...set, updatedAt: new Date(), lockVersion: res.lockVersion + 1 })
        .where(and(eq(reservations.id, res.id), eq(reservations.lockVersion, res.lockVersion)))
        .returning();
      if (!u) assertLockVersion(res.lockVersion + 1, res.lockVersion);
      // A contract sent back for changes keeps its estimated commissions in step with the new lines and discount.
      if (u!.status !== 'draft') await syncContract(tx, res.id, { tz: config.TIME_ZONE, actorId: actor.userId });
      // Changed after the patient signed: the signatures no longer cover it, so the patient signs again.
      if (await refreshContractSignature(tx, res.id)) {
        await audit(tx, actor, { action: 'reservation.contract_unsigned', entityType: 'reservation', entityId: res.id, summary: 'Contract changed after signing: to be signed again' });
        return (await tx.select().from(reservations).where(eq(reservations.id, res.id)))[0]!;
      }
      return u!;
    });
    return { reservation: await view(updated, actor, false) };
  });

  r.post('/api/centre/reservations/:id/documents', { schema: { params: z.object({ id: uuid }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const { active, res } = await own(actor, req.params.id);
    editable(res);
    const { buffer, mime, ext, field } = await readUpload(req);
    const meta = z
      .object({
        kind: z.enum(RESERVATION_DOCS),
        width: z.coerce.number().int().min(1).max(20000).optional(),
        height: z.coerce.number().int().min(1).max(20000).optional(),
        quality: z.string().max(100).optional(),
        replace: z.string().uuid().optional(),
      })
      .parse({ kind: field('kind'), width: field('width'), height: field('height'), quality: field('quality'), replace: field('replace') });
    const flags = qualityFlags(meta.quality);
    const multi = MULTI_PAGE_DOCS.includes(meta.kind);
    const doc = await db.transaction(async (tx) => {
      const same = await tx.select().from(reservationDocuments).where(and(eq(reservationDocuments.reservationId, res.id), eq(reservationDocuments.kind, meta.kind)));
      let page = 1;
      if (meta.replace) {
        const old = same.find((d) => d.id === meta.replace);
        if (!old) throw notFound();
        page = old.page;
        await tx.delete(reservationDocuments).where(eq(reservationDocuments.id, old.id));
      } else if (multi) {
        if (same.length >= MAX_PAGES) throw badRequest(`Up to ${MAX_PAGES} pages`, { file: 'too_many' });
        page = (same.reduce((m, d) => Math.max(m, d.page), 0) || 0) + 1;
      } else if (same.length) {
        await tx.delete(reservationDocuments).where(and(eq(reservationDocuments.reservationId, res.id), eq(reservationDocuments.kind, meta.kind)));
      }
      const [d] = await tx
        .insert(reservationDocuments)
        .values({
          reservationId: res.id,
          kind: meta.kind,
          page,
          filename: `${meta.kind}${multi ? `-${page}` : ''}.${ext}`,
          mime,
          sizeBytes: buffer.length,
          sha256: sha256(buffer),
          width: meta.width ?? null,
          height: meta.height ?? null,
          qualityFlags: flags.length ? flags : null,
          uploadedBy: actor.userId,
        })
        .returning();
      await tx.insert(reservationDocumentBlobs).values({ documentId: d!.id, content: buffer });
      await tx.update(reservations).set({ updatedAt: new Date(), lockVersion: sql`${reservations.lockVersion} + 1` }).where(eq(reservations.id, res.id));
      await audit(tx, actor, { action: 'reservation.document_uploaded', entityType: 'reservation', entityId: res.id, summary: `${meta.kind} uploaded at ${active.name}`, data: { kind: meta.kind, page, bytes: buffer.length } });
      return d!;
    });
    reply.code(201);
    return { id: doc.id };
  });

  r.delete('/api/centre/reservations/:id/documents/:docId', { schema: { params: z.object({ id: uuid, docId: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { res } = await own(actor, req.params.id);
    editable(res);
    await db.transaction(async (tx) => {
      const [d] = await tx.select().from(reservationDocuments).where(and(eq(reservationDocuments.id, req.params.docId), eq(reservationDocuments.reservationId, res.id)));
      if (!d) throw notFound();
      await tx.delete(reservationDocuments).where(eq(reservationDocuments.id, d.id));
      await tx.update(reservations).set({ updatedAt: new Date(), lockVersion: sql`${reservations.lockVersion} + 1` }).where(eq(reservations.id, res.id));
      await audit(tx, actor, { action: 'reservation.document_deleted', entityType: 'reservation', entityId: res.id, data: { kind: d.kind, page: d.page } });
    });
    return { ok: true };
  });

  /** Documents are only served to the facility that uploaded them and to head office's contracts office. */
  r.get('/api/reservation-documents/:id', { schema: { params: z.object({ id: uuid }), querystring: z.object({ download: z.enum(['1']).optional() }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const [d] = await db.select().from(reservationDocuments).where(eq(reservationDocuments.id, req.params.id));
    if (!d) throw notFound();
    const [res] = await db.select().from(reservations).where(eq(reservations.id, d.reservationId));
    const [loc] = res ? await db.select({ id: locations.id, regionId: locations.regionId }).from(locations).where(eq(locations.id, res.locationId)) : [];
    if (!res || !loc) throw notFound();
    const facilityUser = canOnLocation(actor, loc, 'reservation.manage');
    if (!facilityUser && !canReview(actor, loc)) throw notFound();
    const [blob] = await db.select().from(reservationDocumentBlobs).where(eq(reservationDocumentBlobs.documentId, d.id));
    if (!blob) throw notFound();
    // Opening the reservation is audited for head office; saving a copy is audited for everyone.
    if (req.query.download) await audit(db, actor, { action: 'reservation.document_downloaded', entityType: 'reservation', entityId: res.id, data: { kind: d.kind, page: d.page } });
    reply
      .header('content-type', d.mime)
      .header('content-disposition', `${req.query.download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(`${res.number ?? 'bozza'}-${d.filename}`)}`)
      .header('cache-control', 'private, no-store')
      .header('x-content-type-options', 'nosniff');
    return reply.send(blob.content);
  });

  r.post('/api/centre/reservations/:id/submit', { schema: { params: z.object({ id: uuid }), body: z.object({ lockVersion: z.number().int() }) } }, async (req) => {
    const actor = actorOf(req);
    const { active, res } = await own(actor, req.params.id);
    editable(res);
    assertLockVersion(res.lockVersion, req.body.lockVersion);
    if (active.status === 'suspended' || active.status === 'closed') throw blocked('This facility is not active', [{ code: 'location_inactive' }]);
    const updated = await db.transaction(async (tx) => {
      // Patient details edited since the signature count as a change to the contract.
      if (await refreshContractSignature(tx, res.id)) Object.assign(res, (await tx.select().from(reservations).where(eq(reservations.id, res.id)))[0]);
      const [p] = await tx.select().from(patients).where(eq(patients.id, res.patientId));
      const lines = await tx.select().from(reservationLines).where(eq(reservationLines.reservationId, res.id));
      const docs = await tx.select().from(reservationDocuments).where(eq(reservationDocuments.reservationId, res.id));
      const checks = reservationChecks(res, p!, lines, docs, docsRequiredFor(await requiredDocs(tx), res.prescriptionSource));
      if (checks.length) throw blocked('Some details are still missing', checks);
      const number = res.number ?? contractNumber(Number(((await tx.execute(sql`select nextval('contract_number_seq') as n`)).rows[0] as { n: string }).n), todayIn(config.TIME_ZONE).slice(0, 4));
      const now = new Date();
      // Documents fixed after a request go back to "to check".
      await tx.update(reservationDocuments).set({ reviewStatus: 'pending', reviewNote: null }).where(and(eq(reservationDocuments.reservationId, res.id), eq(reservationDocuments.reviewStatus, 'rejected')));
      const [u] = await tx
        .update(reservations)
        .set({ number, status: 'submitted', patientSnapshot: patientSnapshot(p!), submittedAt: now, submittedBy: actor.userId, firstSubmittedAt: res.firstSubmittedAt ?? now, requestMessage: null, statusChangedAt: now, updatedAt: now, lockVersion: res.lockVersion + 1 })
        .where(and(eq(reservations.id, res.id), eq(reservations.lockVersion, res.lockVersion)))
        .returning();
      if (!u) assertLockVersion(res.lockVersion + 1, res.lockVersion);
      const again = res.status === 'docs_required';
      await addEvent(tx, res.id, actor.userId, again ? 'resubmitted' : 'submitted', { from: res.status, to: 'submitted' });
      await audit(tx, actor, { action: 'reservation.submitted', entityType: 'reservation', entityId: res.id, summary: `Reservation ${number} sent by ${active.name}`, data: { totalCents: u!.totalCents, again } });
      const office = await usersWithPermissionFor(tx, 'reservation.review', active);
      await notifyMany(tx, office, actor.userId, {
        kind: again ? 'reservation_resubmitted' : 'reservation_submitted',
        title: `${active.name} sent reservation ${number}`,
        link: `/hq/reservations/${res.id}`,
        eventKey: `reservation:${res.id}:submitted:${u!.lockVersion}`,
        params: { number, shop: active.name },
      });
      await syncContract(tx, res.id, { tz: config.TIME_ZONE, actorId: actor.userId });
      return u!;
    });
    return { reservation: await view(updated, actor, false) };
  });

  /**
   * The patient signs the ODIENS contract on the screen: one signature for each line of the paper (clause 7, all the
   * conditions, clauses 7 and 10, privacy, and the finance clause when a finance company is used). The contract must be
   * complete first, so the patient signs what will be sent. It gets its number now, so the signed PDF carries it.
   */
  r.post(
    '/api/centre/reservations/:id/contract-signatures',
    { schema: { params: z.object({ id: uuid }), body: z.object({ lockVersion: z.number().int(), signatures: z.partialRecord(z.enum(CONTRACT_SIGNATURES), SignatureInput) }) } },
    async (req) => {
      const actor = actorOf(req);
      const { res } = await own(actor, req.params.id);
      editable(res);
      assertLockVersion(res.lockVersion, req.body.lockVersion);
      const updated = await db.transaction(async (tx) => {
        const [p] = await tx.select().from(patients).where(eq(patients.id, res.patientId));
        requireReadyPatient(p!);
        const lines = await tx.select().from(reservationLines).where(eq(reservationLines.reservationId, res.id));
        // Everything but the documents and the signature itself must be in place.
        const open = reservationChecks(res, p!, lines, [], []).filter((c) => !(c.code === 'contract' && c.field === 'signature'));
        if (open.length) throw blocked('Complete the contract before the patient signs', open);
        const needed = requiredContractSignatures(res.paymentMethod);
        const missing = needed.filter((k) => !req.body.signatures[k]);
        if (missing.length) throw badRequest('Every signature line must be signed', { signatures: missing.join(',') });
        const hash = contractHash(res, lines, p);
        for (const kind of needed) {
          const st = req.body.signatures[kind]!;
          await tx.insert(reservationSignatures).values({ reservationId: res.id, kind, strokes: { width: Math.round(st.width), height: Math.round(st.height), strokes: st.strokes }, contractHash: hash, signedBy: actor.userId });
        }
        const number = res.number ?? contractNumber(Number(((await tx.execute(sql`select nextval('contract_number_seq') as n`)).rows[0] as { n: string }).n), todayIn(config.TIME_ZONE).slice(0, 4));
        const [u] = await tx
          .update(reservations)
          .set({ number, contractSignedAt: new Date(), contractSignMethod: 'screen', contractHash: hash, updatedAt: new Date(), lockVersion: res.lockVersion + 1 })
          .where(and(eq(reservations.id, res.id), eq(reservations.lockVersion, res.lockVersion)))
          .returning();
        if (!u) assertLockVersion(res.lockVersion + 1, res.lockVersion);
        await addEvent(tx, res.id, actor.userId, 'contract_signed', { data: { signatures: needed } });
        await audit(tx, actor, { action: 'reservation.contract_signed', entityType: 'reservation', entityId: res.id, summary: `Contract ${number} signed on the screen`, data: { signatures: needed, hash: hash.slice(0, 12) } });
        return u!;
      });
      return { reservation: await view(updated, actor, false) };
    },
  );

  /** The ODIENS contract as a one-page PDF: signed when signed on the screen, blank lines to sign by hand otherwise. */
  r.get(
    '/api/:side/reservations/:id/contract.pdf',
    { schema: { params: z.object({ side: z.enum(['centre', 'hq']), id: uuid }), querystring: z.object({ copy: z.string().max(20).optional(), download: z.enum(['1']).optional() }) /* copy: old links, ignored */ } },
    async (req, reply) => {
      const actor = actorOf(req);
      const [res] = await db.select().from(reservations).where(eq(reservations.id, req.params.id));
      const [loc] = res ? await db.select().from(locations).where(eq(locations.id, res.locationId)) : [];
      const allowed = loc && (req.params.side === 'centre' ? canOnLocation(actor, loc, 'reservation.manage') : canReview(actor, loc) || canReadAsFinance(actor, loc));
      if (!res || !loc || !allowed) throw notFound();
      if (res.contractSignMethod === 'screen') await db.transaction((tx) => refreshContractSignature(tx, res.id));
      const [fresh] = await db.select().from(reservations).where(eq(reservations.id, res.id));
      const pdf = await renderOdiensContract(await contractPdfInput(db, fresh!, loc, config.TIME_ZONE));
      await audit(db, actor, { action: 'reservation.contract_printed', entityType: 'reservation', entityId: res.id, summary: `Contract ${res.number ?? '(draft)'} printed`, data: { signed: !!fresh!.contractSignedAt } });
      const name = `commissione-${(res.number ?? 'bozza').toLowerCase()}${fresh!.contractSignedAt ? '-firmata' : ''}.pdf`;
      reply
        .header('content-type', 'application/pdf')
        .header('content-disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${name}"`)
        .header('cache-control', 'private, no-store')
        .header('x-content-type-options', 'nosniff');
      return reply.send(pdf);
    },
  );

  r.post('/api/centre/reservations/:id/cancel', { schema: { params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(3).max(500) }) } }, async (req) => {
    const actor = actorOf(req);
    const { active, res } = await own(actor, req.params.id);
    if (!['draft', 'submitted', 'docs_required'].includes(res.status)) throw blocked('Head office is already working on it: ask them to cancel it', [{ code: 'reservation_locked' }]);
    const updated = await db.transaction(async (tx) => {
      const [u] = await tx.update(reservations).set({ status: 'cancelled', cancelReason: req.body.reason, statusChangedAt: new Date(), updatedAt: new Date(), lockVersion: res.lockVersion + 1 }).where(eq(reservations.id, res.id)).returning();
      await addEvent(tx, res.id, actor.userId, 'cancelled', { from: res.status, to: 'cancelled', body: req.body.reason });
      await audit(tx, actor, { action: 'reservation.cancelled', entityType: 'reservation', entityId: res.id, data: { reason: req.body.reason, by: 'facility' } });
      if (res.number) {
        const office = await usersWithPermissionFor(tx, 'reservation.review', active);
        await notifyMany(tx, office, actor.userId, { kind: 'reservation_cancelled_by_shop', title: `${active.name} cancelled ${res.number}`, link: `/hq/reservations/${res.id}`, eventKey: `reservation:${res.id}:cancelled`, params: { number: res.number, shop: active.name } });
      }
      await syncContract(tx, res.id, { tz: config.TIME_ZONE, actorId: actor.userId });
      return u!;
    });
    return { reservation: await view(updated, actor, false) };
  });

  r.delete('/api/centre/reservations/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { res } = await own(actor, req.params.id);
    if (res.status !== 'draft' || res.number) throw blocked('Only a draft never sent can be deleted', [{ code: 'reservation_locked' }]);
    await db.transaction(async (tx) => {
      await tx.delete(reservations).where(eq(reservations.id, res.id));
      await audit(tx, actor, { action: 'reservation.draft_deleted', entityType: 'reservation', entityId: res.id });
    });
    return { ok: true };
  });

  // -------------------------------------------------------------------------
  // Facility: the signed delivery receipt and the delivery itself (module 05)

  r.post('/api/centre/reservations/:id/delivery-documents', { schema: { params: z.object({ id: uuid }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const { active, res } = await own(actor, req.params.id);
    if (res.status !== 'ready_for_delivery' && res.status !== 'delivered') throw blocked('The receipt is uploaded when the hearing aids are at the facility', [{ code: 'reservation_status' }]);
    const { buffer, mime, ext, field } = await readUpload(req);
    const meta = z
      .object({ width: z.coerce.number().int().min(1).max(20000).optional(), height: z.coerce.number().int().min(1).max(20000).optional(), quality: z.string().max(100).optional(), replace: z.string().uuid().optional() })
      .parse({ width: field('width'), height: field('height'), quality: field('quality'), replace: field('replace') });
    const flags = qualityFlags(meta.quality);
    const doc = await db.transaction(async (tx) => {
      const same = await tx.select().from(reservationDocuments).where(and(eq(reservationDocuments.reservationId, res.id), eq(reservationDocuments.kind, DELIVERY_DOC)));
      let page: number;
      if (meta.replace) {
        const old = same.find((d) => d.id === meta.replace);
        if (!old) throw notFound();
        if (res.status === 'delivered') throw blocked('After the delivery, pages can be added but not replaced', [{ code: 'reservation_status' }]);
        page = old.page;
        await tx.delete(reservationDocuments).where(eq(reservationDocuments.id, old.id));
      } else {
        if (same.length >= DELIVERY_RECEIPT_MAX_PAGES) throw badRequest(`Up to ${DELIVERY_RECEIPT_MAX_PAGES} pages`, { file: 'too_many' });
        page = same.reduce((m, d) => Math.max(m, d.page), 0) + 1;
      }
      const [d] = await tx
        .insert(reservationDocuments)
        .values({ reservationId: res.id, kind: DELIVERY_DOC, page, filename: `ricevuta-consegna-${page}.${ext}`, mime, sizeBytes: buffer.length, sha256: sha256(buffer), width: meta.width ?? null, height: meta.height ?? null, qualityFlags: flags.length ? flags : null, uploadedBy: actor.userId })
        .returning();
      await tx.insert(reservationDocumentBlobs).values({ documentId: d!.id, content: buffer });
      await tx.update(reservations).set({ updatedAt: new Date(), lockVersion: sql`${reservations.lockVersion} + 1` }).where(eq(reservations.id, res.id));
      await audit(tx, actor, { action: 'reservation.receipt_uploaded', entityType: 'reservation', entityId: res.id, summary: `Delivery receipt page ${page} uploaded at ${active.name}`, data: { page, bytes: buffer.length } });
      return d!;
    });
    reply.code(201);
    return { id: doc.id };
  });

  r.delete('/api/centre/reservations/:id/delivery-documents/:docId', { schema: { params: z.object({ id: uuid, docId: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { res } = await own(actor, req.params.id);
    if (res.status !== 'ready_for_delivery') throw blocked('The receipt of a completed delivery is kept', [{ code: 'reservation_status' }]);
    await db.transaction(async (tx) => {
      const [d] = await tx.select().from(reservationDocuments).where(and(eq(reservationDocuments.id, req.params.docId), eq(reservationDocuments.reservationId, res.id), eq(reservationDocuments.kind, DELIVERY_DOC)));
      if (!d) throw notFound();
      await tx.delete(reservationDocuments).where(eq(reservationDocuments.id, d.id));
      await tx.update(reservations).set({ updatedAt: new Date(), lockVersion: sql`${reservations.lockVersion} + 1` }).where(eq(reservations.id, res.id));
      await audit(tx, actor, { action: 'reservation.receipt_deleted', entityType: 'reservation', entityId: res.id, data: { page: d.page } });
    });
    return { ok: true };
  });

  const Delivered = z.object({
    lockVersion: z.number().int(),
    deliveredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
    note: z.string().trim().max(500).nullish(),
  });

  r.post('/api/centre/reservations/:id/delivered', { schema: { params: z.object({ id: uuid }), body: Delivered } }, async (req) => {
    const actor = actorOf(req);
    const { active, res } = await own(actor, req.params.id);
    if (res.status !== 'ready_for_delivery') throw blocked('The hearing aids are not ready for delivery yet', [{ code: 'reservation_status' }]);
    assertLockVersion(res.lockVersion, req.body.lockVersion);
    const today = todayIn(config.TIME_ZONE);
    const deliveredOn = req.body.deliveredOn ?? today;
    const approvedOn = res.approvedAt ? todayIn(config.TIME_ZONE, res.approvedAt) : null;
    if (deliveredOn > today) throw badRequest('The delivery date cannot be in the future', { deliveredOn: 'future' });
    if (approvedOn && deliveredOn < approvedOn) throw badRequest('The delivery date is before the contract was approved', { deliveredOn: 'too_early' });
    const updated = await db.transaction(async (tx) => {
      if (await deliveryReceiptRequired(tx)) {
        const [receipt] = await tx.select({ id: reservationDocuments.id }).from(reservationDocuments).where(and(eq(reservationDocuments.reservationId, res.id), eq(reservationDocuments.kind, DELIVERY_DOC))).limit(1);
        if (!receipt) throw blocked('Upload the delivery receipt signed by the patient first', [{ code: 'delivery_receipt' }]);
      }
      const now = new Date();
      const [u] = await tx
        .update(reservations)
        .set({ status: 'delivered', deliveredAt: now, deliveredOn, deliveryConfirmedBy: actor.userId, statusChangedAt: now, updatedAt: now, lockVersion: res.lockVersion + 1 })
        .where(and(eq(reservations.id, res.id), eq(reservations.lockVersion, res.lockVersion)))
        .returning();
      if (!u) assertLockVersion(res.lockVersion + 1, res.lockVersion);
      await addEvent(tx, res.id, actor.userId, 'status', { from: res.status, to: 'delivered', body: req.body.note ?? null, data: { deliveredOn } });
      await audit(tx, actor, { action: 'reservation.delivered', entityType: 'reservation', entityId: res.id, summary: `${res.number} delivered at ${active.name} on ${deliveredOn}`, data: { deliveredOn } });

      const office = await usersWithPermissionFor(tx, 'reservation.review', active);
      await notifyMany(tx, office, actor.userId, { kind: 'reservation_delivered', title: `${res.number} delivered to the patient`, link: `/hq/reservations/${res.id}`, eventKey: `reservation:${res.id}:delivered`, params: { number: res.number!, shop: active.name } });
      // Delivery is the usual eligibility condition: the facility's commissions accrue now (brief 9.1).
      await syncContract(tx, res.id, { tz: config.TIME_ZONE, actorId: actor.userId });
      return u!;
    });
    return { reservation: await view(updated, actor, false) };
  });

  // -------------------------------------------------------------------------
  // Head office: the contracts desk

  const scope = (actor: Actor) => locationScopeCondition(actor, 'reservation.review', { id: locations.id, regionId: locations.regionId });

  r.get(
    '/api/hq/reservations',
    { schema: { querystring: z.object({ status: z.enum([...RESERVATION_STATUSES, 'todo', 'progress', 'all']).default('todo'), locationId: uuid.optional(), q: z.string().trim().max(80).optional() }) } },
    async (req) => {
      const actor = actorOf(req);
      requirePermission(actor, 'reservation.review');
      const conds: SQL[] = [scope(actor), sql`${reservations.status} <> 'draft'`];
      if (req.query.locationId) conds.push(eq(reservations.locationId, req.query.locationId));
      const base = and(...conds);
      const q = req.query;
      const filter =
        q.status === 'todo' ? inArray(reservations.status, ['submitted', 'under_review']) : q.status === 'progress' ? inArray(reservations.status, [...VIEWS.progress!]) : q.status === 'all' ? undefined : eq(reservations.status, q.status);
      const search = q.q ? or(ilike(reservations.number, `%${q.q}%`), ilike(patients.nameKey, `%${q.q.toLowerCase()}%`), ilike(locations.name, `%${q.q}%`)) : undefined;
      const [items, counts] = await Promise.all([listRows(db, and(base, filter, search)), countsBy(db, base)]);
      return { items, counts };
    },
  );

  const hqLoad = async (actor: Actor, id: string, opts: { read?: boolean } = {}) => {
    if (!(opts.read && hasPermission(actor, 'commission.manage'))) requirePermission(actor, 'reservation.review');
    const [res] = await db.select().from(reservations).where(eq(reservations.id, id));
    if (!res || res.status === 'draft') throw notFound();
    const [loc] = await db.select({ id: locations.id, regionId: locations.regionId, name: locations.name }).from(locations).where(eq(locations.id, res.locationId));
    // Finance reads the contracts it pays commissions on; only the contracts office acts on them.
    if (!loc || !(canReview(actor, loc) || (opts.read && canReadAsFinance(actor, loc)))) throw notFound();
    return { res, loc };
  };

  r.get('/api/hq/reservations/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { res } = await hqLoad(actor, req.params.id, { read: true });
    await audit(db, actor, { action: 'patient.record_viewed', entityType: 'reservation', entityId: res.id, summary: `Reservation ${res.number} opened by head office` });
    return { reservation: await view(res, actor, true) };
  });

  r.post(
    '/api/hq/reservations/:id/documents/:docId/review',
    { schema: { params: z.object({ id: uuid, docId: uuid }), body: z.object({ status: z.enum(['accepted', 'rejected', 'pending']), note: z.string().trim().max(300).nullish() }) } },
    async (req) => {
      const actor = actorOf(req);
      const { res } = await hqLoad(actor, req.params.id);
      if (!['submitted', 'under_review'].includes(res.status)) throw blocked('Documents are checked while the reservation is being verified', [{ code: 'reservation_status' }]);
      if (req.body.status === 'rejected' && (!req.body.note || req.body.note.length < 3)) throw badRequest('Say what is wrong with the document', { note: 'required' });
      const updated = await db.transaction(async (tx) => {
        const [d] = await tx.select().from(reservationDocuments).where(and(eq(reservationDocuments.id, req.params.docId), eq(reservationDocuments.reservationId, res.id)));
        if (!d) throw notFound();
        await tx
          .update(reservationDocuments)
          .set({ reviewStatus: req.body.status, reviewNote: req.body.status === 'rejected' ? req.body.note! : null, reviewedBy: req.body.status === 'pending' ? null : actor.userId, reviewedAt: req.body.status === 'pending' ? null : new Date() })
          .where(eq(reservationDocuments.id, d.id));
        // Opening the documents starts the verification.
        const patch: Partial<typeof reservations.$inferInsert> = { updatedAt: new Date(), lockVersion: res.lockVersion + 1 };
        if (res.status === 'submitted') {
          patch.status = 'under_review';
          patch.statusChangedAt = new Date();
          await addEvent(tx, res.id, actor.userId, 'status', { from: 'submitted', to: 'under_review' });
        }
        const [u] = await tx.update(reservations).set(patch).where(eq(reservations.id, res.id)).returning();
        await audit(tx, actor, { action: 'reservation.document_reviewed', entityType: 'reservation', entityId: res.id, data: { kind: d.kind, page: d.page, status: req.body.status } });
        return u!;
      });
      return { reservation: await view(updated, actor, true) };
    },
  );

  const Action = z.object({
    lockVersion: z.number().int(),
    action: z.enum(['start_review', 'request_docs', 'approve', 'advance', 'cancel', 'payment', 'details']),
    to: z.enum(RESERVATION_STATUSES).optional(),
    message: z.string().trim().max(1000).nullish(),
    carrier: z.string().trim().max(80).nullish(),
    tracking: z.string().trim().max(120).nullish(),
    expectedDeliveryOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
    paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
    depositReceivedCents: money.optional(),
    financingStatus: z.enum(FINANCING_STATUSES).optional(),
    /** Serial numbers of the hearing aids, per line and ear (empty clears one). */
    serials: z.array(z.object({ lineId: uuid, right: z.string().trim().max(40).nullish(), left: z.string().trim().max(40).nullish() })).max(20).optional(),
  });

  r.post('/api/hq/reservations/:id/action', { schema: { params: z.object({ id: uuid }), body: Action } }, async (req) => {
    const actor = actorOf(req);
    const { res, loc } = await hqLoad(actor, req.params.id);
    assertLockVersion(res.lockVersion, req.body.lockVersion);
    const b = req.body;
    const from = res.status as ReservationStatus;
    const set: Partial<typeof reservations.$inferInsert> = {};
    let to: ReservationStatus = from;
    let notice: 'reservation_docs_required' | 'reservation_approved' | 'reservation_status' | 'reservation_cancelled' | null = null;
    switch (b.action) {
      case 'start_review':
        if (from !== 'submitted') throw blocked('Already being verified', [{ code: 'reservation_status' }]);
        to = 'under_review';
        break;
      case 'request_docs':
        if (from !== 'submitted' && from !== 'under_review') throw blocked('This reservation is not being verified', [{ code: 'reservation_status' }]);
        if (!b.message || b.message.length < 5) throw badRequest('Tell the facility what is missing', { message: 'required' });
        to = 'docs_required';
        set.requestMessage = b.message;
        notice = 'reservation_docs_required';
        break;
      case 'approve': {
        if (from !== 'submitted' && from !== 'under_review') throw blocked('This reservation is not being verified', [{ code: 'reservation_status' }]);
        const docs = await db.select().from(reservationDocuments).where(eq(reservationDocuments.reservationId, res.id));
        if (docs.some((d) => d.reviewStatus === 'rejected')) throw blocked('Some documents were rejected: ask the facility for new ones first', [{ code: 'docs_rejected' }]);
        to = 'approved';
        set.approvedAt = new Date();
        set.approvedBy = actor.userId;
        notice = 'reservation_approved';
        break;
      }
      case 'advance':
        if (!b.to || !(RESERVATION_NEXT[from] ?? []).includes(b.to)) throw blocked('This step is not possible now', [{ code: 'reservation_status' }]);
        to = b.to;
        if (to === 'in_production' && !res.productionStartedAt) set.productionStartedAt = new Date();
        if (to === 'shipped') {
          set.shippingCarrier = b.carrier || null;
          set.shippingTracking = b.tracking || null;
          set.shippedAt = new Date();
        }
        notice = 'reservation_status';
        break;
      case 'details':
        if (!DELIVERY_DETAIL_STATUSES.includes(from)) throw blocked('Delivery details are kept once the contract is approved', [{ code: 'reservation_status' }]);
        if (b.carrier !== undefined && (b.carrier || null) !== res.shippingCarrier) set.shippingCarrier = b.carrier || null;
        if (b.tracking !== undefined && (b.tracking || null) !== res.shippingTracking) set.shippingTracking = b.tracking || null;
        break;
      case 'cancel':
        if (!['submitted', 'under_review', 'docs_required', 'approved', 'payment_pending', 'in_production', 'ready_to_ship'].includes(from)) throw blocked('It can no longer be cancelled', [{ code: 'reservation_status' }]);
        if (!b.message || b.message.length < 3) throw badRequest('Say why', { message: 'required' });
        to = 'cancelled';
        set.cancelReason = b.message;
        notice = 'reservation_cancelled';
        break;
      case 'payment':
        if (from === 'draft' || from === 'cancelled') throw blocked('Not possible now', [{ code: 'reservation_status' }]);
        if (b.paymentStatus) set.paymentStatus = b.paymentStatus;
        if (b.depositReceivedCents !== undefined) {
          if (b.depositReceivedCents > res.totalCents) throw badRequest('More than the total', { depositReceivedCents: 'too_large' });
          set.depositReceivedCents = b.depositReceivedCents;
        }
        if (b.financingStatus && res.paymentMethod === 'installments') set.financingStatus = b.financingStatus;
        break;
    }
    if (b.expectedDeliveryOn !== undefined && (b.expectedDeliveryOn || null) !== res.expectedDeliveryOn) set.expectedDeliveryOn = b.expectedDeliveryOn || null;
    // Serial numbers can be given while moving the order on, or on their own with "details".
    const serialChanges: { id: string; serialRight: string | null; serialLeft: string | null }[] = [];
    if (b.serials?.length) {
      if (!DELIVERY_DETAIL_STATUSES.includes(from)) throw blocked('Serial numbers are added once the contract is approved', [{ code: 'reservation_status' }]);
      const lines = await db.select().from(reservationLines).where(eq(reservationLines.reservationId, res.id));
      for (const sv of b.serials) {
        const line = lines.find((l) => l.id === sv.lineId && l.kind === 'hearing_aid');
        if (!line) throw badRequest('Unknown hearing aid', { serials: 'line' });
        const right = sv.right === undefined ? line.serialRight : sv.right || null;
        const left = sv.left === undefined ? line.serialLeft : sv.left || null;
        if ((right && line.side === 'left') || (left && line.side === 'right')) throw badRequest('That hearing aid is for the other ear', { serials: 'side' });
        for (const v of [right, left]) if (v && !SERIAL_PATTERN.test(v)) throw badRequest(`"${v}" is not a valid serial number`, { serials: 'format' });
        if (right !== line.serialRight || left !== line.serialLeft) serialChanges.push({ id: line.id, serialRight: right, serialLeft: left });
      }
    }
    if (b.action === 'details' && !serialChanges.length && Object.keys(set).length === 0) throw blocked('Nothing to change', [{ code: 'nothing_changed' }]);
    const updated = await db.transaction(async (tx) => {
      const now = new Date();
      for (const c of serialChanges) await tx.update(reservationLines).set({ serialRight: c.serialRight, serialLeft: c.serialLeft }).where(eq(reservationLines.id, c.id));

      const [u] = await tx
        .update(reservations)
        .set({ ...set, status: to, ...(to !== from ? { statusChangedAt: now } : {}), updatedAt: now, lockVersion: res.lockVersion + 1 })
        .where(and(eq(reservations.id, res.id), eq(reservations.lockVersion, res.lockVersion)))
        .returning();
      if (!u) assertLockVersion(res.lockVersion + 1, res.lockVersion);
      if (b.action === 'approve') {
        await tx.update(reservationDocuments).set({ reviewStatus: 'accepted', reviewedBy: actor.userId, reviewedAt: now }).where(and(eq(reservationDocuments.reservationId, res.id), eq(reservationDocuments.reviewStatus, 'pending')));
      }
      const details = { expectedDeliveryOn: set.expectedDeliveryOn, carrier: set.shippingCarrier, tracking: set.shippingTracking, serials: serialChanges.length || undefined };
      await addEvent(tx, res.id, actor.userId, b.action === 'payment' ? 'payment' : b.action === 'request_docs' ? 'docs_required' : b.action === 'details' ? 'details' : 'status', {
        from: b.action === 'details' ? null : from,
        to: b.action === 'details' ? null : to,
        body: b.message ?? null,
        data:
          b.action === 'payment'
            ? { paymentStatus: b.paymentStatus, depositReceivedCents: b.depositReceivedCents, financingStatus: b.financingStatus }
            : b.action === 'details'
              ? details
              : to === 'shipped'
                ? { carrier: b.carrier, tracking: b.tracking }
                : undefined,
      });
      await audit(tx, actor, { action: `reservation.${b.action}`, entityType: 'reservation', entityId: res.id, summary: `Reservation ${res.number}: ${b.action}${to !== from ? ` → ${to}` : ''}`, data: { from, to } });
      if (b.action === 'details' && set.expectedDeliveryOn && set.expectedDeliveryOn !== res.expectedDeliveryOn) {
        await notifyMany(tx, await facilityAudience(tx, res), actor.userId, {
          kind: 'reservation_delivery_date',
          title: `${res.number}: delivery expected ${set.expectedDeliveryOn}`,
          link: `/centre/reservations/${res.id}`,
          eventKey: `reservation:${res.id}:eta:${set.expectedDeliveryOn}`,
          params: { number: res.number!, shop: loc.name, date: set.expectedDeliveryOn },
        });
      }
      if (notice) {
        await notifyMany(tx, await facilityAudience(tx, res), actor.userId, {
          kind: notice,
          title: `Reservation ${res.number}: ${to}`,
          link: `/centre/reservations/${res.id}`,
          eventKey: `reservation:${res.id}:${to}:${u!.lockVersion}`,
          params: { number: res.number!, shop: loc.name, reservationStatus: to },
        });
      }
      if (b.action !== 'details') await syncContract(tx, res.id, { tz: config.TIME_ZONE, actorId: actor.userId });
      return u!;
    });
    return { reservation: await view(updated, actor, true) };
  });

  // -------------------------------------------------------------------------
  // Settings: which documents are required

  r.get('/api/reservations/settings', async (req) => {
    actorOf(req);
    const [docs, receipt] = await Promise.all([requiredDocs(db), deliveryReceiptRequired(db)]);
    return { requiredDocs: docs, deliveryReceiptRequired: receipt };
  });

  r.put('/api/reservations/settings', { schema: { body: z.object({ requiredDocs: z.array(z.enum(RESERVATION_DOCS)).max(RESERVATION_DOCS.length), deliveryReceiptRequired: z.boolean().optional() }) } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'reservation.review');
    return db.transaction(async (tx) => {
      const docs = await setRequiredDocs(tx, req.body.requiredDocs, actor.userId);
      const receipt = req.body.deliveryReceiptRequired === undefined ? await deliveryReceiptRequired(tx) : await setDeliveryReceiptRequired(tx, req.body.deliveryReceiptRequired, actor.userId);
      await audit(tx, actor, { action: 'settings.reservation_docs', entityType: 'settings', summary: 'Required reservation documents changed', data: { requiredDocs: docs, deliveryReceiptRequired: receipt } });
      return { requiredDocs: docs, deliveryReceiptRequired: receipt };
    });
  });

  // -------------------------------------------------------------------------
  // The delivery receipt the patient signs (printed by the facility, also open to head office)

  r.get(
    '/api/reservations/:id/delivery-receipt',
    { schema: { params: z.object({ id: uuid }), querystring: z.object({ lang: z.enum(['it', 'en']).default('it'), download: z.enum(['1']).optional() }) } },
    async (req, reply) => {
      const actor = actorOf(req);
      const [res] = await db.select().from(reservations).where(eq(reservations.id, req.params.id));
      const [loc] = res ? await db.select().from(locations).where(eq(locations.id, res.locationId)) : [];
      if (!res || !loc || (!canOnLocation(actor, loc, 'reservation.manage') && !canReview(actor, loc) && !canReadAsFinance(actor, loc))) throw notFound();
      if (!RECEIPT_STATUSES.includes(res.status as ReservationStatus)) throw blocked('The receipt is printed once the hearing aids have been shipped', [{ code: 'reservation_status' }]);
      const [p] = await db.select().from(patients).where(eq(patients.id, res.patientId));
      const lines = await db.select().from(reservationLines).where(eq(reservationLines.reservationId, res.id)).orderBy(asc(reservationLines.sort));
      const [confirmer] = res.deliveryConfirmedBy ? await db.select({ name: users.name }).from(users).where(eq(users.id, res.deliveryConfirmedBy)) : [];
      // The contract's patient details as they were when it was sent.
      const snap = (res.patientSnapshot ?? {}) as Record<string, string | null | undefined>;
      const pick = (k: keyof NonNullable<typeof p>) => snap[k as string] ?? (p ? (p[k] as string | null) : null) ?? null;
      const province = pick('province');
      const pdf = await renderDeliveryReceipt({
        lang: req.query.lang,
        number: res.number ?? '—',
        contractDate: todayIn(config.TIME_ZONE, res.firstSubmittedAt ?? res.createdAt),
        deliveredOn: res.deliveredOn,
        confirmedBy: confirmer?.name ?? null,
        facility: {
          name: loc.name,
          code: loc.code,
          address: [loc.addressLine, [loc.postcode, loc.town, loc.province ? `(${loc.province})` : null].filter(Boolean).join(' ')].filter(Boolean).join(', '),
          phone: loc.phone,
        },
        patient: {
          name: `${pick('firstName') ?? ''} ${pick('lastName') ?? ''}`.trim(),
          code: pick('code'),
          birthDate: pick('birthDate'),
          birthPlace: pick('birthPlace'),
          taxCode: pick('taxCode'),
          address: [[pick('addressLine'), pick('streetNumber')].filter(Boolean).join(' '), [pick('postcode'), pick('town'), province ? `(${province})` : null].filter(Boolean).join(' ')].filter(Boolean).join(', '),
        },
        lines: lines.map((l) => ({ kind: l.kind === 'hearing_aid' ? 'hearing_aid' : 'accessory', side: l.side, name: l.name, code: l.code, quantity: l.quantity, serialRight: l.serialRight, serialLeft: l.serialLeft })),
      });
      await audit(db, actor, { action: 'reservation.receipt_printed', entityType: 'reservation', entityId: res.id, summary: `Delivery receipt of ${res.number}` });
      const name = `${res.number ?? 'ricevuta'}-${req.query.lang === 'en' ? 'delivery-receipt' : 'ricevuta-consegna'}.pdf`;
      reply
        .header('content-type', 'application/pdf')
        .header('content-disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${name}"`)
        .header('cache-control', 'private, no-store')
        .header('x-content-type-options', 'nosniff');
      return reply.send(pdf);
    },
  );
}

/** Counts for the facility dashboard (contracts, and hearing aids where the brief counts devices). */
export async function reservationCounts(tx: Tx, locationId: string) {
  const devices = sql`(select coalesce(sum(case when ${reservationLines.side} = 'both' then 2 when ${reservationLines.side} in ('right','left') then 1 else 0 end), 0) from ${reservationLines} where ${reservationLines.reservationId} = ${reservations.id} and ${reservationLines.kind} = 'hearing_aid')`;
  const [row] = await tx
    .select({
      soldDevices: sql<number>`coalesce(sum(${devices}) filter (where ${reservations.status} in ('approved','payment_pending','in_production','ready_to_ship','shipped','ready_for_delivery','delivered')), 0)::int`,
      awaitingDevices: sql<number>`coalesce(sum(${devices}) filter (where ${reservations.status} in ('approved','payment_pending','in_production','ready_to_ship','shipped','ready_for_delivery')), 0)::int`,
      deliveredDevices: sql<number>`coalesce(sum(${devices}) filter (where ${reservations.status} = 'delivered'), 0)::int`,
      submitted: sql<number>`count(*) filter (where ${reservations.number} is not null and ${reservations.status} <> 'cancelled')::int`,
      open: sql<number>`count(*) filter (where ${reservations.status} in ('draft','submitted','under_review','docs_required','approved','payment_pending','in_production','ready_to_ship','shipped','ready_for_delivery'))::int`,
      action: sql<number>`count(*) filter (where ${reservations.status} in ('draft','docs_required'))::int`,
      docsRequired: sql<number>`count(*) filter (where ${reservations.status} = 'docs_required')::int`,
      readyForDelivery: sql<number>`count(*) filter (where ${reservations.status} = 'ready_for_delivery')::int`,
      awaitingDelivery: sql<number>`count(*) filter (where ${reservations.status} in ('approved','payment_pending','in_production','ready_to_ship','shipped','ready_for_delivery'))::int`,
      delivered: sql<number>`count(*) filter (where ${reservations.status} = 'delivered')::int`,
    })
    .from(reservations)
    .where(eq(reservations.locationId, locationId));
  return row ?? { soldDevices: 0, awaitingDevices: 0, deliveredDevices: 0, submitted: 0, open: 0, action: 0, docsRequired: 0, readyForDelivery: 0, awaitingDelivery: 0, delivered: 0 };
}

