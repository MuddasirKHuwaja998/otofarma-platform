import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import {
  AMSLER_ZONES,
  ASTIG_ANSWERS,
  availableLevels,
  COLOR_AXES,
  DUO_ANSWERS,
  NEAR_DISTANCE,
  OPTO_DIRS,
  outcomeOf,
  scoreAcuity,
  scoreAmsler,
  scoreAstig,
  scoreColor,
  scoreContrast,
  testsDone,
  VISION_CHECKS,
  VISION_CORRECTIONS,
  VISION_DISTANCES,
  VISION_EYES,
  VISION_OUTCOMES,
  VISION_STATUSES,
  visionFindings,
  worstLevel,
  type VisionResults,
} from '@oto/shared';
import { z } from 'zod';
import { chargeForTest } from '../telemed/charges.js';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import { appSettings, locations, patients, visionScreenings } from '../../db/schema.js';
import { requireGlobalPermission, requirePermission, type Actor } from '../../lib/access.js';
import { badRequest, blocked, notFound } from '../../lib/errors.js';
import { audit, todayIn } from '../../lib/platform.js';
import { activeLocation } from '../supplies/centre.js';
import { clinicalCondition, nextSeq, patientBrief, readyPatientInLocation, requireCentre, requireClinicalOn, userNames, uuid, visionNumber } from './common.js';

type Row = typeof visionScreenings.$inferSelect;
type Patient = typeof patients.$inferSelect;

const APPROVAL_KEY = 'vision.approval';

/** VISTATEST runs in trial mode until head office's clinical team approves it for patients. */
export async function visionApproval(tx: Tx): Promise<{ approvedAt: string | null; approvedBy: string | null }> {
  const [row] = await tx.select().from(appSettings).where(eq(appSettings.key, APPROVAL_KEY));
  const v = (row?.value ?? {}) as { approvedAt?: string | null; approvedBy?: string | null };
  return { approvedAt: v.approvedAt ?? null, approvedBy: v.approvedBy ?? null };
}

/** Age in years today: from the date of birth when known, else the age given at registration. */
function ageOf(p: Patient, today: string): number | null {
  if (p.birthDate) {
    const [y, m, d] = p.birthDate.split('-').map(Number) as [number, number, number];
    const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
    return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
  }
  return p.age;
}

const distance = z.number().refine((d) => (VISION_DISTANCES as readonly number[]).includes(d), 'distance');
const dir = z.enum(OPTO_DIRS);
const Letter = z.object({ level: z.number().int().min(0).max(12), dir, answer: dir });
const Series = z.array(Letter).max(200);
const ColorTrial = z.object({ axis: z.enum(COLOR_AXES), level: z.number().int().min(0).max(8), correct: z.boolean(), hue: z.number().min(0).max(400).optional(), odd: z.number().int().min(0).max(15).optional() });
const ColorSeries = z.array(ColorTrial).max(100);
const ms = z.number().int().min(0).max(3_600_000).optional();
const eye = z.enum(VISION_EYES);
const astig = z.enum(ASTIG_ANSWERS);

const TestBody = z.discriminatedUnion('test', [
  z.object({ test: z.literal('acuity'), eye, distanceM: distance, available: z.number().int().min(1).max(13), series: z.tuple([Series, Series]), ms }),
  z.object({ test: z.literal('near'), available: z.number().int().min(1).max(13), series: z.tuple([Series, Series]), ms }),
  z.object({ test: z.literal('astig'), eye, answers: z.tuple([astig, astig]), ms }),
  z.object({ test: z.literal('duo'), eye, corrected: z.enum(DUO_ANSWERS), uncorrected: z.enum(DUO_ANSWERS).nullable(), ms }),
  z.object({ test: z.literal('amsler'), eye, answers: z.tuple([z.boolean(), z.boolean(), z.boolean()]), zones: z.array(z.enum(AMSLER_ZONES)).max(5), ms }),
  z.object({ test: z.literal('contrast'), series: z.tuple([Series, Series]), ms }),
  z.object({ test: z.literal('color'), series: z.tuple([ColorSeries, ColorSeries]), ms }),
]);

const Setup = z.object({
  pxPerMm: z.number().min(1).max(40),
  calibrated: z.boolean(),
  distanceM: distance,
  correction: z.enum(VISION_CORRECTIONS),
  checks: z.object(Object.fromEntries(VISION_CHECKS.map((k) => [k, z.boolean()])) as Record<(typeof VISION_CHECKS)[number], z.ZodBoolean>),
  screen: z.object({ w: z.number().int().min(100).max(20000), h: z.number().int().min(100).max(20000), dpr: z.number().min(0.5).max(8) }),
});
type SetupT = z.infer<typeof Setup>;

export async function visionView(tx: Tx, row: Row, opts: { hq: boolean }, timeZone: string) {
  const [p] = await tx.select().from(patients).where(eq(patients.id, row.patientId));
  const [loc] = await tx.select({ id: locations.id, name: locations.name, code: locations.code, town: locations.town }).from(locations).where(eq(locations.id, row.locationId));
  const names = await userNames(tx, [row.operatorId]);
  const results = row.results as VisionResults;
  const age = p ? ageOf(p, todayIn(timeZone)) : null;
  const findings = row.status === 'completed' && row.findings ? row.findings : visionFindings(results, age);
  const open = row.status === 'in_progress' && !opts.hq;
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    trial: row.trial,
    setup: row.setup,
    results,
    done: testsDone(results),
    findings,
    outcome: row.status === 'completed' ? row.outcome : findings.length ? outcomeOf(worstLevel(findings as ReturnType<typeof visionFindings>)) : null,
    age,
    patient: p ? patientBrief(p) : null,
    location: loc ?? null,
    operatorName: row.operatorId ? (names.get(row.operatorId) ?? null) : null,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    can: { edit: open, complete: open && findings.length > 0, abandon: open },
  };
}

function listItem(row: Row, p: Patient, l: { id: string; name: string; code: string; town: string | null }) {
  const done = testsDone(row.results as VisionResults);
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    trial: row.trial,
    outcome: row.outcome,
    testsDone: Object.values(done).filter((x) => x === 'done').length,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    patient: patientBrief(p),
    location: l,
  };
}

const listCols = { row: visionScreenings, p: patients, l: { id: locations.id, name: locations.name, code: locations.code, town: locations.town } };

export function registerVisionRoutes(app: App, ctx: AppContext) {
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
    const [row] = await db.select().from(visionScreenings).where(and(eq(visionScreenings.id, id), eq(visionScreenings.locationId, active.id)));
    if (!row) throw notFound();
    return { active, row };
  };
  const open = (row: Row) => {
    if (row.status !== 'in_progress') throw blocked('This screening is closed', [{ code: 'vision_closed' }]);
  };

  // ---- Facility

  r.get('/api/centre/vision', { schema: { querystring: z.object({ status: z.enum([...VISION_STATUSES, 'all']).default('all') }) } }, async (req) => {
    const actor = actorOf(req);
    const active = await facility(actor);
    const conds: SQL[] = [eq(visionScreenings.locationId, active.id)];
    if (req.query.status !== 'all') conds.push(eq(visionScreenings.status, req.query.status));
    const rows = await db.select(listCols).from(visionScreenings).innerJoin(patients, eq(patients.id, visionScreenings.patientId)).innerJoin(locations, eq(locations.id, visionScreenings.locationId)).where(and(...conds)).orderBy(desc(visionScreenings.startedAt)).limit(200);
    const approval = await visionApproval(db);
    return { items: rows.map((x) => listItem(x.row, x.p, x.l)), approved: !!approval.approvedAt };
  });

  r.post('/api/centre/vision', { schema: { body: z.object({ patientId: uuid }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const active = await facility(actor);
    if (active.status === 'suspended' || active.status === 'closed') throw blocked('This facility is not active', [{ code: 'location_inactive' }]);
    const patient = await readyPatientInLocation(db, req.body.patientId, active.id);
    // An unfinished screening for the same patient is picked up instead of starting a second one.
    const [existing] = await db.select().from(visionScreenings).where(and(eq(visionScreenings.patientId, patient.id), eq(visionScreenings.locationId, active.id), eq(visionScreenings.status, 'in_progress'))).orderBy(desc(visionScreenings.startedAt)).limit(1);
    if (existing) return { screening: await visionView(db, existing, { hq: false }, tz) };
    const row = await db.transaction(async (tx) => {
      const approval = await visionApproval(tx);
      const number = visionNumber(await nextSeq(tx, 'vision_number_seq'), todayIn(tz).slice(0, 4));
      const [s] = await tx.insert(visionScreenings).values({ number, patientId: patient.id, locationId: active.id, operatorId: actor.userId, trial: !approval.approvedAt }).returning();
      await audit(tx, actor, { action: 'vision.started', entityType: 'vision_screening', entityId: s!.id, summary: `VISTATEST ${number} started for ${patient.code}`, data: { trial: s!.trial } });
      return s!;
    });
    reply.code(201);
    return { screening: await visionView(db, row, { hq: false }, tz) };
  });

  r.get('/api/centre/vision/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { row } = await own(actor, req.params.id);
    return { screening: await visionView(db, row, { hq: false }, tz) };
  });

  r.put('/api/centre/vision/:id/setup', { schema: { params: z.object({ id: uuid }), body: Setup } }, async (req) => {
    const actor = actorOf(req);
    const { row } = await own(actor, req.params.id);
    open(row);
    const [u] = await db.update(visionScreenings).set({ setup: req.body, updatedAt: new Date() }).where(eq(visionScreenings.id, row.id)).returning();
    return { screening: await visionView(db, u!, { hq: false }, tz) };
  });

  r.post('/api/centre/vision/:id/tests', { schema: { params: z.object({ id: uuid }), body: TestBody } }, async (req) => {
    const actor = actorOf(req);
    const { row } = await own(actor, req.params.id);
    open(row);
    const setup = row.setup as SetupT | null;
    if (!setup) throw blocked('Calibrate the screen first', [{ code: 'vision_setup' }]);
    const b = req.body;
    const results = structuredClone(row.results) as Record<string, unknown>;
    const trials = structuredClone(row.trials) as Record<string, unknown>;
    const perEye = (key: string, e: string, value: unknown, raw: unknown) => {
      results[key] = { ...((results[key] as object) ?? {}), [e]: value };
      trials[key] = { ...((trials[key] as object) ?? {}), [e]: raw };
    };
    const invalid = () => badRequest('These answers do not follow the test protocol', { trials: 'invalid' });
    switch (b.test) {
      case 'acuity': {
        if (b.distanceM !== setup.distanceM) throw badRequest('The distance does not match the set-up', { distanceM: 'mismatch' });
        if (b.available !== availableLevels(setup.pxPerMm, b.distanceM, setup.screen.dpr)) throw invalid();
        const res = scoreAcuity(b.available, b.distanceM, b.series);
        if (!res) throw invalid();
        perEye('acuity', b.eye, { ...res, ms: b.ms ?? null }, b.series);
        break;
      }
      case 'near': {
        if (b.available !== availableLevels(setup.pxPerMm, NEAR_DISTANCE, setup.screen.dpr)) throw invalid();
        const res = scoreAcuity(b.available, NEAR_DISTANCE, b.series);
        if (!res) throw invalid();
        results.near = { ...res, ms: b.ms ?? null };
        trials.near = b.series;
        break;
      }
      case 'astig':
        perEye('astig', b.eye, { ...scoreAstig(b.answers[0], b.answers[1]), ms: b.ms ?? null }, b.answers);
        break;
      case 'duo':
        perEye('duo', b.eye, { corrected: b.corrected, uncorrected: b.uncorrected, ms: b.ms ?? null }, { corrected: b.corrected, uncorrected: b.uncorrected });
        break;
      case 'amsler':
        perEye('amsler', b.eye, { ...scoreAmsler(b.answers, b.zones), ms: b.ms ?? null }, { answers: b.answers, zones: b.zones });
        break;
      case 'contrast': {
        const res = scoreContrast(b.series);
        if (!res) throw invalid();
        results.contrast = { ...res, ms: b.ms ?? null };
        trials.contrast = b.series;
        break;
      }
      case 'color': {
        const res = scoreColor(b.series);
        if (!res) throw invalid();
        results.color = { ...res, ms: b.ms ?? null };
        trials.color = b.series;
        break;
      }
    }
    const [u] = await db.update(visionScreenings).set({ results, trials, updatedAt: new Date() }).where(eq(visionScreenings.id, row.id)).returning();
    return { screening: await visionView(db, u!, { hq: false }, tz) };
  });

  r.post('/api/centre/vision/:id/complete', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { row, active } = await own(actor, req.params.id);
    open(row);
    const [p] = await db.select().from(patients).where(eq(patients.id, row.patientId));
    const findings = visionFindings(row.results as VisionResults, ageOf(p!, todayIn(tz)));
    if (!findings.length) throw blocked('Do at least one test first', [{ code: 'vision_empty' }]);
    const outcome = outcomeOf(worstLevel(findings));
    const u = await db.transaction(async (tx) => {
      const [x] = await tx.update(visionScreenings).set({ status: 'completed', findings, outcome, completedAt: new Date(), updatedAt: new Date() }).where(eq(visionScreenings.id, row.id)).returning();
      await audit(tx, actor, { action: 'vision.completed', entityType: 'vision_screening', entityId: row.id, summary: `VISTATEST ${row.number} completed at ${active.name}: ${outcome}`, data: { outcome, trial: row.trial, tests: Object.keys(row.results) } });
      await chargeForTest(tx, actor, { kind: 'vision', testId: row.id, patientId: row.patientId, locationId: row.locationId });
      return x!;
    });
    return { screening: await visionView(db, u, { hq: false }, tz) };
  });

  r.post('/api/centre/vision/:id/abandon', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { row } = await own(actor, req.params.id);
    open(row);
    const u = await db.transaction(async (tx) => {
      const [x] = await tx.update(visionScreenings).set({ status: 'abandoned', updatedAt: new Date() }).where(eq(visionScreenings.id, row.id)).returning();
      await audit(tx, actor, { action: 'vision.abandoned', entityType: 'vision_screening', entityId: row.id });
      return x!;
    });
    return { screening: await visionView(db, u, { hq: false }, tz) };
  });

  // ---- Head office: clinical area

  r.get(
    '/api/hq/vision',
    { schema: { querystring: z.object({ outcome: z.enum([...VISION_OUTCOMES, 'all']).default('all'), locationId: uuid.optional() }) } },
    async (req) => {
      const actor = actorOf(req);
      requirePermission(actor, 'clinical.view');
      const conds: SQL[] = [clinicalCondition(actor), eq(visionScreenings.status, 'completed')];
      if (req.query.locationId) conds.push(eq(visionScreenings.locationId, req.query.locationId));
      const base = and(...conds);
      const where = req.query.outcome === 'all' ? base : and(base, eq(visionScreenings.outcome, req.query.outcome));
      const [rows, counts] = await Promise.all([
        db.select(listCols).from(visionScreenings).innerJoin(patients, eq(patients.id, visionScreenings.patientId)).innerJoin(locations, eq(locations.id, visionScreenings.locationId)).where(where).orderBy(desc(visionScreenings.completedAt)).limit(300),
        db.select({ outcome: visionScreenings.outcome, n: sql<number>`count(*)::int` }).from(visionScreenings).innerJoin(locations, eq(locations.id, visionScreenings.locationId)).where(base).groupBy(visionScreenings.outcome),
      ]);
      const approval = await visionApproval(db);
      const names = await userNames(db, [approval.approvedBy]);
      return {
        items: rows.map((x) => listItem(x.row, x.p, x.l)),
        counts: Object.fromEntries(VISION_OUTCOMES.map((o) => [o, counts.find((c) => c.outcome === o)?.n ?? 0])),
        approval: { approved: !!approval.approvedAt, approvedAt: approval.approvedAt, approvedByName: approval.approvedBy ? (names.get(approval.approvedBy) ?? null) : null },
      };
    },
  );

  r.get('/api/hq/vision/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    requirePermission(actor, 'clinical.view');
    const [row] = await db.select().from(visionScreenings).where(eq(visionScreenings.id, req.params.id));
    if (!row) throw notFound();
    await requireClinicalOn(db, actor, row.locationId);
    await audit(db, actor, { action: 'patient.record_viewed', entityType: 'vision_screening', entityId: row.id, summary: `VISTATEST ${row.number} opened by head office` });
    return { screening: await visionView(db, row, { hq: true }, tz) };
  });

  /** Approval for patient use: until then every VISTATEST is marked as trial. */
  r.put('/api/hq/vision/approval', { schema: { body: z.object({ approved: z.boolean() }) } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'clinical.manage');
    const value = req.body.approved ? { approvedAt: new Date().toISOString(), approvedBy: actor.userId } : { approvedAt: null, approvedBy: null };
    await db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: APPROVAL_KEY, value, updatedBy: actor.userId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actor.userId, updatedAt: new Date() } });
      await audit(tx, actor, { action: req.body.approved ? 'vision.approved' : 'vision.approval_revoked', entityType: 'settings', summary: req.body.approved ? 'VISTATEST approved for patient use' : 'VISTATEST approval withdrawn' });
    });
    return { approved: req.body.approved };
  });
}
