import { chargePrice, zonedParts, zonedToUtc } from '@oto/shared';
import {
  arrangeTests,
  checkStep,
  computeForm,
  computeQuiz,
  exampleValues,
  formSteps,
  personValues,
  screenPerson,
  screenTest,
  SCREEN_ENGINE,
  type ScreenPerson,
  type ScreenResult,
  type ScreenValues,
} from '@oto/shared/screening';
import { eq, sql } from 'drizzle-orm';
import type { Tx } from './client.js';
import { appointments, checkupResults, checkups, patients, telemedCharges } from './schema.js';

/** Miko's example answers for a form, run through the same checks as the shop's screens. */
function answers(id: string, p: ScreenPerson, change: ScreenValues = {}): ScreenValues {
  let v: ScreenValues = { ...exampleValues(id)!, ...change, ...personValues(id, p) };
  formSteps(id)!.forEach((_, i) => (v = checkStep(id, i, v).values));
  return v;
}

/** Demo only: two Screening 112 check-ups in the demo shop (one completed with its report, one in progress). */
export async function seedCheckupDemo(tx: Tx, c: { shopId: string; anna: string; year: string; today: string; at: (n: number, hour?: number) => Date }) {
  const seq = async () => Number(((await tx.execute(sql`select nextval('checkup_number_seq') as n`)).rows[0] as { n: string }).n);
  const find = async (first: string) => (await tx.select().from(patients).where(eq(patients.firstName, first)))[0]!;

  const make = async (first: string, daysAgo: number, plan: { tests: string[]; done: Record<string, ScreenValues | number[]>; complete: boolean; paid: string[] }) => {
    const p = await find(first);
    const person = screenPerson(p.birthDate!, p.sex, c.today)!;
    const when = c.at(-daysAgo, 10);
    const tests = arrangeTests(plan.tests);
    const [row] = await tx
      .insert(checkups)
      .values({
        number: `SC-${c.year}-${String(await seq()).padStart(5, '0')}`,
        patientId: p.id,
        locationId: c.shopId,
        operatorId: c.anna,
        status: plan.complete ? 'completed' : 'open',
        trial: true,
        person,
        tests,
        skipped: plan.complete ? tests.filter((id) => !plan.done[id]) : [],
        engine: SCREEN_ENGINE,
        startedAt: when,
        completedAt: plan.complete ? new Date(when.getTime() + 35 * 60_000) : null,
        updatedAt: when,
      })
      .returning();
    let minute = 2;
    const areas = new Set<string>();
    for (const id of tests) {
      const input = plan.done[id];
      if (!input) continue;
      const doneAt = new Date(when.getTime() + minute++ * 3 * 60_000);
      const hour = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(doneAt);
      const result: ScreenResult = Array.isArray(input) ? computeQuiz(id, input, null, hour) : computeForm(id, answers(id, person, input), person);
      const area = screenTest(id)!.area;
      areas.add(area);
      const body = Array.isArray(input) ? { kind: 'quiz', answers: input } : { kind: 'form', values: result.values };
      await tx.insert(checkupResults).values({ checkupId: row!.id, testId: id, area, input: body, result: result as unknown as Record<string, unknown>, alert: !!result.alert, doneBy: c.anna, doneAt });
    }
    for (const area of areas)
      await tx.insert(telemedCharges).values({
        locationId: c.shopId,
        patientId: p.id,
        service: 'checkup_area',
        amountCents: chargePrice('checkup_area'),
        checkupId: row!.id,
        area,
        status: plan.paid.includes(area) ? 'paid' : 'due',
        paidAt: plan.paid.includes(area) ? new Date(when.getTime() + 40 * 60_000) : null,
        paidMethod: plan.paid.includes(area) ? 'card' : null,
        paidBy: plan.paid.includes(area) ? c.anna : null,
        createdBy: c.anna,
        createdAt: when,
        updatedAt: when,
      });
  };

  // Carmela (64): a completed check-up, with a high blood pressure reading to show the warning.
  await make('Carmela', 3, {
    tests: ['U01', 'U06', 'V03', 'V04', 'M01', 'M03', 'C01', 'C02', 'C03'],
    done: {
      U01: [2, 2, 0, 4, 2, 0, 2, 0, 0, 2],
      U06: {},
      V03: {},
      V04: {},
      M01: {},
      M03: {},
      C01: { sys1: 186, dia1: 96, sys2: 181, dia2: 94 },
      C03: {},
    },
    complete: true,
    paid: ['ear', 'eye', 'met', 'heart'],
  });
  // Antonio (58): in progress today, hearing done, heart and lungs still to do.
  await make('Antonio', 0, {
    tests: ['U01', 'U06', 'C02', 'C03', 'R08', 'R09'],
    done: { U01: [0, 2, 0, 0, 2, 0, 0, 0, 0, 2], U06: {} },
    complete: false,
    paid: [],
  });
}

/**
 * Demo only: a few appointments in the demo shop's Agenda around now, so the calendar is not empty: a Screening 112
 * booked for Antonio (with the button to start it), a patient from the booking link waiting to be linked, a finished
 * hearing test earlier today and an eye test with the doctor tomorrow.
 */
export async function seedAgendaDemo(tx: Tx, c: { shopId: string; anna: string }) {
  // Times in the shop's opening hours, today and tomorrow (Italian time).
  const tz = 'Europe/Rome';
  const today = zonedParts(new Date(), tz).date;
  const tomorrow = zonedParts(new Date(Date.now() + 86_400_000), tz).date;
  const slot = (day: string, time: string) => zonedToUtc(day, time, tz);
  const find = async (first: string) => (await tx.select().from(patients).where(eq(patients.firstName, first)))[0]!;
  const antonio = await find('Antonio');
  const giuseppe = await find('Giuseppe');
  const rows: { service: string; at: Date; minutes: number; status: string; source: string; p: { id?: string; firstName: string; lastName: string; phone: string }; note?: string }[] = [
    { service: 'hearing_test', at: slot(today, '09:30'), minutes: 30, status: 'done', source: 'staff', p: { id: giuseppe.id, firstName: giuseppe.firstName, lastName: giuseppe.lastName, phone: giuseppe.phone ?? '' } },
    { service: 'hearing_test', at: slot(today, '11:00'), minutes: 30, status: 'arrived', source: 'link', p: { firstName: 'Lucia', lastName: 'Ferri', phone: '+39 333 908 1144' }, note: 'Prenotato dal sito' },
    { service: 'checkup', at: slot(today, '16:00'), minutes: 60, status: 'booked', source: 'staff', p: { id: antonio.id, firstName: antonio.firstName, lastName: antonio.lastName, phone: antonio.phone ?? '' }, note: 'Cuore e polmoni' },
    { service: 'vision_bundle', at: slot(tomorrow, '10:00'), minutes: 60, status: 'booked', source: 'link', p: { firstName: 'Marco', lastName: 'Esposito', phone: '+39 347 221 5590' } },
  ];
  for (const r of rows)
    await tx.insert(appointments).values({
      locationId: c.shopId,
      service: r.service,
      startsAt: r.at,
      endsAt: new Date(r.at.getTime() + r.minutes * 60_000),
      status: r.status,
      patientId: r.p.id ?? null,
      firstName: r.p.firstName,
      lastName: r.p.lastName,
      phone: r.p.phone,
      note: r.note ?? null,
      source: r.source,
      consentAt: r.source === 'link' ? new Date(r.at.getTime() - 2 * 86_400_000) : null,
      createdBy: r.source === 'staff' ? c.anna : null,
      createdAt: new Date(r.at.getTime() - 2 * 86_400_000),
      updatedAt: new Date(),
    });
}
