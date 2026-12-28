import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { PATIENT_CONSENT_VERSION, SEXES, tidyName, ageOn, codiceFiscaleMatches, computeCodiceFiscale, isValidCodiceFiscale, nameKey, patientMissing, phoneDigits, signatureLooksReal, type Sex } from '@oto/shared';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import { checkups, locations, patientSignatures, patients, reservations, screenings, teleConsults, users, visionScreenings } from '../../db/schema.js';
import { canOnLocation } from '../../lib/access.js';
import { AppError, badRequest, notFound } from '../../lib/errors.js';
import { assertLockVersion, audit, sha256, todayIn } from '../../lib/platform.js';
import { readUpload } from '../reservations/routes.js';
import { detailsHash, renderPatientForm } from './formPdf.js';
import { birthPlaceByCode, placeLabel } from './places.js';
import { activeLocation } from '../supplies/centre.js';
import { nextSeq, patientCode, patientInLocation, requireCentre, userNames, uuid } from './common.js';

/** A patient's first or last name, tidied ("MARIO" or "mario" → "Mario", "d'angelo" → "D'Angelo"); careful spelling stays. */
const name = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .transform((v) => tidyName(v) || v);
const phone = z
  .string()
  .trim()
  .max(40)
  .refine((v) => phoneDigits(v).length >= 6, { message: 'Enter a phone number' });

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date of birth');
const placeCode = z.string().trim().toUpperCase().regex(/^[A-Z]\d{3}$/, 'Choose the place of birth from the list');
const taxCodeField = z.string().trim().toUpperCase().length(16, 'The codice fiscale has 16 characters');

export { SignatureInput } from './signature.js';
import { SignatureInput } from './signature.js';

/**
 * Registration (Miko, December 2026): the patient's full identity, with the codice fiscale worked out from it, the
 * consents, and the signature, drawn on the screen or given on paper (then the patient waits for the scan).
 */
const NewPatient = z.object({
  firstName: name,
  lastName: name,
  sex: z.enum(SEXES),
  birthDate: isoDate,
  birthPlaceCode: placeCode,
  taxCode: taxCodeField,
  phone,
  email: z.string().trim().email('Check the email').max(120).nullish().or(z.literal('')).transform((v) => (v ? v : null)),
  notes: z.string().trim().max(2000).nullish(),
  consent: z.object({ privacy: z.literal(true), health: z.literal(true) }),
  signature: z.discriminatedUnion('method', [z.object({ method: z.literal('screen'), strokes: SignatureInput }), z.object({ method: z.literal('paper') })]),
  /** Set after the operator has seen the possible duplicates and chosen to register anyway. */
  confirmNew: z.boolean().optional(),
});

// A field left out stays as it is (undefined); an empty one is cleared (null).
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v === undefined ? undefined : v ? v : null));

const PatientUpdate = z.object({
  lockVersion: z.number().int(),
  firstName: name.optional(),
  lastName: name.optional(),
  phone: phone.optional(),
  age: z.number().int().min(0).max(120).nullish(),
  notes: optText(2000),
  sex: z.enum(SEXES).optional(),
  birthDate: isoDate.optional(),
  birthPlaceCode: placeCode.optional(),
  taxCode: optText(16).refine((v) => !v || isValidCodiceFiscale(v), { message: 'Check the tax code' }),
  email: z.string().trim().email().max(120).nullish().or(z.literal('')).transform((v) => (v === undefined ? undefined : v ? v : null)),
  addressLine: optText(160),
  streetNumber: optText(20),
  town: optText(80),
  province: optText(2).transform((v) => (v ? v.toUpperCase() : v)),
  postcode: optText(10).refine((v) => !v || /^\d{5}$/.test(v), { message: 'The CAP has 5 digits' }),
});

/** Fields that identify the patient: changing one needs a new signature on the form. */
const IDENTITY_FIELDS = ['firstName', 'lastName', 'sex', 'birthDate', 'birthPlaceCode', 'taxCode'] as const;

/** The place must exist on the date of birth and the codice fiscale must be the one for these details. */
async function checkIdentity(d: { firstName: string; lastName: string; sex: Sex; birthDate: string; birthPlaceCode: string; taxCode: string }, today: string) {
  if (d.birthDate > today || d.birthDate < '1900-01-01') throw badRequest('Check the date of birth', { birthDate: 'Check the date of birth' });
  const place = await birthPlaceByCode(d.birthPlaceCode, d.birthDate);
  if (!place) throw badRequest('This place did not exist on that date of birth: choose it again from the list', { birthPlaceCode: 'Choose the place of birth again' });
  const details = { lastName: d.lastName, firstName: d.firstName, sex: d.sex, birthDate: d.birthDate, placeCode: d.birthPlaceCode };
  if (!codiceFiscaleMatches(d.taxCode, details)) {
    const expected = computeCodiceFiscale(details);
    throw new AppError(400, 'tax_code_mismatch', 'The codice fiscale does not match surname, name, sex, date and place of birth', { taxCode: 'Does not match the details' }, { expected });
  }
  return place;
}

/** Local date and time (YYYY-MM-DDTHH:MM) in the platform's time zone, for the printed form. */
function localIso(d: Date | null, timeZone: string): string | null {
  if (!d) return null;
  const s = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return s.replace(' ', 'T');
}

export function patientView(p: typeof patients.$inferSelect, today?: string) {
  const missing = patientMissing({ ...p, birthDate: p.birthDate, formSignedAt: p.formSignedAt });
  return {
    id: p.id,
    code: p.code,
    firstName: p.firstName,
    lastName: p.lastName,
    phone: p.phone,
    // From the date of birth when known (always current), else the age given at registration.
    age: p.birthDate && today ? ageOn(p.birthDate, today) : p.age,
    ageRecordedOn: p.ageRecordedOn,
    sex: p.sex,
    birthDate: p.birthDate,
    birthPlace: p.birthPlace,
    birthPlaceCode: p.birthPlaceCode,
    taxCode: p.taxCode,
    email: p.email,
    addressLine: p.addressLine,
    streetNumber: p.streetNumber,
    town: p.town,
    province: p.province,
    postcode: p.postcode,
    notes: p.notes,
    consent: { privacyAt: p.privacyAcceptedAt, healthAt: p.healthConsentAt, teleAt: p.teleConsentAt, version: p.consentVersion },
    form: { signedAt: p.formSignedAt, method: p.formSignMethod },
    missing,
    ready: missing.length === 0,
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
        age: p.birthDate ? ageOn(p.birthDate, todayIn(config.TIME_ZONE)) : p.age,
        healthConsent: !!p.healthConsentAt,
        ready: patientMissing(p).length === 0,
        missing: patientMissing(p),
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
    const today = todayIn(config.TIME_ZONE);
    const place = await checkIdentity(b, today);
    // The same codice fiscale in this shop is the same person, whatever the spelling of the name.
    const [sameCf] = await db.select().from(patients).where(and(eq(patients.locationId, active.id), eq(patients.taxCode, b.taxCode)));
    if (sameCf) throw new AppError(409, 'duplicate', 'This patient is already registered with this codice fiscale', undefined, { matches: [{ id: sameCf.id, code: sameCf.code, firstName: sameCf.firstName, lastName: sameCf.lastName, phone: sameCf.phone, age: sameCf.age, samePhone: false, sameTaxCode: true }], blocking: true });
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
          email: b.email,
          sex: b.sex,
          birthDate: b.birthDate,
          birthPlace: placeLabel(place),
          birthPlaceCode: place.code,
          taxCode: b.taxCode,
          age: ageOn(b.birthDate, today),
          ageRecordedOn: today,
          notes: b.notes ?? null,
          privacyAcceptedAt: now,
          healthConsentAt: now,
          consentVersion: PATIENT_CONSENT_VERSION,
          consentBy: actor.userId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await audit(tx, actor, { action: 'patient.created', entityType: 'patient', entityId: p!.id, summary: `Patient ${code} registered at ${active.name}`, data: { location: active.code, consentVersion: PATIENT_CONSENT_VERSION, signature: b.signature.method } });
      if (b.signature.method === 'screen') return signOnScreen(tx, actor, p!, b.signature.strokes);
      return p!;
    });
    reply.code(201);
    return { patient: patientView(created, today) };
  });

  r.get('/api/centre/patients/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'patient.manage');
    const p = await patientInLocation(db, req.params.id, active.id);
    const [sc, tc, rs, vs, cu] = await Promise.all([
      db.select().from(screenings).where(eq(screenings.patientId, p.id)).orderBy(desc(screenings.startedAt)),
      db.select().from(teleConsults).where(eq(teleConsults.patientId, p.id)).orderBy(desc(teleConsults.createdAt)),
      canOnLocation(actor, active, 'reservation.manage')
        ? db.select({ id: reservations.id, number: reservations.number, status: reservations.status, totalCents: reservations.totalCents, statusChangedAt: reservations.statusChangedAt }).from(reservations).where(eq(reservations.patientId, p.id)).orderBy(desc(reservations.createdAt))
        : Promise.resolve(null),
      canOnLocation(actor, active, 'screening.run')
        ? db.select({ id: visionScreenings.id, number: visionScreenings.number, status: visionScreenings.status, outcome: visionScreenings.outcome, trial: visionScreenings.trial, startedAt: visionScreenings.startedAt, completedAt: visionScreenings.completedAt }).from(visionScreenings).where(eq(visionScreenings.patientId, p.id)).orderBy(desc(visionScreenings.startedAt))
        : Promise.resolve(null),
      canOnLocation(actor, active, 'screening.run')
        ? db.select({ id: checkups.id, number: checkups.number, status: checkups.status, trial: checkups.trial, tests: checkups.tests, startedAt: checkups.startedAt, completedAt: checkups.completedAt }).from(checkups).where(eq(checkups.patientId, p.id)).orderBy(desc(checkups.startedAt))
        : Promise.resolve(null),
    ]);
    const names = await userNames(db, [...sc.map((s) => s.operatorId), p.createdBy, p.consentBy]);
    const [sig] = p.formSignatureId ? await db.select({ signedBy: patientSignatures.signedBy, method: patientSignatures.method, filename: patientSignatures.filename }).from(patientSignatures).where(eq(patientSignatures.id, p.formSignatureId)) : [];
    const signerNames = await userNames(db, [sig?.signedBy ?? null]);
    return {
      patient: {
        ...patientView(p, todayIn(config.TIME_ZONE)),
        createdByName: names.get(p.createdBy ?? '') ?? null,
        consentByName: names.get(p.consentBy ?? '') ?? null,
        formSignedByName: signerNames.get(sig?.signedBy ?? '') ?? null,
        formScan: sig?.method === 'paper' ? { filename: sig.filename, url: `/api/centre/patients/${p.id}/signed-form` } : null,
      },
      screenings: sc.map((s) => ({ id: s.id, number: s.number, status: s.status, outcome: s.outcome, trial: s.trial, mode: s.mode, startedAt: s.startedAt, completedAt: s.completedAt, operatorName: names.get(s.operatorId ?? '') ?? null })),
      consults: tc.map((c) => ({ id: c.id, number: c.number, status: c.status, kind: c.kind, scheduledAt: c.scheduledAt, preferredAt: c.preferredAt, createdAt: c.createdAt })),
      reservations: rs,
      vision: vs,
      checkups: cu ? cu.map((c) => ({ id: c.id, number: c.number, status: c.status, trial: c.trial, tests: c.tests.length, startedAt: c.startedAt, completedAt: c.completedAt })) : null,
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
    // Identity: once all of it is known, the codice fiscale must be the one for these details.
    const next = { firstName: b.firstName ?? p.firstName, lastName: b.lastName ?? p.lastName, sex: (b.sex ?? p.sex) as Sex | null, birthDate: b.birthDate ?? p.birthDate, birthPlaceCode: b.birthPlaceCode ?? p.birthPlaceCode, taxCode: (changes.taxCode as string | undefined) ?? p.taxCode };
    const identityChanged = IDENTITY_FIELDS.some((k) => b[k] !== undefined && String(b[k] ?? '').toUpperCase() !== String(p[k] ?? '').toUpperCase());
    if (identityChanged && next.sex && next.birthDate && next.birthPlaceCode && next.taxCode) {
      const place = await checkIdentity({ ...next, sex: next.sex, birthDate: next.birthDate, birthPlaceCode: next.birthPlaceCode, taxCode: next.taxCode }, todayIn(config.TIME_ZONE));
      changes.birthPlace = placeLabel(place);
      changes.birthPlaceCode = place.code;
    } else if (b.birthPlaceCode) {
      const place = await birthPlaceByCode(b.birthPlaceCode, next.birthDate ?? undefined);
      if (!place) throw badRequest('Choose the place of birth from the list', { birthPlaceCode: 'Choose the place of birth again' });
      changes.birthPlace = placeLabel(place);
    }
    if (b.birthDate) changes.age = ageOn(b.birthDate, todayIn(config.TIME_ZONE));
    // The signed form shows these details: after a change the patient signs again.
    if (identityChanged && p.formSignedAt && detailsHash({ ...next, consentVersion: p.consentVersion }) !== detailsHash({ ...p, consentVersion: p.consentVersion })) {
      changes.formSignedAt = null;
      changes.formSignMethod = null;
      changes.formSignatureId = null;
    }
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
      await audit(tx, actor, { action: 'patient.updated', entityType: 'patient', entityId: p.id, summary: `Patient ${p.code} updated`, data: { fields: Object.keys(changes).filter((k) => !['nameKey', 'phoneDigits', 'ageRecordedOn', 'formSignedAt', 'formSignMethod', 'formSignatureId'].includes(k)), signatureCleared: changes.formSignedAt === null } });
      return u!;
    });
    return { patient: patientView(updated, todayIn(config.TIME_ZONE)), signAgain: changes.formSignedAt === null };
  });

  // --- The patient's form: signature on the screen, PDF, paper backup ----------------------------------------------

  /** The patient signs on the tablet or phone screen. */
  r.post('/api/centre/patients/:id/signature', { schema: { params: z.object({ id: uuid }), body: z.object({ strokes: SignatureInput }) } }, async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'patient.manage');
    const p = await patientInLocation(db, req.params.id, active.id);
    const missing = patientMissing(p).filter((m) => m !== 'signature');
    if (missing.length) throw new AppError(409, 'patient_incomplete', 'Complete the patient’s details before the signature', undefined, { missing });
    const signed = await db.transaction((tx) => signOnScreen(tx, actor, p, req.body.strokes));
    return { patient: patientView(signed, todayIn(config.TIME_ZONE)) };
  });

  /** Backup: the form printed, signed by hand and scanned (PDF, JPG or PNG). */
  r.post('/api/centre/patients/:id/signed-form', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'patient.manage');
    const p = await patientInLocation(db, req.params.id, active.id);
    const missing = patientMissing(p).filter((m) => m !== 'signature');
    if (missing.length) throw new AppError(409, 'patient_incomplete', 'Complete the patient’s details before the signed form', undefined, { missing });
    const { buffer, mime, ext } = await readUpload(req);
    if (buffer.length > 15 * 1024 * 1024) throw badRequest('The file is larger than 15 MB');
    const signed = await db.transaction(async (tx) => {
      const [sig] = await tx
        .insert(patientSignatures)
        .values({ patientId: p.id, method: 'paper', content: buffer, mime, filename: `scheda-${p.code}-firmata.${ext}`, sizeBytes: buffer.length, sha256: sha256(buffer), detailsHash: detailsHash(p), consentVersion: p.consentVersion ?? PATIENT_CONSENT_VERSION, signedBy: actor.userId })
        .returning({ id: patientSignatures.id, signedAt: patientSignatures.signedAt });
      const [u] = await tx.update(patients).set({ formSignedAt: sig!.signedAt, formSignMethod: 'paper', formSignatureId: sig!.id, updatedAt: new Date(), updatedBy: actor.userId, lockVersion: p.lockVersion + 1 }).where(eq(patients.id, p.id)).returning();
      await audit(tx, actor, { action: 'patient.form_signed', entityType: 'patient', entityId: p.id, summary: `Signed form of ${p.code} uploaded (paper)`, data: { method: 'paper', sizeBytes: buffer.length } });
      return u!;
    });
    return { patient: patientView(signed, todayIn(config.TIME_ZONE)) };
  });

  /** The uploaded scan of the paper form. */
  r.get('/api/centre/patients/:id/signed-form', { schema: { params: z.object({ id: uuid }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'patient.manage');
    const p = await patientInLocation(db, req.params.id, active.id);
    const [sig] = p.formSignatureId ? await db.select().from(patientSignatures).where(and(eq(patientSignatures.id, p.formSignatureId), eq(patientSignatures.method, 'paper'))) : [];
    if (!sig?.content) throw notFound();
    await db.transaction((tx) => audit(tx, actor, { action: 'patient.form_downloaded', entityType: 'patient', entityId: p.id, data: { kind: 'scan' } }));
    reply.header('content-type', sig.mime ?? 'application/octet-stream').header('cache-control', 'no-store').header('content-disposition', `inline; filename="${sig.filename}"`);
    return reply.send(sig.content);
  });

  /** The form as a PDF: signed when signed on the screen, with an empty box to sign by hand otherwise. */
  r.get('/api/centre/patients/:id/form.pdf', { schema: { params: z.object({ id: uuid }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'patient.manage');
    const p = await patientInLocation(db, req.params.id, active.id);
    const [sig] = p.formSignatureId && p.formSignMethod === 'screen' ? await db.select().from(patientSignatures).where(eq(patientSignatures.id, p.formSignatureId)) : [];
    const [loc] = await db.select().from(locations).where(eq(locations.id, active.id));
    const signer = sig?.signedBy ? ((await db.select({ name: users.name }).from(users).where(eq(users.id, sig.signedBy)))[0]?.name ?? null) : null;
    const tz = config.TIME_ZONE;
    const address = [[p.addressLine, p.streetNumber].filter(Boolean).join(' '), [p.postcode, p.town, p.province ? `(${p.province})` : null].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    const pdf = await renderPatientForm({
      code: p.code,
      firstName: p.firstName,
      lastName: p.lastName,
      sex: p.sex,
      birthDate: p.birthDate,
      birthPlace: p.birthPlace,
      taxCode: p.taxCode,
      phone: p.phone,
      email: p.email,
      address: address || null,
      consent: { privacyAt: localIso(p.privacyAcceptedAt, tz), healthAt: localIso(p.healthConsentAt, tz), teleAt: localIso(p.teleConsentAt, tz), version: p.consentVersion },
      facility: { name: loc!.name, code: loc!.code, address: [loc!.addressLine, loc!.postcode, loc!.town].filter(Boolean).join(' '), phone: loc!.phone },
      signature: sig?.strokes ? { strokes: sig.strokes, signedAt: localIso(sig.signedAt, tz)!, signedBy: signer } : null,
      generatedAt: localIso(new Date(), tz)!,
      detailsHash: detailsHash(p),
    });
    await db.transaction((tx) => audit(tx, actor, { action: 'patient.form_downloaded', entityType: 'patient', entityId: p.id, data: { kind: 'pdf', signed: !!sig } }));
    reply.header('content-type', 'application/pdf').header('cache-control', 'no-store').header('content-disposition', `inline; filename="scheda-${p.code}${sig ? '-firmata' : ''}.pdf"`);
    return reply.send(pdf);
  });
}

/** Records a signature drawn on the screen and marks the patient's form as signed. */
async function signOnScreen(tx: Tx, actor: ReturnType<typeof actorOf>, p: typeof patients.$inferSelect, strokes: { width: number; height: number; strokes: [number, number][][] }) {
  // Coordinates rounded to one decimal: the drawing stays exact and the record small.
  const clean = { width: Math.round(strokes.width), height: Math.round(strokes.height), strokes: strokes.strokes.map((s) => s.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10] as [number, number])) };
  const [sig] = await tx
    .insert(patientSignatures)
    .values({ patientId: p.id, method: 'screen', strokes: clean, detailsHash: detailsHash(p), consentVersion: p.consentVersion ?? PATIENT_CONSENT_VERSION, signedBy: actor.userId })
    .returning({ id: patientSignatures.id, signedAt: patientSignatures.signedAt });
  const [u] = await tx.update(patients).set({ formSignedAt: sig!.signedAt, formSignMethod: 'screen', formSignatureId: sig!.id, updatedAt: new Date(), updatedBy: actor.userId, lockVersion: p.lockVersion + 1 }).where(eq(patients.id, p.id)).returning();
  await audit(tx, actor, { action: 'patient.form_signed', entityType: 'patient', entityId: p.id, summary: `Form of ${p.code} signed on the screen`, data: { method: 'screen' } });
  return u!;
}
