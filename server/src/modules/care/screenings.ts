import { and, desc, eq, gte, lt, sql, type SQL } from 'drizzle-orm';
import {
  SCREENING_OUTCOMES,
  interpret,
  levelCeilings,
  pointState,
  summarize,
  testPoints,
  type ScreeningConfig,
  type Trial,
} from '@oto/shared';
import { z } from 'zod';
import { chargeForTest } from '../telemed/charges.js';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import { calibrationProfiles, locations, patients, screeningProtocols, screenings } from '../../db/schema.js';
import { requirePermission } from '../../lib/access.js';
import { badRequest, blocked, notFound } from '../../lib/errors.js';
import { audit, todayIn } from '../../lib/platform.js';
import { activeLocation } from '../supplies/centre.js';
import {
  activeProtocol,
  calibrationRef,
  calibrationUsable,
  clinicalCondition,
  nextSeq,
  patientBrief,
  readyPatientInLocation,
  requireCentre,
  requireClinicalOn,
  screeningNumber,
  usableCalibrations,
  userNames,
  uuid,
} from './common.js';

const freq = z.union([z.literal(500), z.literal(1000), z.literal(2000), z.literal(4000)]);
const TrialBody = z.object({
  ear: z.enum(['right', 'left']),
  freq,
  phase: z.enum(['main', 'retest']),
  level: z.number().int().min(-10).max(90).nullable(),
  catch: z.boolean(),
  heard: z.boolean(),
});

const Checks = z.object({
  headphones: z.enum(['ok', 'skipped']),
  noise: z.object({
    status: z.enum(['quiet', 'moderate', 'noisy', 'not_measured']),
    levelDbfs: z.number().min(-160).max(10).nullish(),
  }),
  quietConfirmed: z.boolean(),
  volumeConfirmed: z.boolean(),
});

const Complete = z.object({
  trials: z.array(TrialBody).max(2000),
  extraPresses: z.number().int().min(0).max(500).default(0),
  checks: Checks,
});

/**
 * Replays the trials through the engine: every tone must be the one the protocol would have
 * presented next. A result that does not follow the protocol is refused.
 */
export function trialsFollowProtocol(cfg: ScreeningConfig, trials: Trial[]): boolean {
  const points = testPoints(cfg.protocol);
  for (let i = 0; i < trials.length; i++) {
    const t = trials[i]!;
    const before = trials.slice(0, i);
    const current = points.find((k) => !pointState(cfg, before, k).done);
    if (!current) return false; // nothing was left to test
    if (t.ear !== current.ear || t.freq !== current.freq || t.phase !== current.phase) return false;
    if (t.catch) {
      if (t.level !== null) return false;
      continue;
    }
    if (t.level === null || t.level !== pointState(cfg, before, current).next) return false;
  }
  return true;
}

type ScreeningRow = typeof screenings.$inferSelect;

/** The full screening as both the facility and head office see it. */
export async function screeningView(tx: Tx, s: ScreeningRow) {
  const [[patient], [loc], [proto]] = await Promise.all([
    tx.select().from(patients).where(eq(patients.id, s.patientId)),
    tx.select({ id: locations.id, code: locations.code, name: locations.name, town: locations.town, province: locations.province }).from(locations).where(eq(locations.id, s.locationId)),
    s.protocolId ? tx.select().from(screeningProtocols).where(eq(screeningProtocols.id, s.protocolId)) : Promise.resolve([]),
  ]);
  const names = await userNames(tx, [s.operatorId]);
  return {
    id: s.id,
    number: s.number,
    status: s.status,
    outcome: s.outcome,
    mode: s.mode,
    trial: s.trial,
    config: s.config,
    calibration: s.calibration,
    checks: s.checks,
    summary: s.summary,
    interpretation: s.interpretation,
    repeatOf: s.repeatOf,
    startedAt: s.startedAt,
    completedAt: s.completedAt,
    operatorName: names.get(s.operatorId ?? '') ?? null,
    protocol: proto ? { version: proto.version, approvedAt: proto.approvedAt, approvedByName: proto.approvedByName } : null,
    patient: patient ? { ...patientBrief(patient), teleConsent: !!patient.teleConsentAt } : null,
    location: loc ?? null,
  };
}

export function registerScreeningRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  /** What the facility needs before a test: the active protocol, its approval and the usable headphone profiles. */
  r.get('/api/centre/audiotest/setup', async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'screening.run');
    const { row, protocol } = await activeProtocol(db);
    const cals = await usableCalibrations(db, todayIn(config.TIME_ZONE));
    return {
      protocol: { id: row.id, version: row.version, approved: !!row.approvedAt, approvedAt: row.approvedAt, approvedByName: row.approvedByName, config: protocol },
      calibrations: cals.map((c) => ({ id: c.id, name: c.name, headphoneModel: c.headphoneModel, deviceNote: c.deviceNote, volumeInstruction: c.volumeInstruction, validUntil: c.validUntil })),
    };
  });

  r.post(
    '/api/centre/screenings',
    { schema: { body: z.object({ patientId: uuid, calibrationId: uuid.nullable(), repeatOf: uuid.nullish() }) } },
    async (req, reply) => {
      const actor = actorOf(req);
      const { active } = await activeLocation(db, actor);
      requireCentre(actor, active, 'screening.run');
      if (active.status === 'suspended' || active.status === 'closed') throw blocked('This facility is not active', [{ code: 'location_inactive' }]);
      const patient = await readyPatientInLocation(db, req.body.patientId, active.id);
      if (!patient.healthConsentAt) throw blocked('The patient has not given consent yet', [{ code: 'consent_missing' }]);
      const { row, protocol } = await activeProtocol(db);
      let cal: typeof calibrationProfiles.$inferSelect | undefined;
      if (req.body.calibrationId) {
        [cal] = await db.select().from(calibrationProfiles).where(eq(calibrationProfiles.id, req.body.calibrationId));
        if (!cal || !calibrationUsable(cal, todayIn(config.TIME_ZONE))) throw badRequest('This headphone profile cannot be used', { calibrationId: 'unusable' });
      }
      if (req.body.repeatOf) {
        const [prev] = await db.select({ id: screenings.id }).from(screenings).where(and(eq(screenings.id, req.body.repeatOf), eq(screenings.patientId, patient.id)));
        if (!prev) throw notFound();
      }
      const ref = cal ? calibrationRef(cal) : null;
      const cfg: ScreeningConfig = { protocol, ceilings: levelCeilings(protocol, ref) };
      const created = await db.transaction(async (tx) => {
        const number = screeningNumber(await nextSeq(tx, 'screening_number_seq'), todayIn(config.TIME_ZONE).slice(0, 4));
        const [s] = await tx
          .insert(screenings)
          .values({
            number,
            patientId: patient.id,
            locationId: active.id,
            operatorId: actor.userId,
            protocolId: row.id,
            config: cfg as unknown as Record<string, unknown>,
            calibrationId: cal?.id ?? null,
            calibration: cal ? { name: cal.name, headphoneModel: cal.headphoneModel, volumeInstruction: cal.volumeInstruction, referenceDbfs: ref!.referenceDbfs, maxLevel: cal.maxLevel, validatedByName: cal.validatedByName, validUntil: cal.validUntil } : null,
            mode: cal ? 'calibrated' : 'uncalibrated',
            trial: !row.approvedAt,
            repeatOf: req.body.repeatOf ?? null,
          })
          .returning();
        await audit(tx, actor, { action: 'screening.started', entityType: 'screening', entityId: s!.id, summary: `AUDIOTEST ${number} started for ${patient.code}`, data: { mode: s!.mode, trial: s!.trial, protocol: row.version } });
        return s!;
      });
      reply.code(201);
      return { screening: await screeningView(db, created) };
    },
  );

  const own = async (actor: ReturnType<typeof actorOf>, id: string) => {
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'screening.run');
    const [s] = await db.select().from(screenings).where(and(eq(screenings.id, id), eq(screenings.locationId, active.id)));
    if (!s) throw notFound();
    return s;
  };

  r.get('/api/centre/screenings/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const s = await own(actorOf(req), req.params.id);
    return { screening: await screeningView(db, s) };
  });

  r.get(
    '/api/centre/screenings',
    { schema: { querystring: z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) }) } },
    async (req) => {
      const actor = actorOf(req);
      const { active } = await activeLocation(db, actor);
      requireCentre(actor, active, 'screening.run');
      const rows = await db
        .select({ s: screenings, p: patients })
        .from(screenings)
        .innerJoin(patients, eq(patients.id, screenings.patientId))
        .where(and(eq(screenings.locationId, active.id), sql`${screenings.status} <> 'abandoned'`))
        .orderBy(desc(screenings.startedAt))
        .limit(req.query.limit);
      return {
        items: rows.map(({ s, p }) => ({ id: s.id, number: s.number, status: s.status, outcome: s.outcome, trial: s.trial, mode: s.mode, startedAt: s.startedAt, completedAt: s.completedAt, patient: patientBrief(p) })),
      };
    },
  );

  r.post('/api/centre/screenings/:id/complete', { schema: { params: z.object({ id: uuid }), body: Complete } }, async (req) => {
    const actor = actorOf(req);
    const s = await own(actor, req.params.id);
    if (s.status !== 'in_progress') throw blocked('This screening is already closed', [{ code: 'screening_closed' }]);
    const cfg = s.config as unknown as ScreeningConfig;
    const trials = req.body.trials as Trial[];
    if (!trialsFollowProtocol(cfg, trials)) throw badRequest('The recorded answers do not match the protocol', { trials: 'invalid' });
    const summary = summarize(cfg, trials, req.body.extraPresses);
    const interpretation = interpret(summary, cfg.protocol);
    const updated = await db.transaction(async (tx) => {
      const [u] = await tx
        .update(screenings)
        .set({
          status: 'completed',
          trials,
          checks: { ...req.body.checks, extraPresses: req.body.extraPresses },
          summary: summary as unknown as Record<string, unknown>,
          interpretation: interpretation as unknown as Record<string, unknown>,
          outcome: interpretation.outcome,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(screenings.id, s.id), eq(screenings.status, 'in_progress')))
        .returning();
      if (!u) throw blocked('This screening is already closed', [{ code: 'screening_closed' }]);
      await audit(tx, actor, { action: 'screening.completed', entityType: 'screening', entityId: s.id, summary: `AUDIOTEST ${s.number} completed: ${interpretation.outcome}`, data: { outcome: interpretation.outcome, trials: trials.length } });
      await chargeForTest(tx, actor, { kind: 'hearing', testId: s.id, patientId: s.patientId, locationId: s.locationId });
      return u;
    });
    return { screening: await screeningView(db, updated) };
  });

  r.post('/api/centre/screenings/:id/abandon', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const s = await own(actor, req.params.id);
    if (s.status !== 'in_progress') return { ok: true };
    await db.transaction(async (tx) => {
      await tx.update(screenings).set({ status: 'abandoned', updatedAt: new Date() }).where(eq(screenings.id, s.id));
      await audit(tx, actor, { action: 'screening.abandoned', entityType: 'screening', entityId: s.id, summary: `AUDIOTEST ${s.number} stopped before the end` });
    });
    return { ok: true };
  });

  // -------------------------------------------------------------------------
  // Head office: every facility's screenings

  const HqList = z.object({
    locationId: uuid.optional(),
    outcome: z.enum(SCREENING_OUTCOMES).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
  });

  r.get('/api/hq/screenings', { schema: { querystring: HqList } }, async (req) => {
    const actor = actorOf(req);
    requirePermission(actor, 'clinical.view');
    const q = req.query;
    const conds: SQL[] = [clinicalCondition(actor), eq(screenings.status, 'completed')];
    if (q.locationId) conds.push(eq(screenings.locationId, q.locationId));
    if (q.from) conds.push(gte(screenings.completedAt, new Date(`${q.from}T00:00:00Z`)));
    if (q.to) conds.push(lt(screenings.completedAt, new Date(new Date(`${q.to}T00:00:00Z`).getTime() + 86400_000)));
    const base = and(...conds);
    const [rows, stats, byLocation] = await Promise.all([
      db
        .select({ s: screenings, p: patients, l: { id: locations.id, name: locations.name, code: locations.code, town: locations.town } })
        .from(screenings)
        .innerJoin(patients, eq(patients.id, screenings.patientId))
        .innerJoin(locations, eq(locations.id, screenings.locationId))
        .where(q.outcome ? and(base, eq(screenings.outcome, q.outcome)) : base)
        .orderBy(desc(screenings.completedAt))
        .limit(q.limit),
      db
        .select({ outcome: screenings.outcome, trial: screenings.trial, n: sql<number>`count(*)::int` })
        .from(screenings)
        .innerJoin(locations, eq(locations.id, screenings.locationId))
        .where(base)
        .groupBy(screenings.outcome, screenings.trial),
      db
        .select({ id: locations.id, name: locations.name, code: locations.code, n: sql<number>`count(*)::int`, refer: sql<number>`count(*) filter (where ${screenings.outcome} = 'refer')::int` })
        .from(screenings)
        .innerJoin(locations, eq(locations.id, screenings.locationId))
        .where(base)
        .groupBy(locations.id, locations.name, locations.code)
        .orderBy(desc(sql`count(*)`)),
    ]);
    const totals = { total: 0, pass: 0, refer: 0, incomplete: 0, unreliable: 0, trial: 0 };
    for (const s of stats) {
      totals.total += s.n;
      if (s.outcome && s.outcome in totals) totals[s.outcome as keyof typeof totals] += s.n;
      if (s.trial) totals.trial += s.n;
    }
    return {
      totals,
      byLocation,
      items: rows.map(({ s, p, l }) => ({ id: s.id, number: s.number, outcome: s.outcome, trial: s.trial, mode: s.mode, completedAt: s.completedAt, patient: patientBrief(p), location: l })),
    };
  });

  r.get('/api/hq/screenings/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const [s] = await db.select().from(screenings).where(eq(screenings.id, req.params.id));
    if (!s) throw notFound();
    await requireClinicalOn(db, actor, s.locationId);
    await audit(db, actor, { action: 'patient.record_viewed', entityType: 'screening', entityId: s.id, summary: `AUDIOTEST ${s.number} opened by head office` });
    return { screening: await screeningView(db, s) };
  });
}

/** Counts for a facility's dashboard. */
export async function screeningCounts(tx: Tx, locationId: string, monthStart: Date) {
  const [row] = await tx
    .select({
      total: sql<number>`count(*)::int`,
      month: sql<number>`count(*) filter (where ${screenings.completedAt} >= ${monthStart})::int`,
      refer: sql<number>`count(*) filter (where ${screenings.outcome} = 'refer')::int`,
    })
    .from(screenings)
    .where(and(eq(screenings.locationId, locationId), eq(screenings.status, 'completed')));
  return row ?? { total: 0, month: 0, refer: 0 };
}

