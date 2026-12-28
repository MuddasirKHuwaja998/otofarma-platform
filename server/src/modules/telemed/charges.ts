import { chargePrice, isBundle, PAY_METHODS, type ChargeService } from '@oto/shared';
import { areaName, SCREEN_AREAS, type ScreenArea } from '@oto/shared/screening';
import { and, asc, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import { appointments, locations, patients, telemedCharges } from '../../db/schema.js';
import { hasPermission, isOwner, type Actor } from '../../lib/access.js';
import { blocked, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/platform.js';
import type { Tx } from '../../db/client.js';
import { requireCentre } from '../care/common.js';
import { activeLocation } from '../supplies/centre.js';

/**
 * Telemedicine charges (Miko, December 2026): €20 for every screening test, +€29 for a live consultation with the
 * doctor afterwards, or €49 for the two booked together. A charge is created when a test is completed; staff mark it
 * paid at the counter; head office sees the totals per shop.
 */

const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '').slice(-9);

/**
 * Called when a test is completed: records its charge (once). If the patient had booked "test + consultation" for
 * today at this shop, the charge is the €49 bundle, and the appointment is marked done.
 */
export async function chargeForTest(tx: Tx, actor: Actor, opts: { kind: 'hearing' | 'vision'; testId: string; patientId: string; locationId: string }) {
  const [patient] = await tx.select({ phone: patients.phone }).from(patients).where(eq(patients.id, opts.patientId));
  const from = new Date(Date.now() - 14 * 3600_000);
  const to = new Date(Date.now() + 14 * 3600_000);
  const candidates = await tx
    .select()
    .from(appointments)
    .where(
      and(
        eq(appointments.locationId, opts.locationId),
        inArray(appointments.status, ['booked', 'arrived']),
        inArray(appointments.service, [`${opts.kind}_test`, `${opts.kind}_bundle`]),
        gte(appointments.startsAt, from),
        lt(appointments.startsAt, to),
      ),
    )
    .orderBy(asc(appointments.startsAt));
  const phone = digits(patient?.phone);
  const appt = candidates.find((a) => a.patientId === opts.patientId) ?? candidates.find((a) => !a.patientId && phone.length >= 6 && digits(a.phone) === phone);
  const service: ChargeService = appt?.service === `${opts.kind}_bundle` ? `${opts.kind}_bundle` : `${opts.kind}_test`;
  const [c] = await tx
    .insert(telemedCharges)
    .values({
      locationId: opts.locationId,
      patientId: opts.patientId,
      service,
      amountCents: chargePrice(service),
      screeningId: opts.kind === 'hearing' ? opts.testId : null,
      visionId: opts.kind === 'vision' ? opts.testId : null,
      appointmentId: appt?.id ?? null,
      createdBy: actor.userId,
    })
    .onConflictDoNothing()
    .returning();
  if (appt) await tx.update(appointments).set({ status: 'done', patientId: appt.patientId ?? opts.patientId, updatedAt: new Date() }).where(eq(appointments.id, appt.id));
  return c ?? null;
}

const view = (c: typeof telemedCharges.$inferSelect, p?: { firstName: string; lastName: string; code: string } | null) => ({
  id: c.id,
  service: c.service,
  amountCents: c.amountCents,
  status: c.status,
  paidAt: c.paidAt,
  paidMethod: c.paidMethod,
  note: c.note,
  screeningId: c.screeningId,
  visionId: c.visionId,
  parentId: c.parentId,
  appointmentId: c.appointmentId,
  checkupId: c.checkupId,
  area: c.area,
  /** Screening 112: the area's name, as Miko wrote it. */
  areaName: c.area && (SCREEN_AREAS as readonly string[]).includes(c.area) ? areaName(c.area as ScreenArea) : null,
  createdAt: c.createdAt,
  patient: p ? { id: c.patientId, firstName: p.firstName, lastName: p.lastName, code: p.code } : { id: c.patientId },
});

export function registerTelemedChargeRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db } = ctx;
  const uuid = z.string().uuid();

  const shop = async (actor: Actor) => {
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'screening.run');
    return active;
  };
  const ownCharge = async (actor: Actor, id: string) => {
    const loc = await shop(actor);
    const [c] = await db.select().from(telemedCharges).where(and(eq(telemedCharges.id, id), eq(telemedCharges.locationId, loc.id)));
    if (!c) throw notFound();
    return c;
  };

  /** The shop's charges, with today's and this month's totals. */
  r.get('/api/centre/telemed/charges', { schema: { querystring: z.object({ view: z.enum(['due', 'paid', 'all']).default('due') }) } }, async (req) => {
    const actor = actorOf(req);
    const loc = await shop(actor);
    const where = and(eq(telemedCharges.locationId, loc.id), req.query.view === 'all' ? undefined : eq(telemedCharges.status, req.query.view));
    const rows = await db
      .select({ c: telemedCharges, p: { firstName: patients.firstName, lastName: patients.lastName, code: patients.code } })
      .from(telemedCharges)
      .innerJoin(patients, eq(patients.id, telemedCharges.patientId))
      .where(where)
      .orderBy(desc(telemedCharges.createdAt))
      .limit(300);
    const tz = ctx.config.TIME_ZONE;
    const [totals] = await db
      .select({
        dueCents: sql<number>`coalesce(sum(${telemedCharges.amountCents}) filter (where ${telemedCharges.status} = 'due'), 0)::int`,
        dueCount: sql<number>`count(*) filter (where ${telemedCharges.status} = 'due')::int`,
        todayCents: sql<number>`coalesce(sum(${telemedCharges.amountCents}) filter (where ${telemedCharges.status} = 'paid' and (${telemedCharges.paidAt} at time zone ${tz})::date = (now() at time zone ${tz})::date), 0)::int`,
        monthCents: sql<number>`coalesce(sum(${telemedCharges.amountCents}) filter (where ${telemedCharges.status} = 'paid' and date_trunc('month', ${telemedCharges.paidAt} at time zone ${tz}) = date_trunc('month', now() at time zone ${tz})), 0)::int`,
        monthTests: sql<number>`count(*) filter (where ${telemedCharges.status} <> 'cancelled' and ${telemedCharges.service} <> 'consult' and date_trunc('month', ${telemedCharges.createdAt} at time zone ${tz}) = date_trunc('month', now() at time zone ${tz}))::int`,
      })
      .from(telemedCharges)
      .where(eq(telemedCharges.locationId, loc.id));
    return { items: rows.map(({ c, p }) => view(c, p)), totals };
  });

  /** The charge of one test (and the consultation added to it), for the result page. */
  r.get('/api/centre/telemed/charges/for-test', { schema: { querystring: z.object({ screening: uuid.optional(), vision: uuid.optional() }) } }, async (req) => {
    const actor = actorOf(req);
    const loc = await shop(actor);
    const { screening, vision } = req.query;
    if (!screening && !vision) return { charge: null, consult: null };
    const [c] = await db
      .select()
      .from(telemedCharges)
      .where(and(eq(telemedCharges.locationId, loc.id), screening ? eq(telemedCharges.screeningId, screening) : eq(telemedCharges.visionId, vision!)));
    if (!c) return { charge: null, consult: null };
    const [consult] = await db.select().from(telemedCharges).where(eq(telemedCharges.parentId, c.id));
    return { charge: view(c), consult: consult ? view(consult) : null };
  });

  const Pay = z.object({ method: z.enum(PAY_METHODS) });
  r.post('/api/centre/telemed/charges/:id/pay', { schema: { params: z.object({ id: uuid }), body: Pay } }, async (req) => {
    const actor = actorOf(req);
    const c = await ownCharge(actor, req.params.id);
    if (c.status !== 'due') throw blocked('This charge is not to be collected', [{ code: 'not_due' }]);
    const [u] = await db.transaction(async (tx) => {
      const res = await tx.update(telemedCharges).set({ status: 'paid', paidAt: new Date(), paidMethod: req.body.method, paidBy: actor.userId, updatedAt: new Date() }).where(and(eq(telemedCharges.id, c.id), eq(telemedCharges.status, 'due'))).returning();
      await audit(tx, actor, { action: 'telemed.charge_paid', entityType: 'telemed_charge', entityId: c.id, summary: `Telemedicine ${c.service} €${c.amountCents / 100} paid (${req.body.method})` });
      return res;
    });
    if (!u) throw blocked('This charge is not to be collected', [{ code: 'not_due' }]);
    return { charge: view(u) };
  });

  r.post('/api/centre/telemed/charges/:id/unpay', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const c = await ownCharge(actor, req.params.id);
    if (c.status !== 'paid') throw blocked('This charge is not marked paid', [{ code: 'not_paid' }]);
    const [u] = await db.transaction(async (tx) => {
      const res = await tx.update(telemedCharges).set({ status: 'due', paidAt: null, paidMethod: null, paidBy: null, updatedAt: new Date() }).where(eq(telemedCharges.id, c.id)).returning();
      await audit(tx, actor, { action: 'telemed.charge_unpaid', entityType: 'telemed_charge', entityId: c.id, summary: `Telemedicine ${c.service}: payment undone` });
      return res;
    });
    return { charge: view(u!) };
  });

  /** A live consultation with the doctor after the test: +€29 (not for a test already booked together with it). */
  r.post('/api/centre/telemed/charges/:id/consult', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const c = await ownCharge(actor, req.params.id);
    if (c.status === 'cancelled' || c.service === 'consult' || isBundle(c.service)) throw blocked('The consultation is already included or not possible here', [{ code: 'consult_not_possible' }]);
    const consult = await db.transaction(async (tx) => {
      const [k] = await tx
        .insert(telemedCharges)
        .values({ locationId: c.locationId, patientId: c.patientId, service: 'consult', amountCents: chargePrice('consult'), parentId: c.id, createdBy: actor.userId })
        .onConflictDoNothing()
        .returning();
      if (!k) throw blocked('The consultation was already added', [{ code: 'consult_exists' }]);
      await audit(tx, actor, { action: 'telemed.consult_added', entityType: 'telemed_charge', entityId: k.id, summary: 'Doctor consultation added after the test (+€29)' });
      return k;
    });
    return { consult: view(consult) };
  });

  /** "Test + consultation" from the start: the test becomes the €49 bundle (only while not yet paid). */
  r.post('/api/centre/telemed/charges/:id/bundle', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const c = await ownCharge(actor, req.params.id);
    if (c.status !== 'due' || !['hearing_test', 'vision_test'].includes(c.service)) throw blocked('Only an unpaid test can become test + consultation', [{ code: 'bundle_not_possible' }]);
    const [existing] = await db.select({ id: telemedCharges.id, status: telemedCharges.status }).from(telemedCharges).where(eq(telemedCharges.parentId, c.id));
    if (existing && existing.status !== 'cancelled') throw blocked('A consultation is already added to this test', [{ code: 'consult_exists' }]);
    const service = c.service.replace('_test', '_bundle') as ChargeService;
    const [u] = await db.transaction(async (tx) => {
      const res = await tx.update(telemedCharges).set({ service, amountCents: chargePrice(service), updatedAt: new Date() }).where(eq(telemedCharges.id, c.id)).returning();
      await audit(tx, actor, { action: 'telemed.bundle', entityType: 'telemed_charge', entityId: c.id, summary: 'Test changed to test + consultation (€49)' });
      return res;
    });
    return { charge: view(u!) };
  });

  r.post('/api/centre/telemed/charges/:id/cancel', { schema: { params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(3).max(300) }) } }, async (req) => {
    const actor = actorOf(req);
    const c = await ownCharge(actor, req.params.id);
    if (c.status === 'cancelled') return { charge: view(c) };
    const [u] = await db.transaction(async (tx) => {
      const res = await tx.update(telemedCharges).set({ status: 'cancelled', note: req.body.reason, paidAt: null, paidMethod: null, updatedAt: new Date() }).where(eq(telemedCharges.id, c.id)).returning();
      await audit(tx, actor, { action: 'telemed.charge_cancelled', entityType: 'telemed_charge', entityId: c.id, summary: `Telemedicine charge cancelled: ${req.body.reason}` });
      return res;
    });
    return { charge: view(u!) };
  });

  /** Undo "no charge": the charge is due again. */
  r.post('/api/centre/telemed/charges/:id/restore', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const c = await ownCharge(actor, req.params.id);
    if (c.status !== 'cancelled') return { charge: view(c) };
    const [u] = await db.transaction(async (tx) => {
      const res = await tx.update(telemedCharges).set({ status: 'due', note: null, updatedAt: new Date() }).where(eq(telemedCharges.id, c.id)).returning();
      await audit(tx, actor, { action: 'telemed.charge_restored', entityType: 'telemed_charge', entityId: c.id, summary: 'Telemedicine charge due again' });
      return res;
    });
    return { charge: view(u!) };
  });

  /** Head office: telemedicine totals per shop for a month. */
  r.get('/api/hq/telemed/summary', { schema: { querystring: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }) } }, async (req) => {
    const actor = actorOf(req);
    if (!isOwner(actor) && !hasPermission(actor, 'commission.manage')) throw forbidden();
    const tz = ctx.config.TIME_ZONE;
    const month = req.query.month ?? new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
    const inMonth = sql`to_char(${telemedCharges.createdAt} at time zone ${tz}, 'YYYY-MM') = ${month}`;
    const rows = await db
      .select({
        locationId: locations.id,
        code: locations.code,
        name: locations.name,
        tests: sql<number>`count(*) filter (where ${telemedCharges.service} in ('hearing_test','vision_test') and ${telemedCharges.status} <> 'cancelled')::int`,
        areas: sql<number>`count(*) filter (where ${telemedCharges.service} = 'checkup_area' and ${telemedCharges.status} <> 'cancelled')::int`,
        bundles: sql<number>`count(*) filter (where ${telemedCharges.service} in ('hearing_bundle','vision_bundle') and ${telemedCharges.status} <> 'cancelled')::int`,
        consults: sql<number>`count(*) filter (where ${telemedCharges.service} = 'consult' and ${telemedCharges.status} <> 'cancelled')::int`,
        totalCents: sql<number>`coalesce(sum(${telemedCharges.amountCents}) filter (where ${telemedCharges.status} <> 'cancelled'), 0)::int`,
        paidCents: sql<number>`coalesce(sum(${telemedCharges.amountCents}) filter (where ${telemedCharges.status} = 'paid'), 0)::int`,
        dueCents: sql<number>`coalesce(sum(${telemedCharges.amountCents}) filter (where ${telemedCharges.status} = 'due'), 0)::int`,
      })
      .from(telemedCharges)
      .innerJoin(locations, eq(locations.id, telemedCharges.locationId))
      .where(inMonth)
      .groupBy(locations.id, locations.code, locations.name)
      .orderBy(desc(sql`coalesce(sum(${telemedCharges.amountCents}) filter (where ${telemedCharges.status} <> 'cancelled'), 0)`));
    const sum = (k: 'tests' | 'areas' | 'bundles' | 'consults' | 'totalCents' | 'paidCents' | 'dueCents') => rows.reduce((s, x) => s + x[k], 0);
    return { month, rows, totals: { tests: sum('tests'), areas: sum('areas'), bundles: sum('bundles'), consults: sum('consults'), totalCents: sum('totalCents'), paidCents: sum('paidCents'), dueCents: sum('dueCents') } };
  });

}
