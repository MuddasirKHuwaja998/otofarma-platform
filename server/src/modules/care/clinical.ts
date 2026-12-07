import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { AUDIOTEST_FREQUENCIES, DEFAULT_PROTOCOL, levelCeilings } from '@oto/shared';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import { calibrationProfiles, screeningProtocols, screenings } from '../../db/schema.js';
import { requireGlobalPermission } from '../../lib/access.js';
import { badRequest, blocked, notFound } from '../../lib/errors.js';
import { assertLockVersion, audit, todayIn } from '../../lib/platform.js';
import { calibrationRef, calibrationUsable, parseProtocol, ReferenceLevels, userNames, uuid } from './common.js';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const CalibrationBody = z.object({
  name: z.string().trim().min(2).max(80),
  headphoneModel: z.string().trim().min(2).max(120),
  deviceNote: z.string().trim().max(300).nullish(),
  volumeInstruction: z.string().trim().max(300).nullish(),
  referenceDbfs: ReferenceLevels,
  maxLevel: z.number().int().min(20).max(90),
  validatedByName: z.string().trim().max(120).nullish(),
  validatedOn: day.nullish(),
  validUntil: day.nullish(),
  active: z.boolean().optional(),
});

/**
 * Head office's clinical settings: protocol versions (with the clinical approval that ends trial
 * mode) and validated headphone profiles. Network-wide, so they need an "all" assignment.
 */
export function registerClinicalRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  r.get('/api/hq/clinical', async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'clinical.manage');
    const [protocols, cals, usage] = await Promise.all([
      db.select().from(screeningProtocols).orderBy(desc(screeningProtocols.version)),
      db.select().from(calibrationProfiles).orderBy(desc(calibrationProfiles.active), asc(calibrationProfiles.name)),
      db.select({ protocolId: screenings.protocolId, n: sql<number>`count(*)::int` }).from(screenings).groupBy(screenings.protocolId),
    ]);
    const used = new Map(usage.map((u) => [u.protocolId, u.n]));
    const names = await userNames(db, [...protocols.flatMap((p) => [p.createdBy, p.approvedBy])]);
    const today = todayIn(config.TIME_ZONE);
    return {
      defaults: DEFAULT_PROTOCOL,
      protocols: protocols.map((p) => ({
        id: p.id,
        version: p.version,
        active: p.active,
        config: parseProtocol(p.config),
        notes: p.notes,
        approvedAt: p.approvedAt,
        approvedByName: p.approvedByName,
        approvedByUser: names.get(p.approvedBy ?? '') ?? null,
        createdByName: names.get(p.createdBy ?? '') ?? null,
        createdAt: p.createdAt,
        screenings: used.get(p.id) ?? 0,
      })),
      calibrations: cals.map((c) => {
        const ref = calibrationRef(c);
        return {
          id: c.id,
          name: c.name,
          headphoneModel: c.headphoneModel,
          deviceNote: c.deviceNote,
          volumeInstruction: c.volumeInstruction,
          referenceDbfs: ref.referenceDbfs,
          maxLevel: c.maxLevel,
          validatedByName: c.validatedByName,
          validatedOn: c.validatedOn,
          validUntil: c.validUntil,
          active: c.active,
          usable: calibrationUsable(c, today),
          ceilings: levelCeilings(DEFAULT_PROTOCOL, ref),
          lockVersion: c.lockVersion,
        };
      }),
    };
  });

  /** A new protocol version (not active, not approved). */
  r.post('/api/hq/clinical/protocols', { schema: { body: z.object({ config: z.record(z.string(), z.unknown()), notes: z.string().trim().max(1000).nullish() }) } }, async (req, reply) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'clinical.manage');
    const protocol = parseProtocol(req.body.config);
    const created = await db.transaction(async (tx) => {
      const [{ v } = { v: 0 }] = await tx.select({ v: sql<number>`coalesce(max(${screeningProtocols.version}), 0)::int` }).from(screeningProtocols);
      const [p] = await tx
        .insert(screeningProtocols)
        .values({ version: v + 1, config: protocol as unknown as Record<string, unknown>, notes: req.body.notes ?? null, createdBy: actor.userId })
        .returning();
      await audit(tx, actor, { action: 'clinical.protocol_created', entityType: 'screening_protocol', entityId: p!.id, summary: `Screening protocol version ${p!.version} drafted`, data: { config: protocol } });
      return p!;
    });
    reply.code(201);
    return { id: created.id, version: created.version };
  });

  /** Records the clinical team's approval of a protocol version (names who approved it). */
  r.post(
    '/api/hq/clinical/protocols/:id/approve',
    { schema: { params: z.object({ id: uuid }), body: z.object({ approvedByName: z.string().trim().min(3).max(160), confirm: z.literal(true) }) } },
    async (req) => {
      const actor = actorOf(req);
      requireGlobalPermission(actor, 'clinical.manage');
      const [p] = await db.select().from(screeningProtocols).where(eq(screeningProtocols.id, req.params.id));
      if (!p) throw notFound();
      if (p.approvedAt) throw blocked('This version is already approved', [{ code: 'already_approved' }]);
      await db.transaction(async (tx) => {
        await tx.update(screeningProtocols).set({ approvedAt: new Date(), approvedBy: actor.userId, approvedByName: req.body.approvedByName }).where(eq(screeningProtocols.id, p.id));
        await audit(tx, actor, { action: 'clinical.protocol_approved', entityType: 'screening_protocol', entityId: p.id, summary: `Screening protocol version ${p.version} approved for patient use by ${req.body.approvedByName}` });
      });
      return { ok: true };
    },
  );

  /** Makes a version the one facilities use from their next test. */
  r.post('/api/hq/clinical/protocols/:id/activate', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'clinical.manage');
    const [p] = await db.select().from(screeningProtocols).where(eq(screeningProtocols.id, req.params.id));
    if (!p) throw notFound();
    if (p.active) return { ok: true };
    await db.transaction(async (tx) => {
      await tx.update(screeningProtocols).set({ active: false }).where(eq(screeningProtocols.active, true));
      await tx.update(screeningProtocols).set({ active: true }).where(eq(screeningProtocols.id, p.id));
      await audit(tx, actor, { action: 'clinical.protocol_activated', entityType: 'screening_protocol', entityId: p.id, summary: `Screening protocol version ${p.version} is now in use${p.approvedAt ? '' : ' (trial mode: not yet approved)'}` });
    });
    return { ok: true };
  });

  r.post('/api/hq/clinical/calibrations', { schema: { body: CalibrationBody } }, async (req, reply) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'clinical.manage');
    const b = req.body;
    if (b.validatedOn && b.validUntil && b.validUntil < b.validatedOn) throw badRequest('The end date is before the validation date', { validUntil: 'before' });
    const created = await db.transaction(async (tx) => {
      const [c] = await tx
        .insert(calibrationProfiles)
        .values({
          name: b.name,
          headphoneModel: b.headphoneModel,
          deviceNote: b.deviceNote ?? null,
          volumeInstruction: b.volumeInstruction ?? null,
          referenceDbfs: Object.fromEntries(AUDIOTEST_FREQUENCIES.map((f) => [String(f), b.referenceDbfs[String(f)]!])),
          maxLevel: b.maxLevel,
          validatedByName: b.validatedByName ?? null,
          validatedOn: b.validatedOn ?? null,
          validUntil: b.validUntil ?? null,
          active: b.active ?? true,
          createdBy: actor.userId,
        })
        .returning();
      await audit(tx, actor, { action: 'clinical.calibration_created', entityType: 'calibration_profile', entityId: c!.id, summary: `Headphone profile "${c!.name}" added` });
      return c!;
    });
    reply.code(201);
    return { id: created.id };
  });

  r.patch('/api/hq/clinical/calibrations/:id', { schema: { params: z.object({ id: uuid }), body: CalibrationBody.partial().extend({ lockVersion: z.number().int() }) } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'clinical.manage');
    const [c] = await db.select().from(calibrationProfiles).where(eq(calibrationProfiles.id, req.params.id));
    if (!c) throw notFound();
    assertLockVersion(c.lockVersion, req.body.lockVersion);
    const { lockVersion: _lv, referenceDbfs, ...rest } = req.body;
    const set: Partial<typeof calibrationProfiles.$inferInsert> = {};
    for (const [k, v] of Object.entries(rest)) if (v !== undefined) (set as Record<string, unknown>)[k] = v;
    if (referenceDbfs) set.referenceDbfs = Object.fromEntries(AUDIOTEST_FREQUENCIES.map((f) => [String(f), referenceDbfs[String(f)]!]));
    await db.transaction(async (tx) => {
      const [u] = await tx
        .update(calibrationProfiles)
        .set({ ...set, updatedAt: new Date(), lockVersion: c.lockVersion + 1 })
        .where(and(eq(calibrationProfiles.id, c.id), eq(calibrationProfiles.lockVersion, c.lockVersion)))
        .returning();
      if (!u) assertLockVersion(c.lockVersion + 1, c.lockVersion);
      await audit(tx, actor, { action: 'clinical.calibration_updated', entityType: 'calibration_profile', entityId: c.id, summary: `Headphone profile "${c.name}" updated`, data: { fields: Object.keys(set) } });
    });
    return { ok: true };
  });
}
