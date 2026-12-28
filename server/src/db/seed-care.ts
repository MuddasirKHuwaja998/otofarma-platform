import { eq, sql } from 'drizzle-orm';
import {
  DEFAULT_PROTOCOL,
  PATIENT_CONSENT_VERSION,
  interpret,
  levelCeilings,
  locationCode,
  nameKey,
  nextStimulus,
  phoneDigits,
  summarize,
  type AudioFrequency,
  type Ear,
  type ScreeningConfig,
  type Trial,
} from '@oto/shared';
import type { Tx } from './client.js';
import { assignments, locations, patients, screeningProtocols, screenings, teleConsults, users } from './schema.js';
import { seedReservationDemo } from './seed-reservations.js';
import { demoIdentity, demoSex, demoSign } from './seed-identity.js';
import { seedCommissionDemo } from './seed-commissions.js';
import { seedVisionDemo } from './seed-vision.js';
import { seedAgendaDemo, seedCheckupDemo } from './seed-checkups.js';

type Truth = Record<Ear, Record<AudioFrequency, number>>;

/** A whole test answered by a steady simulated listener (the demo's results come from the real engine). */
function play(cfg: ScreeningConfig, truth: Truth): Trial[] {
  const trials: Trial[] = [];
  let i = 0;
  for (;;) {
    const s = nextStimulus(cfg, trials, () => ((i++ % 9) === 4 ? 0.01 : 0.99));
    if (!s) return trials;
    trials.push({ ...s, heard: !s.catch && s.level !== null && s.level >= truth[s.ear][s.freq] });
  }
}

const seqNext = async (tx: Tx, seq: string) => Number(((await tx.execute(sql`select nextval(${seq}) as n`)).rows[0] as { n: string }).n);

/**
 * Demo data for Phase 2: one affiliated facility with its manager, a head-office clinical lead,
 * fictional patients, AUDIOTEST results and teleaudiology consultations at every status.
 */
export async function seedFacilityDemo(
  tx: Tx,
  opts: { passwordHash: string; regionId: string; miko: string; tz: string; day: (n: number) => string; at: (n: number, hour?: number) => Date },
) {
  const { day, at } = opts;
  const code = locationCode(await seqNext(tx, 'location_code_seq'));
  const [shop] = await tx
    .insert(locations)
    .values({ code, name: 'Farmacia San Gennaro', type: 'pharmacy', status: 'active', addressLine: 'Via Toledo 210', town: 'Napoli', postcode: '80134', province: 'NA', regionId: opts.regionId, phone: '+39 081 555 0170', email: 'sangennaro@example.test', managerName: 'Anna Ferraro', statusChangedAt: at(-60) })
    .returning();

  const person = async (key: string, name: string, role: string, scopeKind: string, scopeId: string | null) => {
    const [u] = await tx.insert(users).values({ email: `${key}@demo.otofarma.test`, name, passwordHash: opts.passwordHash, locale: 'it' }).returning();
    await tx.insert(assignments).values({ userId: u!.id, role, scopeKind, scopeId, validFrom: day(-90) });
    return u!.id;
  };
  const anna = await person('anna', 'Anna Ferraro', 'centre_manager', 'location', shop!.id);
  const valeria = await person('valeria', 'Dott.ssa Valeria Conte', 'hq_clinical', 'all', null);
  const federica = await person('federica', 'Federica Leone', 'hq_contracts', 'all', null);
  const lorenzo = await person('lorenzo', 'Lorenzo Marino', 'hq_finance', 'all', null);

  const [proto] = await tx.select().from(screeningProtocols).where(eq(screeningProtocols.active, true));
  const cfg: ScreeningConfig = { protocol: DEFAULT_PROTOCOL, ceilings: levelCeilings(DEFAULT_PROTOCOL, null) };
  const year = day(0).slice(0, 4);

  const patient = async (first: string, last: string, phone: string, age: number, daysAgo: number) => {
    const n = await seqNext(tx, 'patient_number_seq');
    const [p] = await tx
      .insert(patients)
      .values({
        code: `PZ-${String(n).padStart(6, '0')}`,
        locationId: shop!.id,
        firstName: first,
        lastName: last,
        nameKey: nameKey(`${first} ${last}`),
        phone,
        phoneDigits: phoneDigits(phone),
        age,
        ageRecordedOn: day(-daysAgo),
        // Complete identity with its codice fiscale (Miko, December 2026), born in a comune of the Naples area.
        ...demoIdentity(first, last, `${Number(day(-daysAgo).slice(0, 4)) - age - 1}-${String((n % 12) + 1).padStart(2, '0')}-${String((n * 7) % 27 + 1).padStart(2, '0')}`, demoSex(first), n),
        privacyAcceptedAt: at(-daysAgo, 9),
        healthConsentAt: at(-daysAgo, 9),
        consentVersion: PATIENT_CONSENT_VERSION,
        consentBy: anna,
        createdBy: anna,
        updatedBy: anna,
        createdAt: at(-daysAgo, 9),
        updatedAt: at(-daysAgo, 9),
      })
      .returning();
    return demoSign(tx, p!, anna, at(-daysAgo, 9));
  };
  const screen = async (p: typeof patients.$inferSelect, truth: Truth, daysAgo: number) => {
    const trials = play(cfg, truth);
    const summary = summarize(cfg, trials);
    const interpretation = interpret(summary, cfg.protocol);
    const n = await seqNext(tx, 'screening_number_seq');
    const [s] = await tx
      .insert(screenings)
      .values({
        number: `AT-${year}-${String(n).padStart(5, '0')}`,
        patientId: p.id,
        locationId: shop!.id,
        operatorId: anna,
        protocolId: proto?.id ?? null,
        config: cfg as unknown as Record<string, unknown>,
        mode: 'uncalibrated',
        trial: true,
        status: 'completed',
        checks: { headphones: 'ok', noise: { status: 'quiet', levelDbfs: -61 }, quietConfirmed: true, volumeConfirmed: true, extraPresses: 0 },
        trials,
        summary: summary as unknown as Record<string, unknown>,
        interpretation: interpretation as unknown as Record<string, unknown>,
        outcome: interpretation.outcome,
        startedAt: at(-daysAgo, 10),
        completedAt: new Date(at(-daysAgo, 10).getTime() + 7 * 60_000),
        createdAt: at(-daysAgo, 10),
        updatedAt: at(-daysAgo, 10),
      })
      .returning();
    return s!;
  };
  const tele = async (v: Partial<typeof teleConsults.$inferInsert> & { patientId: string; kind: string; status: string }) => {
    const n = await seqNext(tx, 'tele_number_seq');
    await tx.insert(teleConsults).values({ number: `TA-${year}-${String(n).padStart(5, '0')}`, locationId: shop!.id, requestedBy: anna, ...v });
  };

  const giuseppe = await patient('Giuseppe', 'Esposito', '+39 333 555 0101', 72, 21);
  const s1 = await screen(giuseppe, { right: { 500: 20, 1000: 25, 2000: 45, 4000: 60 }, left: { 500: 20, 1000: 20, 2000: 40, 4000: 55 } }, 21);
  await tele({ patientId: giuseppe.id, screeningId: s1.id, kind: 'immediate', status: 'completed', scheduledAt: at(-21, 11), specialistName: 'Dott.ssa Valeria Conte', report: 'Ipoacusia neurosensoriale bilaterale sulle frequenze acute, simmetrica. Indicata valutazione protesica bilaterale; controllo tra 12 mesi.', reportAt: at(-21, 12), reportBy: valeria, statusChangedAt: at(-21, 12), createdAt: at(-21, 10) });
  await tx.update(patients).set({ teleConsentAt: at(-21, 10) }).where(eq(patients.id, giuseppe.id));

  const carmela = await patient('Carmela', 'De Luca', '+39 347 555 0122', 64, 6);
  const s2 = await screen(carmela, { right: { 500: 15, 1000: 20, 2000: 35, 4000: 50 }, left: { 500: 15, 1000: 15, 2000: 20, 4000: 25 } }, 6);
  await tele({ patientId: carmela.id, screeningId: s2.id, kind: 'appointment', status: 'scheduled', preferredAt: at(1, 9), scheduledAt: at(1, 9), specialistName: 'Dott.ssa Valeria Conte', joinUrl: 'https://meet.example.test/otofarma-ta', statusChangedAt: at(-5, 15), createdAt: at(-6, 10) });
  await tx.update(patients).set({ teleConsentAt: at(-6, 10) }).where(eq(patients.id, carmela.id));

  const antonio = await patient('Antonio', 'Russo', '+39 339 555 0133', 58, 2);
  await screen(antonio, { right: { 500: 10, 1000: 10, 2000: 15, 4000: 20 }, left: { 500: 10, 1000: 15, 2000: 15, 4000: 20 } }, 2);

  const rosaria = await patient('Rosaria', 'Coppola', '+39 320 555 0144', 79, 0);
  const s4 = await screen(rosaria, { right: { 500: 40, 1000: 45, 2000: 55, 4000: 65 }, left: { 500: 35, 1000: 40, 2000: 50, 4000: 60 } }, 0);
  await tele({ patientId: rosaria.id, screeningId: s4.id, kind: 'immediate', status: 'requested', notes: 'La signora è in farmacia con la figlia.', createdAt: new Date(Date.now() - 20 * 60_000), statusChangedAt: new Date(Date.now() - 20 * 60_000) });
  await tx.update(patients).set({ teleConsentAt: new Date() }).where(eq(patients.id, rosaria.id));

  await patient('Vincenzo', 'Marino', '+39 328 555 0155', 67, 1);

  // Module 02: hearing-aid reservations at every stage.
  await seedReservationDemo(tx, {
    shopId: shop!.id,
    anna,
    contracts: federica,
    year,
    day,
    at,
    patient,
    screenRefer: (p, daysAgo) => screen(p, { right: { 500: 30, 1000: 35, 2000: 50, 4000: 60 }, left: { 500: 25, 1000: 35, 2000: 45, 4000: 55 } }, daysAgo),
    teleDone: async (p, screeningId, daysAgo, report) => {
      await tele({ patientId: p.id, screeningId, kind: 'appointment', status: 'completed', preferredAt: at(-daysAgo, 11), scheduledAt: at(-daysAgo, 11), specialistName: 'Dott.ssa Valeria Conte', report, reportAt: at(-daysAgo, 12), reportBy: valeria, statusChangedAt: at(-daysAgo, 12), createdAt: at(-daysAgo - 1, 10) });
      await tx.update(patients).set({ teleConsentAt: at(-daysAgo - 1, 10) }).where(eq(patients.id, p.id));
    },
  });
  // VISTATEST: vision screenings in trial mode.
  await seedVisionDemo(tx, { shopId: shop!.id, anna, year, at });
  // Screening 112: Miko's check-up by areas (one completed, one in progress).
  await seedCheckupDemo(tx, { shopId: shop!.id, anna, year, today: day(0), at });
  // Agenda: a few appointments around now, among them a Screening 112 to start.
  await seedAgendaDemo(tx, { shopId: shop!.id, anna });
  // Module 06: the agreements and a year of commissions, approvals and payments.
  await seedCommissionDemo(tx, { shopId: shop!.id, anna, finance: lorenzo, tz: opts.tz, day, at });
  return { shopId: shop!.id, anna, valeria, federica, lorenzo };
}
