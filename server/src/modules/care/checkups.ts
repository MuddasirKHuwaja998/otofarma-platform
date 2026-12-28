import { createHash } from 'node:crypto';
import { and, asc, desc, eq, gte, inArray, lt, sql, type SQL } from 'drizzle-orm';
import { chargePrice } from '@oto/shared';
import {
  areaName,
  arrangeTests,
  computeDigits,
  computeEye,
  computeForm,
  computeQuiz,
  DIGITS_LENGTHS,
  isScreenTest,
  ScreenInputError,
  screenPerson,
  screenTest,
  SCREEN_AREAS,
  SCREEN_ENGINE,
  SCREEN_EYES,
  whyNot,
  type ScreenArea,
  type ScreenPerson,
  type ScreenResult,
} from '@oto/shared/screening';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import { appSettings, appointments, checkupFiles, checkupResults, checkups, locations, patients, telemedCharges } from '../../db/schema.js';
import { requireGlobalPermission, requirePermission, type Actor } from '../../lib/access.js';
import { AppError, badRequest, blocked, notFound } from '../../lib/errors.js';
import { audit, todayIn } from '../../lib/platform.js';
import { readUpload } from '../reservations/routes.js';
import { activeLocation } from '../supplies/centre.js';
import { notifyMany, usersWithPermissionFor } from '../supplies/service.js';
import { renderCheckupReport } from './checkupPdf.js';
import { checkupNumber, clinicalCondition, nextSeq, patientBrief, readyPatientInLocation, requireCentre, requireClinicalOn, userNames, uuid } from './common.js';

/**
 * Screening 112 (Miko, December 2026): a check-up by areas from Miko's own engine. The shop picks the patient, the
 * areas and the tests that suit the patient; every result is worked out again here from the answers with Miko's
 * rules before it is saved; each area with a test done is charged €20; the report goes to the doctor.
 */

type Row = typeof checkups.$inferSelect;
type ResultRow = typeof checkupResults.$inferSelect;

const APPROVAL_KEY = 'checkup.approval';

/** Screening 112 runs in trial mode until head office's clinical team approves it for patients. */
export async function checkupApproval(tx: Tx): Promise<{ approvedAt: string | null; approvedBy: string | null }> {
  const [row] = await tx.select().from(appSettings).where(eq(appSettings.key, APPROVAL_KEY));
  const v = (row?.value ?? {}) as { approvedAt?: string | null; approvedBy?: string | null };
  return { approvedAt: v.approvedAt ?? null, approvedBy: v.approvedBy ?? null };
}

const areaOf = (id: string) => screenTest(id)!.area;
const hasAlert = (r: ScreenResult) => !!(typeof r.alert === 'string' && r.alert.trim());

async function chargesOf(tx: Tx, checkupId: string) {
  const areas = await tx.select().from(telemedCharges).where(eq(telemedCharges.checkupId, checkupId)).orderBy(asc(telemedCharges.createdAt));
  const consults = areas.length ? await tx.select().from(telemedCharges).where(inArray(telemedCharges.parentId, areas.map((c) => c.id))) : [];
  const view = (c: typeof telemedCharges.$inferSelect) => ({ id: c.id, service: c.service, area: c.area, amountCents: c.amountCents, status: c.status, paidAt: c.paidAt, paidMethod: c.paidMethod, note: c.note, parentId: c.parentId, createdAt: c.createdAt });
  const order = (c: { area: string | null }) => SCREEN_AREAS.indexOf(c.area as ScreenArea);
  return { areas: areas.map(view).sort((a, b) => order(a) - order(b)), consult: consults[0] ? view(consults[0]) : null };
}

const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '').slice(-9);

/** A Screening 112 booked in the Agenda for this patient today is marked done when the check-up is closed. */
async function closeAppointment(tx: Tx, row: Row) {
  const [patient] = await tx.select({ phone: patients.phone }).from(patients).where(eq(patients.id, row.patientId));
  const candidates = await tx
    .select()
    .from(appointments)
    .where(
      and(
        eq(appointments.locationId, row.locationId),
        eq(appointments.service, 'checkup'),
        inArray(appointments.status, ['booked', 'arrived']),
        gte(appointments.startsAt, new Date(Date.now() - 14 * 3600_000)),
        lt(appointments.startsAt, new Date(Date.now() + 14 * 3600_000)),
      ),
    )
    .orderBy(asc(appointments.startsAt));
  const phone = digits(patient?.phone);
  const appt = candidates.find((a) => a.patientId === row.patientId) ?? candidates.find((a) => !a.patientId && phone.length >= 6 && digits(a.phone) === phone);
  if (appt) await tx.update(appointments).set({ status: 'done', patientId: appt.patientId ?? row.patientId, updatedAt: new Date() }).where(eq(appointments.id, appt.id));
}

const fileCols = {
  id: checkupFiles.id,
  scope: checkupFiles.scope,
  name: checkupFiles.name,
  mime: checkupFiles.mime,
  sizeBytes: checkupFiles.sizeBytes,
  pages: checkupFiles.pages,
  addedBy: checkupFiles.addedBy,
  addedAt: checkupFiles.addedAt,
};

/** Miko's limits for attachments ("Fino a 5 file e 20 pagine in totale", 10 MB per file). */
export const CHECKUP_FILES_MAX = 5;
export const CHECKUP_PAGES_MAX = 20;

export async function checkupView(tx: Tx, row: Row, opts: { hq: boolean }) {
  const [p] = await tx.select().from(patients).where(eq(patients.id, row.patientId));
  const [loc] = await tx.select({ id: locations.id, name: locations.name, code: locations.code, town: locations.town }).from(locations).where(eq(locations.id, row.locationId));
  const results = await tx.select().from(checkupResults).where(eq(checkupResults.checkupId, row.id)).orderBy(asc(checkupResults.doneAt));
  const files = await tx.select(fileCols).from(checkupFiles).where(eq(checkupFiles.checkupId, row.id)).orderBy(asc(checkupFiles.addedAt));
  const names = await userNames(tx, [row.operatorId, ...results.map((r) => r.doneBy), ...files.map((f) => f.addedBy)]);
  const charges = opts.hq ? null : await chargesOf(tx, row.id);
  const open = row.status === 'open' && !opts.hq;
  const pending = row.tests.filter((id) => !results.some((r) => r.testId === id) && !row.skipped.includes(id));
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    trial: row.trial,
    engine: row.engine,
    person: row.person,
    tests: row.tests,
    skipped: row.skipped,
    pending,
    results: Object.fromEntries(results.map((r) => [r.testId, { result: r.result as ScreenResult, alert: r.alert, doneAt: r.doneAt, doneByName: r.doneBy ? (names.get(r.doneBy) ?? null) : null }])),
    charges,
    files: files.map(({ addedBy, ...f }) => ({ ...f, addedByName: addedBy ? (names.get(addedBy) ?? null) : null })),
    patient: p ? { ...patientBrief(p), birthDate: p.birthDate, sex: p.sex, birthPlace: p.birthPlace } : null,
    location: loc ?? null,
    operatorName: row.operatorId ? (names.get(row.operatorId) ?? null) : null,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    cancelReason: row.cancelReason,
    can: { edit: open, complete: open && results.length > 0, cancel: open && results.length === 0 },
  };
}

function listItem(row: Row, p: typeof patients.$inferSelect, l: { id: string; name: string; code: string; town: string | null }, done: { n: number; alerts: number; areas: string[] }) {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    trial: row.trial,
    tests: row.tests.length,
    done: done.n,
    alerts: done.alerts,
    areas: SCREEN_AREAS.filter((a) => row.tests.some((id) => isScreenTest(id) && areaOf(id) === a)),
    doneAreas: done.areas,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    patient: patientBrief(p),
    location: l,
  };
}

const listCols = { row: checkups, p: patients, l: { id: locations.id, name: locations.name, code: locations.code, town: locations.town } };

async function doneCounts(tx: Tx, ids: string[]) {
  if (!ids.length) return new Map<string, { n: number; alerts: number; areas: string[] }>();
  const rows = await tx
    .select({ id: checkupResults.checkupId, n: sql<number>`count(*)::int`, alerts: sql<number>`count(*) filter (where ${checkupResults.alert})::int`, areas: sql<string[]>`array_agg(distinct ${checkupResults.area})` })
    .from(checkupResults)
    .where(inArray(checkupResults.checkupId, ids))
    .groupBy(checkupResults.checkupId);
  return new Map(rows.map((r) => [r.id, { n: r.n, alerts: r.alerts, areas: r.areas ?? [] }]));
}

// ---------------------------------------------------------------------------
// What the screens send

const Value = z.union([z.string().max(200), z.number().finite()]);
const ResultBody = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('form'), values: z.record(z.string().max(40), Value).refine((v) => Object.keys(v).length <= 120, 'too many') }),
  z.object({ kind: z.literal('quiz'), answers: z.array(z.number().int().min(0).max(4)).min(1).max(40) }),
  z.object({
    kind: z.literal('digits'),
    length: z.number().int(),
    log: z.array(z.object({ target: z.string().max(3), input: z.string().max(3), repeats: z.number().int().min(0).max(50) })).max(24),
  }),
  z.object({
    kind: z.literal('eye'),
    run: z.object({
      eye: z.enum(SCREEN_EYES),
      dist: z.number().int(),
      px: z.number().min(20).max(2000),
      calibrated: z.boolean(),
      signature: z.string().max(80),
      log: z.array(z.object({ target: z.number().int().min(0).max(3), v: z.number().int().min(0).max(4) })).length(6),
    }),
  }),
]);
type ResultInput = z.infer<typeof ResultBody>;

/** Miko's result from what the screen sent (recomputed here, never taken from the screen). `time`: this hour ("11:06"). */
export function resultFor(testId: string, body: ResultInput, person: ScreenPerson, previous: ScreenResult | null, time?: string): ScreenResult {
  const t = screenTest(testId)!;
  const runner = { form: 'form', quiz: 'quiz', digits: 'digits', eye: 'eye' } as const;
  if (runner[body.kind] !== t.runner) throw blocked('This test is answered in another way', [{ code: 'wrong_runner' }]);
  try {
    switch (body.kind) {
      case 'form':
        return computeForm(testId, body.values, person);
      case 'quiz':
        return computeQuiz(testId, body.answers, previous, time);
      case 'digits':
        if (!(DIGITS_LENGTHS as readonly number[]).includes(body.length)) throw new ScreenInputError('Prova incompleta', 0, {});
        return computeDigits(body.log, body.length);
      case 'eye':
        return computeEye(testId as 'V01' | 'V02', body.run, previous);
    }
  } catch (e) {
    if (e instanceof ScreenInputError) throw new AppError(400, 'invalid', e.message, e.errors, { step: e.step });
    if (e instanceof AppError) throw e;
    throw new AppError(400, 'invalid', e instanceof Error ? e.message : 'Risposte non valide');
  }
}

export function registerCheckupRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;
  const tz = config.TIME_ZONE;

  const facility = async (actor: Actor) => {
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'screening.run');
    return active;
  };
  const own = async (actor: Actor, id: string) => {
    const active = await facility(actor);
    const [row] = await db.select().from(checkups).where(and(eq(checkups.id, id), eq(checkups.locationId, active.id)));
    if (!row) throw notFound();
    return { active, row };
  };
  const open = (row: Row) => {
    if (row.status !== 'open') throw blocked('This check-up is closed', [{ code: 'checkup_closed' }]);
  };
  const view = async (row: Row) => ({ checkup: await checkupView(db, row, { hq: false }) });

  // ---- Shop

  r.get('/api/centre/checkups', { schema: { querystring: z.object({ status: z.enum(['open', 'completed', 'cancelled', 'all']).default('all') }) } }, async (req) => {
    const actor = actorOf(req);
    const active = await facility(actor);
    const conds: SQL[] = [eq(checkups.locationId, active.id)];
    if (req.query.status !== 'all') conds.push(eq(checkups.status, req.query.status));
    const rows = await db.select(listCols).from(checkups).innerJoin(patients, eq(patients.id, checkups.patientId)).innerJoin(locations, eq(locations.id, checkups.locationId)).where(and(...conds)).orderBy(desc(checkups.startedAt)).limit(200);
    const counts = await doneCounts(db, rows.map((x) => x.row.id));
    const approval = await checkupApproval(db);
    return { items: rows.map((x) => listItem(x.row, x.p, x.l, counts.get(x.row.id) ?? { n: 0, alerts: 0, areas: [] })), approved: !!approval.approvedAt };
  });

  r.post('/api/centre/checkups', { schema: { body: z.object({ patientId: uuid }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const active = await facility(actor);
    if (active.status === 'suspended' || active.status === 'closed') throw blocked('This facility is not active', [{ code: 'location_inactive' }]);
    const patient = await readyPatientInLocation(db, req.body.patientId, active.id);
    // An unfinished check-up for the same patient is picked up instead of starting a second one.
    const [existing] = await db.select().from(checkups).where(and(eq(checkups.patientId, patient.id), eq(checkups.locationId, active.id), eq(checkups.status, 'open'))).orderBy(desc(checkups.startedAt)).limit(1);
    if (existing) return view(existing);
    const person = patient.birthDate ? screenPerson(patient.birthDate, patient.sex, todayIn(tz)) : null;
    if (!person) throw blocked('The patient’s date of birth is needed', [{ code: 'birth_date_missing' }]);
    const row = await db.transaction(async (tx) => {
      const approval = await checkupApproval(tx);
      const number = checkupNumber(await nextSeq(tx, 'checkup_number_seq'), todayIn(tz).slice(0, 4));
      const [c] = await tx.insert(checkups).values({ number, patientId: patient.id, locationId: active.id, operatorId: actor.userId, trial: !approval.approvedAt, person, engine: SCREEN_ENGINE }).returning();
      await audit(tx, actor, { action: 'checkup.started', entityType: 'checkup', entityId: c!.id, summary: `Screening 112 ${number} started for ${patient.code}`, data: { trial: c!.trial } });
      return c!;
    });
    reply.code(201);
    return view(row);
  });

  r.get('/api/centre/checkups/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const { row } = await own(actorOf(req), req.params.id);
    return view(row);
  });

  /** The tests chosen (whole areas or single tests). Tests already done stay. */
  r.put('/api/centre/checkups/:id/tests', { schema: { params: z.object({ id: uuid }), body: z.object({ tests: z.array(z.string().max(8)).max(112) }) } }, async (req) => {
    const actor = actorOf(req);
    const { row } = await own(actor, req.params.id);
    open(row);
    const wanted = [...new Set(req.body.tests)];
    const unknown = wanted.filter((id) => !isScreenTest(id));
    if (unknown.length) throw blocked('Unknown test', unknown.map((id) => ({ code: 'unknown_test', test: id })));
    const unsuitable = wanted.filter((id) => whyNot(id, row.person));
    if (unsuitable.length) throw blocked('These tests do not suit the patient', unsuitable.map((id) => ({ code: 'test_not_suitable', test: id, reason: whyNot(id, row.person) })));
    const done = (await db.select({ testId: checkupResults.testId }).from(checkupResults).where(eq(checkupResults.checkupId, row.id))).map((x) => x.testId);
    const tests = arrangeTests([...wanted, ...done]);
    const [u] = await db.transaction(async (tx) => {
      const res = await tx.update(checkups).set({ tests, skipped: row.skipped.filter((id) => tests.includes(id)), updatedAt: new Date() }).where(eq(checkups.id, row.id)).returning();
      await audit(tx, actor, { action: 'checkup.tests_chosen', entityType: 'checkup', entityId: row.id, summary: `Screening 112 ${row.number}: ${tests.length} tests in ${new Set(tests.map(areaOf)).size} areas` });
      return res;
    });
    return view(u!);
  });

  /** Saves one test: the result is worked out here from the answers; the area's €20 charge is added with its first test. */
  r.post('/api/centre/checkups/:id/results/:testId', { schema: { params: z.object({ id: uuid, testId: z.string().max(8) }), body: ResultBody } }, async (req) => {
    const actor = actorOf(req);
    const { row } = await own(actor, req.params.id);
    open(row);
    const testId = req.params.testId;
    if (!isScreenTest(testId) || !row.tests.includes(testId)) throw blocked('This test is not part of the check-up', [{ code: 'test_not_chosen' }]);
    const [prev] = await db.select().from(checkupResults).where(and(eq(checkupResults.checkupId, row.id), eq(checkupResults.testId, testId)));
    const hour = new Intl.DateTimeFormat('it-IT', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    const result = resultFor(testId, req.body, row.person, (prev?.result as ScreenResult | undefined) ?? null, hour);
    const area = areaOf(testId);
    await db.transaction(async (tx) => {
      const values = { checkupId: row.id, testId, area, input: req.body as unknown as Record<string, unknown>, result: result as unknown as Record<string, unknown>, alert: hasAlert(result), doneBy: actor.userId, doneAt: new Date() };
      await tx.insert(checkupResults).values(values).onConflictDoUpdate({ target: [checkupResults.checkupId, checkupResults.testId], set: { input: values.input, result: values.result, alert: values.alert, doneBy: values.doneBy, doneAt: values.doneAt } });
      await tx.update(checkups).set({ skipped: row.skipped.filter((x) => x !== testId), updatedAt: new Date() }).where(eq(checkups.id, row.id));
      const [charge] = await tx
        .insert(telemedCharges)
        .values({ locationId: row.locationId, patientId: row.patientId, service: 'checkup_area', amountCents: chargePrice('checkup_area'), checkupId: row.id, area, createdBy: actor.userId })
        .onConflictDoNothing()
        .returning();
      await audit(tx, actor, {
        action: prev ? 'checkup.result_redone' : 'checkup.result_saved',
        entityType: 'checkup',
        entityId: row.id,
        summary: `Screening 112 ${row.number}: ${testId} ${result.value} ${result.unit}`.trim(),
        data: { test: testId, alert: hasAlert(result) },
      });
      if (charge) await audit(tx, actor, { action: 'telemed.area_charged', entityType: 'telemed_charge', entityId: charge.id, summary: `Screening 112 ${row.number}: area ${areaName(area)} (€${charge.amountCents / 100})` });
    });
    const [u] = await db.select().from(checkups).where(eq(checkups.id, row.id));
    return view(u!);
  });

  /** Removes a result to do the test again. An area left without tests loses its charge if it was not collected. */
  r.delete('/api/centre/checkups/:id/results/:testId', { schema: { params: z.object({ id: uuid, testId: z.string().max(8) }) } }, async (req) => {
    const actor = actorOf(req);
    const { row } = await own(actor, req.params.id);
    open(row);
    const area = isScreenTest(req.params.testId) ? areaOf(req.params.testId) : null;
    await db.transaction(async (tx) => {
      const gone = await tx.delete(checkupResults).where(and(eq(checkupResults.checkupId, row.id), eq(checkupResults.testId, req.params.testId))).returning({ id: checkupResults.id });
      if (!gone.length || !area) return;
      const [left] = await tx.select({ n: sql<number>`count(*)::int` }).from(checkupResults).where(and(eq(checkupResults.checkupId, row.id), eq(checkupResults.area, area)));
      if (!left?.n) {
        const [c] = await tx.select().from(telemedCharges).where(and(eq(telemedCharges.checkupId, row.id), eq(telemedCharges.area, area)));
        const [consult] = c ? await tx.select({ id: telemedCharges.id }).from(telemedCharges).where(eq(telemedCharges.parentId, c.id)) : [];
        if (c && c.status === 'due' && !consult) await tx.delete(telemedCharges).where(eq(telemedCharges.id, c.id));
      }
      await audit(tx, actor, { action: 'checkup.result_removed', entityType: 'checkup', entityId: row.id, summary: `Screening 112 ${row.number}: ${req.params.testId} to be done again` });
    });
    return view(row);
  });

  r.post('/api/centre/checkups/:id/skip', { schema: { params: z.object({ id: uuid }), body: z.object({ testId: z.string().max(8), skipped: z.boolean() }) } }, async (req) => {
    const actor = actorOf(req);
    const { row } = await own(actor, req.params.id);
    open(row);
    if (!row.tests.includes(req.body.testId)) throw blocked('This test is not part of the check-up', [{ code: 'test_not_chosen' }]);
    const skipped = req.body.skipped ? [...new Set([...row.skipped, req.body.testId])] : row.skipped.filter((x) => x !== req.body.testId);
    const [u] = await db.update(checkups).set({ skipped, updatedAt: new Date() }).where(eq(checkups.id, row.id)).returning();
    return view(u!);
  });

  /** Closes the check-up: tests not done are left out. */
  r.post('/api/centre/checkups/:id/complete', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { row } = await own(actor, req.params.id);
    open(row);
    const saved = await db.select({ testId: checkupResults.testId, alert: checkupResults.alert }).from(checkupResults).where(eq(checkupResults.checkupId, row.id));
    const done = saved.map((x) => x.testId);
    if (!done.length) throw blocked('Do at least one test first', [{ code: 'no_results' }]);
    const alerts = saved.filter((x) => x.alert).length;
    const skipped = row.tests.filter((id) => !done.includes(id));
    const [u] = await db.transaction(async (tx) => {
      const res = await tx.update(checkups).set({ status: 'completed', skipped, completedAt: new Date(), updatedAt: new Date() }).where(and(eq(checkups.id, row.id), eq(checkups.status, 'open'))).returning();
      if (res.length) await closeAppointment(tx, row);
      // A check-up closed with red warnings goes to head office's clinical team, in the bell.
      if (res.length && alerts) {
        const [loc] = await tx.select({ id: locations.id, name: locations.name, regionId: locations.regionId }).from(locations).where(eq(locations.id, row.locationId));
        const [p] = await tx.select({ firstName: patients.firstName, lastName: patients.lastName }).from(patients).where(eq(patients.id, row.patientId));
        const patient = p ? `${p.firstName} ${p.lastName}` : row.number;
        const ids = loc ? await usersWithPermissionFor(tx, 'clinical.view', loc) : [];
        await notifyMany(tx, ids, actor.userId, {
          kind: 'checkup_alert',
          title: `Screening 112 with ${alerts} warning(s): ${patient}, ${loc?.name ?? ''}`,
          link: `/hq/screening112/${row.id}`,
          eventKey: `checkup-alert:${row.id}`,
          params: { count: alerts, patient, shop: loc?.name ?? '' },
        });
      }
      await audit(tx, actor, { action: 'checkup.completed', entityType: 'checkup', entityId: row.id, summary: `Screening 112 ${row.number} completed: ${done.length} tests${skipped.length ? `, ${skipped.length} left out` : ''}` });
      return res;
    });
    if (!u) throw blocked('This check-up is closed', [{ code: 'checkup_closed' }]);
    return view(u);
  });

  /** A check-up opened by mistake (no test done yet). */
  r.post('/api/centre/checkups/:id/cancel', { schema: { params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().max(300).optional() }) } }, async (req) => {
    const actor = actorOf(req);
    const { row } = await own(actor, req.params.id);
    open(row);
    const [any] = await db.select({ id: checkupResults.id }).from(checkupResults).where(eq(checkupResults.checkupId, row.id)).limit(1);
    if (any) throw blocked('Tests were already done: close the check-up instead', [{ code: 'has_results' }]);
    const [u] = await db.transaction(async (tx) => {
      const res = await tx.update(checkups).set({ status: 'cancelled', cancelReason: req.body.reason || null, updatedAt: new Date() }).where(eq(checkups.id, row.id)).returning();
      await audit(tx, actor, { action: 'checkup.cancelled', entityType: 'checkup', entityId: row.id, summary: `Screening 112 ${row.number} cancelled` });
      return res;
    });
    return view(u!);
  });

  const report = async (row: Row) => {
    const v = await checkupView(db, row, { hq: true });
    const [p] = await db.select().from(patients).where(eq(patients.id, row.patientId));
    return renderCheckupReport({ ...v, patientName: p ? `${p.lastName} ${p.firstName}` : '', patientCode: p?.code ?? '', birthDate: p?.birthDate ?? null, generatedAt: new Date().toISOString(), timeZone: tz });
  };

  r.get('/api/centre/checkups/:id/report.pdf', { schema: { params: z.object({ id: uuid }) } }, async (req, reply) => {
    const { row } = await own(actorOf(req), req.params.id);
    const pdf = await report(row);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="Screening112-${row.number}.pdf"`).send(pdf);
  });

  // ---- Exams and documents (Miko's "Esami e documenti" / "Allegati del test")

  /** One PDF, JPG or PNG; the screen sends the test it belongs to ("" = the whole check-up) and the pages his code read. */
  r.post('/api/centre/checkups/:id/files', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { row } = await own(actor, req.params.id);
    open(row);
    const up = await readUpload(req);
    const scope = up.field('scope') ?? '';
    if (scope && !row.tests.includes(scope)) throw badRequest('This test is not part of the check-up', { scope: 'test' });
    const pages = Number(up.field('pages'));
    if (!Number.isInteger(pages) || pages < 1 || pages > CHECKUP_PAGES_MAX) throw badRequest('Pages not valid', { pages: 'range' });
    const name = (up.field('name') ?? `documento.${up.ext}`).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 120) || `documento.${up.ext}`;
    const sha256 = createHash('sha256').update(up.buffer).digest('hex');
    const kept = await db.select({ pages: checkupFiles.pages, sha256: checkupFiles.sha256 }).from(checkupFiles).where(eq(checkupFiles.checkupId, row.id));
    if (kept.length >= CHECKUP_FILES_MAX) throw blocked('Up to 5 documents', [{ code: 'files_max' }]);
    if (kept.some((f) => f.sha256 === sha256)) throw blocked('This document is already attached', [{ code: 'file_duplicate' }]);
    if (kept.reduce((n, f) => n + f.pages, 0) + pages > CHECKUP_PAGES_MAX) throw blocked('Up to 20 pages', [{ code: 'pages_max' }]);
    await db.transaction(async (tx) => {
      await tx.insert(checkupFiles).values({ checkupId: row.id, scope: scope || null, name, mime: up.mime, sizeBytes: up.buffer.length, pages, sha256, content: up.buffer, addedBy: actor.userId });
      await audit(tx, actor, { action: 'checkup.file_added', entityType: 'checkup', entityId: row.id, summary: `Screening 112 ${row.number}: document attached (${pages} ${pages === 1 ? 'page' : 'pages'})` });
    });
    return view(row);
  });

  r.delete('/api/centre/checkups/:id/files/:fileId', { schema: { params: z.object({ id: uuid, fileId: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { row } = await own(actor, req.params.id);
    open(row);
    await db.transaction(async (tx) => {
      const gone = await tx.delete(checkupFiles).where(and(eq(checkupFiles.id, req.params.fileId), eq(checkupFiles.checkupId, row.id))).returning({ id: checkupFiles.id });
      if (!gone.length) throw notFound();
      await audit(tx, actor, { action: 'checkup.file_removed', entityType: 'checkup', entityId: row.id, summary: `Screening 112 ${row.number}: document removed` });
    });
    return view(row);
  });

  const sendFile = async (checkupId: string, fileId: string, reply: FastifyReply) => {
    const [f] = await db.select().from(checkupFiles).where(and(eq(checkupFiles.id, fileId), eq(checkupFiles.checkupId, checkupId)));
    if (!f) throw notFound();
    const ext = f.mime === 'application/pdf' ? 'pdf' : f.mime === 'image/png' ? 'png' : 'jpg';
    return reply
      .type(f.mime)
      .header('content-disposition', `inline; filename="allegato.${ext}"; filename*=UTF-8''${encodeURIComponent(f.name)}`)
      .header('cache-control', 'private, no-store')
      .send(f.content);
  };

  r.get('/api/centre/checkups/:id/files/:fileId', { schema: { params: z.object({ id: uuid, fileId: uuid }) } }, async (req, reply) => {
    const { row } = await own(actorOf(req), req.params.id);
    return sendFile(row.id, req.params.fileId, reply);
  });

  // ---- Head office (clinical team)

  r.get('/api/hq/checkups', { schema: { querystring: z.object({ alerts: z.enum(['all', 'only']).default('all'), locationId: uuid.optional() }) } }, async (req) => {
    const actor = actorOf(req);
    requirePermission(actor, 'clinical.view');
    const conds: SQL[] = [clinicalCondition(actor), eq(checkups.status, 'completed')];
    if (req.query.locationId) conds.push(eq(checkups.locationId, req.query.locationId));
    if (req.query.alerts === 'only') conds.push(sql`exists (select 1 from ${checkupResults} where ${checkupResults.checkupId} = ${checkups.id} and ${checkupResults.alert})`);
    const rows = await db.select(listCols).from(checkups).innerJoin(patients, eq(patients.id, checkups.patientId)).innerJoin(locations, eq(locations.id, checkups.locationId)).where(and(...conds)).orderBy(desc(checkups.completedAt)).limit(300);
    const counts = await doneCounts(db, rows.map((x) => x.row.id));
    const approval = await checkupApproval(db);
    const names = await userNames(db, [approval.approvedBy]);
    return {
      items: rows.map((x) => listItem(x.row, x.p, x.l, counts.get(x.row.id) ?? { n: 0, alerts: 0, areas: [] })),
      approval: { approved: !!approval.approvedAt, approvedAt: approval.approvedAt, approvedByName: approval.approvedBy ? (names.get(approval.approvedBy) ?? null) : null },
    };
  });

  const hqRow = async (actor: Actor, id: string) => {
    requirePermission(actor, 'clinical.view');
    const [row] = await db.select().from(checkups).where(eq(checkups.id, id));
    if (!row || row.status !== 'completed') throw notFound();
    await requireClinicalOn(db, actor, row.locationId);
    return row;
  };

  r.get('/api/hq/checkups/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const row = await hqRow(actor, req.params.id);
    await audit(db, actor, { action: 'patient.record_viewed', entityType: 'checkup', entityId: row.id, summary: `Screening 112 ${row.number} opened by head office` });
    return { checkup: await checkupView(db, row, { hq: true }) };
  });

  r.get('/api/hq/checkups/:id/files/:fileId', { schema: { params: z.object({ id: uuid, fileId: uuid }) } }, async (req, reply) => {
    const row = await hqRow(actorOf(req), req.params.id);
    return sendFile(row.id, req.params.fileId, reply);
  });

  r.get('/api/hq/checkups/:id/report.pdf', { schema: { params: z.object({ id: uuid }) } }, async (req, reply) => {
    const row = await hqRow(actorOf(req), req.params.id);
    const pdf = await report(row);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="Screening112-${row.number}.pdf"`).send(pdf);
  });

  /** Approval for patient use: until then every check-up is marked as trial. */
  r.put('/api/hq/checkups/approval', { schema: { body: z.object({ approved: z.boolean() }) } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'clinical.manage');
    const value = req.body.approved ? { approvedAt: new Date().toISOString(), approvedBy: actor.userId } : { approvedAt: null, approvedBy: null };
    await db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: APPROVAL_KEY, value, updatedBy: actor.userId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actor.userId, updatedAt: new Date() } });
      await audit(tx, actor, { action: req.body.approved ? 'checkup.approved' : 'checkup.approval_revoked', entityType: 'settings', summary: req.body.approved ? 'Screening 112 approved for patient use' : 'Screening 112 approval withdrawn' });
    });
    return { approved: req.body.approved };
  });
}

export type CheckupView = Awaited<ReturnType<typeof checkupView>>;
export type { ResultRow };
