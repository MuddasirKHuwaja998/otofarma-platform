import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { PATIENT_CONSENT_VERSION, isValidCodiceFiscale, nameKey, phoneDigits } from '@oto/shared';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import { patients, reservations, screenings, teleConsults, visionScreenings } from '../../db/schema.js';
import { canOnLocation } from '../../lib/access.js';
import { AppError, badRequest } from '../../lib/errors.js';
import { assertLockVersion, audit, todayIn } from '../../lib/platform.js';
import { activeLocation } from '../supplies/centre.js';
import { nextSeq, patientCode, patientInLocation, requireCentre, userNames, uuid } from './common.js';

const name = z.string().trim().min(1).max(80);
const phone = z
  .string()
  .trim()
  .max(40)
  .refine((v) => phoneDigits(v).length >= 6, { message: 'Enter a phone number' });

const NewPatient = z.object({
  firstName: name,
  lastName: name,
  phone,
  age: z.number().int().min(0).max(120),
  notes: z.string().trim().max(2000).nullish(),
  consent: z.object({ privacy: z.literal(true), health: z.literal(true) }),
  /** Set after the operator has seen the possible duplicates and chosen to register anyway. */
  confirmNew: z.boolean().optional(),
});

const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));

const PatientUpdate = z.object({
  lockVersion: z.number().int(),
  firstName: name.optional(),
  lastName: name.optional(),
  phone: phone.optional(),
  age: z.number().int().min(0).max(120).nullish(),
  notes: optText(2000),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  birthPlace: optText(80),
  taxCode: optText(16).refine((v) => !v || isValidCodiceFiscale(v), { message: 'Check the tax code' }),
  email: z.string().trim().email().max(120).nullish().or(z.literal('')).transform((v) => (v ? v : null)),
  addressLine: optText(160),
  streetNumber: optText(20),
  town: optText(80),
  province: optText(2).transform((v) => (v ? v.toUpperCase() : v)),
  postcode: optText(10),
});

export function patientView(p: typeof patients.$inferSelect) {
  return {
    id: p.id,
    code: p.code,
    firstName: p.firstName,
    lastName: p.lastName,
    phone: p.phone,
    age: p.age,
    ageRecordedOn: p.ageRecordedOn,
    birthDate: p.birthDate,
    birthPlace: p.birthPlace,
    taxCode: p.taxCode,
    email: p.email,
    addressLine: p.addressLine,
    streetNumber: p.streetNumber,
    town: p.town,
    province: p.province,
    postcode: p.postcode,
    notes: p.notes,
    consent: { privacyAt: p.privacyAcceptedAt, healthAt: p.healthConsentAt, teleAt: p.teleConsentAt, version: p.consentVersion },
    lockVersion: p.lockVersion,
    createdAt: p.createdAt,
  };
}

/** Patients of the same facility who may be the same person: same phone, or same first and last name. */
async function possibleDuplicates(db: AppContext['db'], locationId: string, first: string, last: string, ph: string) {
  const key = nameKey(`${first} ${last}`);
  const digits = phoneDigits(ph);
  const rows = await db
    .select()
    .from(patients)
    .where(and(eq(patients.locationId, locationId), or(eq(patients.nameKey, key), digits ? eq(patients.phoneDigits, digits) : sql`false`)))
    .limit(5);
  return rows.map((p) => ({ id: p.id, code: p.code, firstName: p.firstName, lastName: p.lastName, phone: p.phone, age: p.age, samePhone: !!digits && p.phoneDigits === digits }));
}

export function registerPatientRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  /** Search the facility's patients by name, code or phone. Empty search lists the most recent. */
  r.get('/api/centre/patients', { schema: { querystring: z.object({ q: z.string().max(80).optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }) } }, async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'patient.manage');
    const q = (req.query.q ?? '').trim();
    const conds = [eq(patients.locationId, active.id)];
    if (q) {
      const key = nameKey(q);
      const digits = phoneDigits(q);
      const parts = [ilike(patients.code, `%${q.replace(/[%_]/g, '')}%`)];
      if (key) parts.push(ilike(patients.nameKey, `%${key}%`));
      // "Rossi Mario" finds "Mario Rossi" too.
      if (key.includes(' ')) parts.push(ilike(patients.nameKey, `%${key.split(' ').reverse().join(' ')}%`));
      if (digits.length >= 3) parts.push(ilike(patients.phoneDigits, `%${digits}%`));
      conds.push(or(...parts)!);
    }
    const rows = await db.select().from(patients).where(and(...conds)).orderBy(desc(patients.updatedAt)).limit(req.query.limit);
    const ids = rows.map((p) => p.id);
    const last = ids.length
      ? await db
          .select({ patientId: screenings.patientId, at: sql<Date>`max(${screenings.completedAt})`, n: sql<number>`count(*)::int` })
          .from(screenings)
          .where(and(inArray(screenings.patientId, ids), eq(screenings.status, 'completed')))
          .groupBy(screenings.patientId)
      : [];
    const byPatient = new Map(last.map((l) => [l.patientId, l]));
    return {
      items: rows.map((p) => ({
        id: p.id,
        code: p.code,
        firstName: p.firstName,
        lastName: p.lastName,
        phone: p.phone,
        age: p.age,
        healthConsent: !!p.healthConsentAt,
        lastScreeningAt: byPatient.get(p.id)?.at ?? null,
        screenings: byPatient.get(p.id)?.n ?? 0,
        createdAt: p.createdAt,
      })),
    };
  });

  /** Possible duplicates while the operator types (no record is created). */
  r.post('/api/centre/patients/check', { schema: { body: z.object({ firstName: z.string().max(80).default(''), lastName: z.string().max(80).default(''), phone: z.string().max(40).default('') }) } }, async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'patient.manage');
    const { firstName, lastName, phone: ph } = req.body;
    if ((!firstName.trim() || !lastName.trim()) && phoneDigits(ph).length < 6) return { matches: [] };
    return { matches: await possibleDuplicates(db, active.id, firstName, lastName, ph) };
  });

  r.post('/api/centre/patients', { schema: { body: NewPatient } }, async (req, reply) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'patient.manage');
    const b = req.body;
    if (!b.confirmNew) {
      const matches = await possibleDuplicates(db, active.id, b.firstName, b.lastName, b.phone);
      if (matches.length) throw new AppError(409, 'duplicate', 'This patient may already be registered', undefined, { matches });
    }
    const now = new Date();
    const created = await db.transaction(async (tx) => {
      const code = patientCode(await nextSeq(tx, 'patient_number_seq'));
      const [p] = await tx
        .insert(patients)
        .values({
          code,
          locationId: active.id,
          firstName: b.firstName,
          lastName: b.lastName,
          nameKey: nameKey(`${b.firstName} ${b.lastName}`),
          phone: b.phone,
          phoneDigits: phoneDigits(b.phone),
          age: b.age,
          ageRecordedOn: todayIn(config.TIME_ZONE, now),
          notes: b.notes ?? null,
          privacyAcceptedAt: now,
          healthConsentAt: now,
          consentVersion: PATIENT_CONSENT_VERSION,
          consentBy: actor.userId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await audit(tx, actor, { action: 'patient.created', entityType: 'patient', entityId: p!.id, summary: `Patient ${code} registered at ${active.name}`, data: { location: active.code, consentVersion: PATIENT_CONSENT_VERSION } });
      return p!;
    });
    reply.code(201);
    return { patient: patientView(created) };
  });

  r.get('/api/centre/patients/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'patient.manage');
    const p = await patientInLocation(db, req.params.id, active.id);
    const [sc, tc, rs, vs] = await Promise.all([
      db.select().from(screenings).where(eq(screenings.patientId, p.id)).orderBy(desc(screenings.startedAt)),
      db.select().from(teleConsults).where(eq(teleConsults.patientId, p.id)).orderBy(desc(teleConsults.createdAt)),
      canOnLocation(actor, active, 'reservation.manage')
        ? db.select({ id: reservations.id, number: reservations.number, status: reservations.status, totalCents: reservations.totalCents, statusChangedAt: reservations.statusChangedAt }).from(reservations).where(eq(reservations.patientId, p.id)).orderBy(desc(reservations.createdAt))
        : Promise.resolve(null),
      canOnLocation(actor, active, 'screening.run')
        ? db.select({ id: visionScreenings.id, number: visionScreenings.number, status: visionScreenings.status, outcome: visionScreenings.outcome, trial: visionScreenings.trial, startedAt: visionScreenings.startedAt, completedAt: visionScreenings.completedAt }).from(visionScreenings).where(eq(visionScreenings.patientId, p.id)).orderBy(desc(visionScreenings.startedAt))
        : Promise.resolve(null),
    ]);
    const names = await userNames(db, [...sc.map((s) => s.operatorId), p.createdBy, p.consentBy]);
    return {
      patient: { ...patientView(p), createdByName: names.get(p.createdBy ?? '') ?? null, consentByName: names.get(p.consentBy ?? '') ?? null },
      screenings: sc.map((s) => ({ id: s.id, number: s.number, status: s.status, outcome: s.outcome, trial: s.trial, mode: s.mode, startedAt: s.startedAt, completedAt: s.completedAt, operatorName: names.get(s.operatorId ?? '') ?? null })),
      consults: tc.map((c) => ({ id: c.id, number: c.number, status: c.status, kind: c.kind, scheduledAt: c.scheduledAt, preferredAt: c.preferredAt, createdAt: c.createdAt })),
      reservations: rs,
      vision: vs,
    };
  });

  r.patch('/api/centre/patients/:id', { schema: { params: z.object({ id: uuid }), body: PatientUpdate } }, async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'patient.manage');
    const p = await patientInLocation(db, req.params.id, active.id);
    assertLockVersion(p.lockVersion, req.body.lockVersion);
    const { lockVersion: _lv, ...b } = req.body;
    const changes: Partial<typeof patients.$inferInsert> = {};
    for (const [k, v] of Object.entries(b)) if (v !== undefined) (changes as Record<string, unknown>)[k] = v;
    if (b.taxCode) changes.taxCode = b.taxCode.toUpperCase();
    if (b.firstName || b.lastName) changes.nameKey = nameKey(`${b.firstName ?? p.firstName} ${b.lastName ?? p.lastName}`);
    if (b.phone) changes.phoneDigits = phoneDigits(b.phone);
    if (b.age !== undefined && b.age !== p.age) changes.ageRecordedOn = todayIn(config.TIME_ZONE);
    if (!Object.keys(changes).length) throw badRequest('Nothing to change');
    const updated = await db.transaction(async (tx) => {
      const [u] = await tx
        .update(patients)
        .set({ ...changes, updatedBy: actor.userId, updatedAt: new Date(), lockVersion: p.lockVersion + 1 })
        .where(and(eq(patients.id, p.id), eq(patients.lockVersion, p.lockVersion)))
        .returning();
      if (!u) assertLockVersion(p.lockVersion + 1, p.lockVersion);
      await audit(tx, actor, { action: 'patient.updated', entityType: 'patient', entityId: p.id, summary: `Patient ${p.code} updated`, data: { fields: Object.keys(changes).filter((k) => !['nameKey', 'phoneDigits', 'ageRecordedOn'].includes(k)) } });
      return u!;
    });
    return { patient: patientView(updated) };
  });
}
