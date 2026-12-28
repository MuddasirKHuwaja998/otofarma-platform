import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  patientMissing,
  AUDIOTEST_FREQUENCIES,
  DEFAULT_PROTOCOL,
  protocolIssues,
  type CalibrationRef,
  type ScreeningProtocol,
} from '@oto/shared';
import { z } from 'zod';
import type { Tx } from '../../db/client.js';
import { calibrationProfiles, locations, patients, screeningProtocols, users } from '../../db/schema.js';
import { canOnLocation, locationScopeCondition, type Actor } from '../../lib/access.js';
import { AppError, badRequest, forbidden, notFound } from '../../lib/errors.js';

export const uuid = z.string().uuid();

/** Next value of a numbering sequence. */
export async function nextSeq(tx: Tx, seq: 'patient_number_seq' | 'screening_number_seq' | 'tele_number_seq' | 'vision_number_seq' | 'checkup_number_seq' | 'commission_number_seq' | 'commission_payment_seq'): Promise<number> {
  const res = await tx.execute(sql`select nextval(${seq}) as n`);
  return Number((res.rows[0] as { n: string | number }).n);
}

export const patientCode = (n: number) => `PZ-${String(n).padStart(6, '0')}`;
export const screeningNumber = (n: number, year: string) => `AT-${year}-${String(n).padStart(5, '0')}`;
export const teleNumber = (n: number, year: string) => `TA-${year}-${String(n).padStart(5, '0')}`;
export const visionNumber = (n: number, year: string) => `VS-${year}-${String(n).padStart(5, '0')}`;
export const checkupNumber = (n: number, year: string) => `SC-${year}-${String(n).padStart(5, '0')}`;

/** A facility user must hold the permission in the shop they are working in. */
export function requireCentre(actor: Actor, loc: { id: string; regionId: string | null }, permission: 'patient.manage' | 'screening.run' | 'tele.request' | 'reservation.manage') {
  if (!canOnLocation(actor, loc, permission)) throw forbidden();
}

/** Head-office clinical access to the facilities the actor covers. */
export function clinicalCondition(actor: Actor, permission: 'clinical.view' | 'tele.manage' | 'clinical.manage' = 'clinical.view') {
  return locationScopeCondition(actor, permission, { id: locations.id, regionId: locations.regionId });
}

export async function requireClinicalOn(tx: Tx, actor: Actor, locationId: string, permission: 'clinical.view' | 'tele.manage' = 'clinical.view') {
  const [loc] = await tx.select({ id: locations.id, regionId: locations.regionId, name: locations.name }).from(locations).where(eq(locations.id, locationId));
  if (!loc || !canOnLocation(actor, loc, permission)) throw notFound();
  return loc;
}

// ---------------------------------------------------------------------------
// Protocol and calibration

const level = z.number().int().min(-10).max(90);
export const ProtocolConfig = z.object({
  method: z.enum(['threshold', 'screening']),
  frequencies: z.array(z.union([z.literal(500), z.literal(1000), z.literal(2000), z.literal(4000)])).min(1).max(4),
  ears: z.array(z.enum(['right', 'left'])).min(1).max(2),
  startLevel: level,
  minLevel: level,
  maxLevel: level,
  stepDown: z.number().int().min(1).max(20),
  stepUp: z.number().int().min(1).max(20),
  screeningLevel: level,
  passLimit: level,
  maxTrialsPerPoint: z.number().int().min(4).max(40),
  retest: z.boolean(),
  retestTolerance: z.number().int().min(0).max(30),
  catchRate: z.number().min(0).max(0.3),
  maxFalseResponses: z.number().int().min(0).max(20),
  toneMs: z.number().int().min(200).max(3000),
  pulsed: z.boolean(),
  responseWindowMs: z.number().int().min(500).max(4000),
  gapMinMs: z.number().int().min(500).max(8000),
  gapMaxMs: z.number().int().min(500).max(10000),
});

export function parseProtocol(raw: unknown): ScreeningProtocol {
  const parsed = ProtocolConfig.safeParse({ ...DEFAULT_PROTOCOL, ...(raw as object) });
  if (!parsed.success) throw badRequest('The protocol is not valid', { config: parsed.error.issues[0]?.message ?? 'invalid' });
  const p = parsed.data as ScreeningProtocol;
  const issues = protocolIssues(p);
  if (issues.length) throw badRequest('The protocol is not valid', Object.fromEntries(issues.map((i) => [i, 'invalid'])));
  return p;
}

export async function activeProtocol(tx: Tx) {
  const [row] = await tx.select().from(screeningProtocols).where(eq(screeningProtocols.active, true)).orderBy(desc(screeningProtocols.version)).limit(1);
  if (!row) throw notFound('No screening protocol is active');
  return { row, protocol: parseProtocol(row.config) };
}

export const ReferenceLevels = z.object(Object.fromEntries(AUDIOTEST_FREQUENCIES.map((f) => [String(f), z.number().min(-140).max(0)])) as Record<string, z.ZodNumber>);

export function calibrationRef(row: typeof calibrationProfiles.$inferSelect): CalibrationRef {
  const ref = {} as CalibrationRef['referenceDbfs'];
  for (const f of AUDIOTEST_FREQUENCIES) ref[f] = Number(row.referenceDbfs[String(f)]);
  return { referenceDbfs: ref, maxLevel: row.maxLevel };
}

/** A calibration profile is usable while it is active and its validation has not expired. */
export function calibrationUsable(row: typeof calibrationProfiles.$inferSelect, today: string): boolean {
  return row.active && (!row.validUntil || row.validUntil >= today);
}

export async function usableCalibrations(tx: Tx, today: string) {
  const rows = await tx.select().from(calibrationProfiles).where(eq(calibrationProfiles.active, true)).orderBy(asc(calibrationProfiles.name));
  return rows.filter((r) => calibrationUsable(r, today));
}

// ---------------------------------------------------------------------------
// Names for lists

export async function userNames(tx: Tx, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (!list.length) return new Map();
  const rows = await tx.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, list));
  return new Map(rows.map((r) => [r.id, r.name]));
}

export function patientBrief(p: typeof patients.$inferSelect) {
  return { id: p.id, code: p.code, firstName: p.firstName, lastName: p.lastName, phone: p.phone, age: p.age };
}

export async function patientInLocation(tx: Tx, patientId: string, locationId: string) {
  const [p] = await tx.select().from(patients).where(and(eq(patients.id, patientId), eq(patients.locationId, locationId)));
  if (!p) throw notFound();
  return p;
}

/**
 * Miko, December 2026: nothing goes further (tests, teleaudiology, contracts) until the patient's details are complete
 * and right (codice fiscale included) and the patient's form is signed, on the screen or on paper.
 */
export function requireReadyPatient(p: typeof patients.$inferSelect) {
  const missing = patientMissing(p);
  if (missing.length) throw new AppError(409, 'patient_not_ready', 'Complete the patient’s details and signature first', undefined, { patientId: p.id, missing });
}

/** The patient of this shop, ready for a test, a request or a contract. */
export async function readyPatientInLocation(tx: Tx, patientId: string, locationId: string) {
  const p = await patientInLocation(tx, patientId, locationId);
  requireReadyPatient(p);
  return p;
}
