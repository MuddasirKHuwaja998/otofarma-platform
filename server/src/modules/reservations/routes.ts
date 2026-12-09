import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import {
  FINANCING_STATUSES,
  MULTI_PAGE_DOCS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  RESERVATION_DOCS,
  RESERVATION_NEXT,
  RESERVATION_SIDES,
  RESERVATION_STATUSES,
  type ReservationStatus,
} from '@oto/shared';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import { locations, patients, reservationDocumentBlobs, reservationDocuments, reservationLines, reservations, screenings } from '../../db/schema.js';
import { canOnLocation, locationScopeCondition, requireGlobalPermission, requirePermission, type Actor } from '../../lib/access.js';
import { AppError, badRequest, blocked, forbidden, notFound } from '../../lib/errors.js';
import { assertLockVersion, audit, sha256, todayIn } from '../../lib/platform.js';
import { patientBrief, requireCentre, uuid } from '../care/common.js';
import { scanBuffer } from '../deals/subroutes.js';
import { notifyMany, usersWithPermissionFor } from '../supplies/service.js';
import { activeLocation } from '../supplies/centre.js';
import {
  addEvent,
  canReview,
  contractNumber,
  loadReservation,
  patientSnapshot,
  priceLines,
  requiredDocs,
  reservationChecks,
  reservationView,
  setRequiredDocs,
  subtotalOf,
  type Reservation,
} from './service.js';

const MAGIC: Record<string, (b: Buffer) => boolean> = {
  'application/pdf': (b) => b.subarray(0, 4).toString() === '%PDF',
  'image/png': (b) => b[0] === 0x89 && b.subarray(1, 4).toString() === 'PNG',
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
};
const MAX_PAGES = 12;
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
    return { reservation: await reservationView(db, created, actor, { hq: false }) };
  });

  r.get('/api/centre/reservations/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { res } = await own(actor, req.params.id);
    return { reservation: await reservationView(db, res, actor, { hq: false }) };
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
      const [u] = await tx
        .update(reservations)
        .set({ ...set, updatedAt: new Date(), lockVersion: res.lockVersion + 1 })
        .where(and(eq(reservations.id, res.id), eq(reservations.lockVersion, res.lockVersion)))
        .returning();
      if (!u) assertLockVersion(res.lockVersion + 1, res.lockVersion);
      return u!;
    });
    return { reservation: await reservationView(db, updated, actor, { hq: false }) };
  });

  r.post('/api/centre/reservations/:id/documents', { schema: { params: z.object({ id: uuid }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const { active, res } = await own(actor, req.params.id);
    editable(res);
    const part = await req.file();
    if (!part) throw badRequest('Choose a file to upload');
    const buffer = await part.toBuffer();
    const field = (n: string) => {
      const f = part.fields[n] as { value?: unknown } | undefined;
      return typeof f?.value === 'string' && f.value.length ? f.value : undefined;
    };
    const meta = z
      .object({
        kind: z.enum(RESERVATION_DOCS),
        width: z.coerce.number().int().min(1).max(20000).optional(),
        height: z.coerce.number().int().min(1).max(20000).optional(),
        quality: z.string().max(100).optional(),
        replace: z.string().uuid().optional(),
      })
      .parse({ kind: field('kind'), width: field('width'), height: field('height'), quality: field('quality'), replace: field('replace') });
    const mime = Object.keys(MAGIC).find((m) => MAGIC[m]!(buffer));
    if (!mime || buffer.length === 0) throw badRequest('Upload a photo (JPG or PNG) or a PDF', { file: 'type' });
    if (scanBuffer(buffer) === 'infected') throw new AppError(422, 'infected', 'This file failed the malware scan and was not stored');
    const flags = (meta.quality ?? '').split(',').map((x) => x.trim()).filter((x) => ['blurry', 'dark', 'small', 'bright'].includes(x));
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
      const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg';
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
      const [p] = await tx.select().from(patients).where(eq(patients.id, res.patientId));
      const lines = await tx.select().from(reservationLines).where(eq(reservationLines.reservationId, res.id));
      const docs = await tx.select().from(reservationDocuments).where(eq(reservationDocuments.reservationId, res.id));
      const checks = reservationChecks(res, p!, lines, docs, await requiredDocs(tx));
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
      return u!;
    });
    return { reservation: await reservationView(db, updated, actor, { hq: false }) };
  });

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
      return u!;
    });
    return { reservation: await reservationView(db, updated, actor, { hq: false }) };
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

  r.post('/api/centre/reservations/:id/delivered', { schema: { params: z.object({ id: uuid }), body: z.object({ lockVersion: z.number().int(), note: z.string().trim().max(500).nullish() }) } }, async (req) => {
    const actor = actorOf(req);
    const { active, res } = await own(actor, req.params.id);
    if (res.status !== 'ready_for_delivery') throw blocked('The hearing aids are not ready for delivery yet', [{ code: 'reservation_status' }]);
    assertLockVersion(res.lockVersion, req.body.lockVersion);
    const updated = await db.transaction(async (tx) => {
      const now = new Date();
      const [u] = await tx.update(reservations).set({ status: 'delivered', deliveredAt: now, statusChangedAt: now, updatedAt: now, lockVersion: res.lockVersion + 1 }).where(eq(reservations.id, res.id)).returning();
      await addEvent(tx, res.id, actor.userId, 'status', { from: res.status, to: 'delivered', body: req.body.note ?? null });
      await audit(tx, actor, { action: 'reservation.delivered', entityType: 'reservation', entityId: res.id, summary: `${res.number} delivered at ${active.name}` });
      const office = await usersWithPermissionFor(tx, 'reservation.review', active);
      await notifyMany(tx, office, actor.userId, { kind: 'reservation_delivered', title: `${res.number} delivered to the patient`, link: `/hq/reservations/${res.id}`, eventKey: `reservation:${res.id}:delivered`, params: { number: res.number!, shop: active.name } });
      return u!;
    });
    return { reservation: await reservationView(db, updated, actor, { hq: false }) };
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

  const hqLoad = async (actor: Actor, id: string) => {
    requirePermission(actor, 'reservation.review');
    const [res] = await db.select().from(reservations).where(eq(reservations.id, id));
    if (!res || res.status === 'draft') throw notFound();
    const [loc] = await db.select({ id: locations.id, regionId: locations.regionId, name: locations.name }).from(locations).where(eq(locations.id, res.locationId));
    if (!loc || !canReview(actor, loc)) throw notFound();
    return { res, loc };
  };

  r.get('/api/hq/reservations/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { res } = await hqLoad(actor, req.params.id);
    await audit(db, actor, { action: 'patient.record_viewed', entityType: 'reservation', entityId: res.id, summary: `Reservation ${res.number} opened by head office` });
    return { reservation: await reservationView(db, res, actor, { hq: true }) };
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
      return { reservation: await reservationView(db, updated, actor, { hq: true }) };
    },
  );

  const Action = z.object({
    lockVersion: z.number().int(),
    action: z.enum(['start_review', 'request_docs', 'approve', 'advance', 'cancel', 'payment']),
    to: z.enum(RESERVATION_STATUSES).optional(),
    message: z.string().trim().max(1000).nullish(),
    carrier: z.string().trim().max(80).nullish(),
    tracking: z.string().trim().max(120).nullish(),
    expectedDeliveryOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
    paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
    depositReceivedCents: money.optional(),
    financingStatus: z.enum(FINANCING_STATUSES).optional(),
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
        if (to === 'shipped') {
          set.shippingCarrier = b.carrier || null;
          set.shippingTracking = b.tracking || null;
        }
        if (to === 'delivered') set.deliveredAt = new Date();
        notice = 'reservation_status';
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
    if (b.expectedDeliveryOn !== undefined) set.expectedDeliveryOn = b.expectedDeliveryOn || null;
    const updated = await db.transaction(async (tx) => {
      const now = new Date();
      const [u] = await tx
        .update(reservations)
        .set({ ...set, status: to, ...(to !== from ? { statusChangedAt: now } : {}), updatedAt: now, lockVersion: res.lockVersion + 1 })
        .where(and(eq(reservations.id, res.id), eq(reservations.lockVersion, res.lockVersion)))
        .returning();
      if (!u) assertLockVersion(res.lockVersion + 1, res.lockVersion);
      if (b.action === 'approve') {
        await tx.update(reservationDocuments).set({ reviewStatus: 'accepted', reviewedBy: actor.userId, reviewedAt: now }).where(and(eq(reservationDocuments.reservationId, res.id), eq(reservationDocuments.reviewStatus, 'pending')));
      }
      await addEvent(tx, res.id, actor.userId, b.action === 'payment' ? 'payment' : b.action === 'request_docs' ? 'docs_required' : 'status', {
        from,
        to,
        body: b.message ?? null,
        data: b.action === 'payment' ? { paymentStatus: b.paymentStatus, depositReceivedCents: b.depositReceivedCents, financingStatus: b.financingStatus } : to === 'shipped' ? { carrier: b.carrier, tracking: b.tracking } : undefined,
      });
      await audit(tx, actor, { action: `reservation.${b.action}`, entityType: 'reservation', entityId: res.id, summary: `Reservation ${res.number}: ${b.action}${to !== from ? ` → ${to}` : ''}`, data: { from, to } });
      if (notice) {
        await notifyMany(tx, await facilityAudience(tx, res), actor.userId, {
          kind: notice,
          title: `Reservation ${res.number}: ${to}`,
          link: `/centre/reservations/${res.id}`,
          eventKey: `reservation:${res.id}:${to}:${u!.lockVersion}`,
          params: { number: res.number!, shop: loc.name, reservationStatus: to },
        });
      }
      return u!;
    });
    return { reservation: await reservationView(db, updated, actor, { hq: true }) };
  });

  // -------------------------------------------------------------------------
  // Settings: which documents are required

  r.get('/api/reservations/settings', async (req) => {
    actorOf(req);
    return { requiredDocs: await requiredDocs(db) };
  });

  r.put('/api/reservations/settings', { schema: { body: z.object({ requiredDocs: z.array(z.enum(RESERVATION_DOCS)).max(9) }) } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'reservation.review');
    const value = await db.transaction(async (tx) => {
      const v = await setRequiredDocs(tx, req.body.requiredDocs, actor.userId);
      await audit(tx, actor, { action: 'settings.reservation_docs', entityType: 'settings', summary: 'Required reservation documents changed', data: { requiredDocs: v } });
      return v;
    });
    return { requiredDocs: value };
  });
}

/** Counts for the facility dashboard. */
export async function reservationCounts(tx: Tx, locationId: string) {
  const [row] = await tx
    .select({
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
  return row ?? { submitted: 0, open: 0, action: 0, docsRequired: 0, readyForDelivery: 0, awaitingDelivery: 0, delivered: 0 };
}

