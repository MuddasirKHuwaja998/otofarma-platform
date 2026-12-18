import { and, asc, desc, eq, gte, inArray, sql, type SQL } from 'drizzle-orm';
import { OPEN_TELE_STATUSES, TELE_STATUSES, type TeleStatus } from '@oto/shared';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import { locations, patients, screenings, teleConsults } from '../../db/schema.js';
import { requirePermission, type Actor } from '../../lib/access.js';
import { badRequest, blocked, notFound } from '../../lib/errors.js';
import { assertLockVersion, audit, todayIn } from '../../lib/platform.js';
import { notifyMany, usersWithPermissionFor } from '../supplies/service.js';
import { activeLocation } from '../supplies/centre.js';
import { clinicalCondition, nextSeq, patientBrief, readyPatientInLocation, requireCentre, requireClinicalOn, teleNumber, userNames, uuid } from './common.js';
import { screeningView } from './screenings.js';

type Consult = typeof teleConsults.$inferSelect;

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => /^https:\/\/[^\s]+$/i.test(v), { message: 'Use a secure https:// link' });

const isOpen = (s: string) => (OPEN_TELE_STATUSES as readonly string[]).includes(s);

async function consultView(tx: Tx, c: Consult, opts: { hq: boolean }) {
  const [[p], [loc], sc] = await Promise.all([
    tx.select().from(patients).where(eq(patients.id, c.patientId)),
    tx.select({ id: locations.id, code: locations.code, name: locations.name, town: locations.town, phone: locations.phone }).from(locations).where(eq(locations.id, c.locationId)),
    c.screeningId ? tx.select().from(screenings).where(eq(screenings.id, c.screeningId)) : Promise.resolve([]),
  ]);
  const names = await userNames(tx, [c.requestedBy, c.reportBy]);
  return {
    id: c.id,
    number: c.number,
    status: c.status,
    kind: c.kind,
    preferredAt: c.preferredAt,
    scheduledAt: c.scheduledAt,
    specialistName: c.specialistName,
    joinUrl: c.joinUrl,
    notes: c.notes,
    // The report is shared with the facility once the consultation is completed.
    report: c.status === 'completed' || opts.hq ? c.report : null,
    reportAt: c.reportAt,
    reportByName: names.get(c.reportBy ?? '') ?? null,
    cancelReason: c.cancelReason,
    requestedByName: names.get(c.requestedBy ?? '') ?? null,
    statusChangedAt: c.statusChangedAt,
    createdAt: c.createdAt,
    lockVersion: c.lockVersion,
    patient: p ? { ...patientBrief(p), teleConsentAt: p.teleConsentAt } : null,
    location: loc ?? null,
    screening: sc[0] ? await screeningView(tx, sc[0]) : null,
  };
}

function listRow(c: Consult, p: typeof patients.$inferSelect, loc?: { id: string; name: string; code: string; town: string }) {
  return {
    id: c.id,
    number: c.number,
    status: c.status,
    kind: c.kind,
    preferredAt: c.preferredAt,
    scheduledAt: c.scheduledAt,
    specialistName: c.specialistName,
    hasScreening: !!c.screeningId,
    createdAt: c.createdAt,
    statusChangedAt: c.statusChangedAt,
    patient: patientBrief(p),
    location: loc ?? null,
  };
}

/** The facility people to tell about a consultation: who asked for it and the shop's managers. */
async function facilityAudience(tx: Tx, c: Consult): Promise<string[]> {
  const [loc] = await tx.select({ id: locations.id, regionId: locations.regionId }).from(locations).where(eq(locations.id, c.locationId));
  const managers = loc ? await usersWithPermissionFor(tx, 'centre.team', loc) : [];
  return [...managers, ...(c.requestedBy ? [c.requestedBy] : [])];
}

export function registerTeleRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  // -------------------------------------------------------------------------
  // Facility

  const NewConsult = z
    .object({
      patientId: uuid,
      screeningId: uuid.nullish(),
      kind: z.enum(['immediate', 'appointment']),
      preferredAt: z.string().datetime({ offset: true }).nullish(),
      notes: z.string().trim().max(1000).nullish(),
      consent: z.literal(true),
    })
    .refine((b) => b.kind === 'immediate' || !!b.preferredAt, { path: ['preferredAt'], message: 'Choose a day and time' });

  r.post('/api/centre/tele', { schema: { body: NewConsult } }, async (req, reply) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'tele.request');
    if (active.status === 'suspended' || active.status === 'closed') throw blocked('This facility is not active', [{ code: 'location_inactive' }]);
    const b = req.body;
    const patient = await readyPatientInLocation(db, b.patientId, active.id);
    if (b.screeningId) {
      const [s] = await db.select({ id: screenings.id, status: screenings.status }).from(screenings).where(and(eq(screenings.id, b.screeningId), eq(screenings.patientId, patient.id)));
      if (!s) throw notFound();
      if (s.status !== 'completed') throw badRequest('Finish the screening first', { screeningId: 'not_completed' });
    }
    const preferredAt = b.kind === 'appointment' && b.preferredAt ? new Date(b.preferredAt) : null;
    if (preferredAt && preferredAt.getTime() < Date.now() - 5 * 60_000) throw badRequest('Choose a time in the future', { preferredAt: 'past' });
    // Only one open request per patient at a time.
    const [openOne] = await db
      .select({ id: teleConsults.id, number: teleConsults.number })
      .from(teleConsults)
      .where(and(eq(teleConsults.patientId, patient.id), inArray(teleConsults.status, [...OPEN_TELE_STATUSES])));
    if (openOne) throw blocked('This patient already has an open teleaudiology request', [{ code: 'tele_open', id: openOne.id, number: openOne.number }]);

    const created = await db.transaction(async (tx) => {
      const number = teleNumber(await nextSeq(tx, 'tele_number_seq'), todayIn(config.TIME_ZONE).slice(0, 4));
      if (!patient.teleConsentAt) await tx.update(patients).set({ teleConsentAt: new Date(), updatedAt: new Date() }).where(eq(patients.id, patient.id));
      const [c] = await tx
        .insert(teleConsults)
        .values({ number, patientId: patient.id, locationId: active.id, screeningId: b.screeningId ?? null, kind: b.kind, preferredAt, notes: b.notes ?? null, requestedBy: actor.userId })
        .returning();
      await audit(tx, actor, { action: 'tele.requested', entityType: 'tele_consult', entityId: c!.id, summary: `Teleaudiology ${number} requested by ${active.name} for ${patient.code}`, data: { kind: b.kind, screening: !!b.screeningId } });
      const desk = await usersWithPermissionFor(tx, 'tele.manage', active);
      const immediate = b.kind === 'immediate';
      await notifyMany(tx, desk, actor.userId, {
        kind: immediate ? 'tele_requested_now' : 'tele_requested',
        title: `${active.name} asked for teleaudiology ${number}`,
        link: `/hq/tele/${c!.id}`,
        eventKey: `tele:${c!.id}:requested`,
        params: { number, shop: active.name },
      });
      return c!;
    });
    reply.code(201);
    return { consult: await consultView(db, created, { hq: false }) };
  });

  r.get(
    '/api/centre/tele',
    { schema: { querystring: z.object({ view: z.enum(['open', 'done', 'all']).default('open') }) } },
    async (req) => {
      const actor = actorOf(req);
      const { active } = await activeLocation(db, actor);
      requireCentre(actor, active, 'tele.request');
      const conds: SQL[] = [eq(teleConsults.locationId, active.id)];
      if (req.query.view === 'open') conds.push(inArray(teleConsults.status, [...OPEN_TELE_STATUSES]));
      if (req.query.view === 'done') conds.push(inArray(teleConsults.status, ['completed', 'cancelled']));
      const rows = await db
        .select({ c: teleConsults, p: patients })
        .from(teleConsults)
        .innerJoin(patients, eq(patients.id, teleConsults.patientId))
        .where(and(...conds))
        .orderBy(req.query.view === 'open' ? asc(sql`coalesce(${teleConsults.scheduledAt}, ${teleConsults.preferredAt}, ${teleConsults.createdAt})`) : desc(teleConsults.statusChangedAt))
        .limit(200);
      const [counts] = await db
        .select({
          open: sql<number>`count(*) filter (where ${teleConsults.status} in ('requested','scheduled','in_progress'))::int`,
          done: sql<number>`count(*) filter (where ${teleConsults.status} in ('completed','cancelled'))::int`,
        })
        .from(teleConsults)
        .where(eq(teleConsults.locationId, active.id));
      return { items: rows.map(({ c, p }) => listRow(c, p)), counts: counts ?? { open: 0, done: 0 } };
    },
  );

  const ownConsult = async (actor: Actor, id: string) => {
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'tele.request');
    const [c] = await db.select().from(teleConsults).where(and(eq(teleConsults.id, id), eq(teleConsults.locationId, active.id)));
    if (!c) throw notFound();
    return c;
  };

  r.get('/api/centre/tele/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const c = await ownConsult(actorOf(req), req.params.id);
    return { consult: await consultView(db, c, { hq: false }) };
  });

  r.post('/api/centre/tele/:id/cancel', { schema: { params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(3).max(500) }) } }, async (req) => {
    const actor = actorOf(req);
    const c = await ownConsult(actor, req.params.id);
    if (c.status !== 'requested' && c.status !== 'scheduled') throw blocked('This consultation can no longer be cancelled', [{ code: 'tele_not_cancellable' }]);
    const updated = await db.transaction(async (tx) => {
      const [u] = await tx
        .update(teleConsults)
        .set({ status: 'cancelled', cancelReason: req.body.reason, statusChangedAt: new Date(), updatedAt: new Date(), lockVersion: c.lockVersion + 1 })
        .where(and(eq(teleConsults.id, c.id), eq(teleConsults.lockVersion, c.lockVersion)))
        .returning();
      if (!u) assertLockVersion(c.lockVersion + 1, c.lockVersion);
      await audit(tx, actor, { action: 'tele.cancelled', entityType: 'tele_consult', entityId: c.id, summary: `Teleaudiology ${c.number} cancelled by the facility`, data: { reason: req.body.reason } });
      const [loc] = await tx.select({ id: locations.id, regionId: locations.regionId, name: locations.name }).from(locations).where(eq(locations.id, c.locationId));
      const desk = loc ? await usersWithPermissionFor(tx, 'tele.manage', loc) : [];
      await notifyMany(tx, desk, actor.userId, { kind: 'tele_cancelled_by_shop', title: `${loc?.name ?? ''} cancelled teleaudiology ${c.number}`, link: `/hq/tele/${c.id}`, eventKey: `tele:${c.id}:cancelled`, params: { number: c.number, shop: loc?.name ?? '' } });
      return u!;
    });
    return { consult: await consultView(db, updated, { hq: false }) };
  });

  // -------------------------------------------------------------------------
  // Head-office desk

  r.get(
    '/api/hq/tele',
    { schema: { querystring: z.object({ status: z.enum([...TELE_STATUSES, 'open']).default('open'), locationId: uuid.optional() }) } },
    async (req) => {
      const actor = actorOf(req);
      requirePermission(actor, 'tele.manage');
      const conds: SQL[] = [clinicalCondition(actor, 'tele.manage')];
      if (req.query.locationId) conds.push(eq(teleConsults.locationId, req.query.locationId));
      const base = and(...conds);
      const statusCond = req.query.status === 'open' ? inArray(teleConsults.status, [...OPEN_TELE_STATUSES]) : eq(teleConsults.status, req.query.status);
      const [rows, counts] = await Promise.all([
        db
          .select({ c: teleConsults, p: patients, l: { id: locations.id, name: locations.name, code: locations.code, town: locations.town } })
          .from(teleConsults)
          .innerJoin(patients, eq(patients.id, teleConsults.patientId))
          .innerJoin(locations, eq(locations.id, teleConsults.locationId))
          .where(and(base, statusCond))
          .orderBy(
            req.query.status === 'open'
              ? sql`case ${teleConsults.status} when 'in_progress' then 0 when 'requested' then 1 else 2 end, ${teleConsults.kind} = 'immediate' desc, coalesce(${teleConsults.scheduledAt}, ${teleConsults.preferredAt}, ${teleConsults.createdAt}) asc`
              : desc(teleConsults.statusChangedAt),
          )
          .limit(300),
        db
          .select({ status: teleConsults.status, n: sql<number>`count(*)::int` })
          .from(teleConsults)
          .innerJoin(locations, eq(locations.id, teleConsults.locationId))
          .where(base)
          .groupBy(teleConsults.status),
      ]);
      const byStatus = Object.fromEntries(TELE_STATUSES.map((s) => [s, 0])) as Record<TeleStatus, number>;
      for (const c of counts) byStatus[c.status as TeleStatus] = c.n;
      const [today] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(teleConsults)
        .innerJoin(locations, eq(locations.id, teleConsults.locationId))
        .where(and(base, eq(teleConsults.status, 'scheduled'), gte(teleConsults.scheduledAt, new Date(`${todayIn(config.TIME_ZONE)}T00:00:00Z`)), sql`${teleConsults.scheduledAt} < now() + interval '1 day'`));
      return { items: rows.map(({ c, p, l }) => listRow(c, p, l)), counts: { ...byStatus, open: byStatus.requested + byStatus.scheduled + byStatus.in_progress, today: today?.n ?? 0 } };
    },
  );

  r.get('/api/hq/tele/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const [c] = await db.select().from(teleConsults).where(eq(teleConsults.id, req.params.id));
    if (!c) throw notFound();
    await requireClinicalOn(db, actor, c.locationId, 'tele.manage');
    await audit(db, actor, { action: 'patient.record_viewed', entityType: 'tele_consult', entityId: c.id, summary: `Teleaudiology ${c.number} opened by head office` });
    return { consult: await consultView(db, c, { hq: true }) };
  });

  const DeskAction = z.object({
    lockVersion: z.number().int(),
    action: z.enum(['schedule', 'start', 'complete', 'cancel', 'edit']),
    scheduledAt: z.string().datetime({ offset: true }).nullish(),
    specialistName: z.string().trim().max(120).nullish(),
    joinUrl: httpsUrl.nullish().or(z.literal('')),
    report: z.string().trim().max(8000).nullish(),
    reason: z.string().trim().max(500).nullish(),
  });

  r.post('/api/hq/tele/:id/update', { schema: { params: z.object({ id: uuid }), body: DeskAction } }, async (req) => {
    const actor = actorOf(req);
    const [c] = await db.select().from(teleConsults).where(eq(teleConsults.id, req.params.id));
    if (!c) throw notFound();
    const loc = await requireClinicalOn(db, actor, c.locationId, 'tele.manage');
    assertLockVersion(c.lockVersion, req.body.lockVersion);
    const b = req.body;
    const set: Partial<typeof teleConsults.$inferInsert> = {};
    if (b.specialistName !== undefined) set.specialistName = b.specialistName || null;
    if (b.joinUrl !== undefined) set.joinUrl = b.joinUrl || null;
    let next: TeleStatus = c.status as TeleStatus;
    let notice: 'tele_scheduled' | 'tele_started' | 'tele_completed' | 'tele_cancelled' | null = null;
    switch (b.action) {
      case 'schedule': {
        if (c.status !== 'requested' && c.status !== 'scheduled') throw blocked('This consultation cannot be scheduled now', [{ code: 'tele_status' }]);
        if (!b.scheduledAt) throw badRequest('Choose a day and time', { scheduledAt: 'required' });
        set.scheduledAt = new Date(b.scheduledAt);
        next = 'scheduled';
        notice = 'tele_scheduled';
        break;
      }
      case 'start':
        if (!isOpen(c.status) || c.status === 'in_progress') throw blocked('This consultation cannot start now', [{ code: 'tele_status' }]);
        next = 'in_progress';
        notice = 'tele_started';
        if (!c.scheduledAt) set.scheduledAt = new Date();
        break;
      case 'complete':
        if (!isOpen(c.status)) throw blocked('This consultation is already closed', [{ code: 'tele_status' }]);
        if (!b.report || b.report.length < 10) throw badRequest('Write the consultation report', { report: 'required' });
        set.report = b.report;
        set.reportAt = new Date();
        set.reportBy = actor.userId;
        if (!c.scheduledAt) set.scheduledAt = new Date();
        next = 'completed';
        notice = 'tele_completed';
        break;
      case 'cancel':
        if (!isOpen(c.status)) throw blocked('This consultation is already closed', [{ code: 'tele_status' }]);
        if (!b.reason || b.reason.length < 3) throw badRequest('Say why', { reason: 'required' });
        set.cancelReason = b.reason;
        next = 'cancelled';
        notice = 'tele_cancelled';
        break;
      case 'edit':
        if (!Object.keys(set).length) throw badRequest('Nothing to change');
        break;
    }
    const updated = await db.transaction(async (tx) => {
      const [u] = await tx
        .update(teleConsults)
        .set({ ...set, status: next, ...(next !== c.status ? { statusChangedAt: new Date() } : {}), updatedAt: new Date(), lockVersion: c.lockVersion + 1 })
        .where(and(eq(teleConsults.id, c.id), eq(teleConsults.lockVersion, c.lockVersion)))
        .returning();
      if (!u) assertLockVersion(c.lockVersion + 1, c.lockVersion);
      await audit(tx, actor, { action: `tele.${b.action}`, entityType: 'tele_consult', entityId: c.id, summary: `Teleaudiology ${c.number}: ${b.action}`, data: { status: next } });
      if (notice) {
        const when = set.scheduledAt ? set.scheduledAt.toISOString() : '';
        await notifyMany(tx, await facilityAudience(tx, c), actor.userId, {
          kind: notice,
          title: `Teleaudiology ${c.number}: ${next}`,
          link: `/centre/tele/${c.id}`,
          eventKey: `tele:${c.id}:${b.action}:${u!.lockVersion}`,
          params: { number: c.number, shop: loc.name, when },
        });
      }
      return u!;
    });
    return { consult: await consultView(db, updated, { hq: true }) };
  });
}

/** Counts for a facility's dashboard. */
export async function teleCounts(tx: Tx, locationId: string) {
  const [row] = await tx
    .select({
      total: sql<number>`count(*) filter (where ${teleConsults.status} = 'completed')::int`,
      open: sql<number>`count(*) filter (where ${teleConsults.status} in ('requested','scheduled','in_progress'))::int`,
    })
    .from(teleConsults)
    .where(eq(teleConsults.locationId, locationId));
  const upcoming = await tx
    .select({ c: teleConsults, p: patients })
    .from(teleConsults)
    .innerJoin(patients, eq(patients.id, teleConsults.patientId))
    .where(and(eq(teleConsults.locationId, locationId), inArray(teleConsults.status, [...OPEN_TELE_STATUSES])))
    .orderBy(asc(sql`coalesce(${teleConsults.scheduledAt}, ${teleConsults.preferredAt}, ${teleConsults.createdAt})`))
    .limit(4);
  return { total: row?.total ?? 0, open: row?.open ?? 0, upcoming: upcoming.map(({ c, p }) => listRow(c, p)) };
}
