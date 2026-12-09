import { and, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import { commissionPayments, commissions, patients, reservationLines, reservations, screenings } from '../../db/schema.js';
import { canOnLocation } from '../../lib/access.js';
import { todayIn } from '../../lib/platform.js';
import { reservationCounts } from '../reservations/routes.js';
import { activeLocation } from '../supplies/centre.js';
import { activeProtocol, patientBrief } from './common.js';
import { screeningCounts } from './screenings.js';
import { teleCounts } from './tele.js';

/** The figures on an affiliated facility's dashboard (what the user may not see reports null). */
export function registerFacilityDashboard(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  r.get('/api/centre/dashboard', async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    const can = {
      patients: canOnLocation(actor, active, 'patient.manage'),
      audiotest: canOnLocation(actor, active, 'screening.run'),
      tele: canOnLocation(actor, active, 'tele.request'),
      reservations: canOnLocation(actor, active, 'reservation.manage'),
      commissions: canOnLocation(actor, active, 'commission.view'),
    };
    const monthStart = new Date(`${todayIn(config.TIME_ZONE).slice(0, 7)}-01T00:00:00Z`);
    const [sc, tc, pts, recent, proto] = await Promise.all([
      can.audiotest ? screeningCounts(db, active.id, monthStart) : null,
      can.tele ? teleCounts(db, active.id) : null,
      can.patients ? db.select({ n: sql<number>`count(*)::int` }).from(patients).where(eq(patients.locationId, active.id)).then((r) => r[0]?.n ?? 0) : null,
      can.audiotest
        ? db
            .select({ s: screenings, p: patients })
            .from(screenings)
            .innerJoin(patients, eq(patients.id, screenings.patientId))
            .where(and(eq(screenings.locationId, active.id), eq(screenings.status, 'completed')))
            .orderBy(desc(screenings.completedAt))
            .limit(5)
        : [],
      can.audiotest ? activeProtocol(db).then((p) => ({ approved: !!p.row.approvedAt, version: p.row.version })) : null,
    ]);
    const year = todayIn(config.TIME_ZONE).slice(0, 4);
    const [rc, openRes, cm] = await Promise.all([
      can.reservations ? reservationCounts(db, active.id) : null,
      can.reservations
        ? db
            .select({ r: reservations, p: patients })
            .from(reservations)
            .innerJoin(patients, eq(patients.id, reservations.patientId))
            .where(and(eq(reservations.locationId, active.id), notInArray(reservations.status, ['delivered', 'cancelled'])))
            .orderBy(sql`case when ${reservations.status} in ('docs_required','ready_for_delivery') then 0 else 1 end`, desc(reservations.statusChangedAt))
            .limit(5)
        : [],
      // Module 06: earned this year, waiting for payment, paid this year.
      can.commissions
        ? db
            .select({
              accrued: sql<number>`coalesce(sum(${commissions.amountCents}) filter (where ${commissions.status} in ('accrued','approved','awaiting_payment','paid') and extract(year from ${commissions.accruedOn}) = ${Number(year)}), 0)::bigint`,
              awaiting: sql<number>`coalesce(sum(${commissions.amountCents}) filter (where ${commissions.status} in ('accrued','approved','awaiting_payment')), 0)::bigint`,
              expected: sql<number>`coalesce(sum(${commissions.amountCents}) filter (where ${commissions.status} in ('estimated','pending')), 0)::bigint`,
              paid: sql<number>`(select coalesce(sum(${commissionPayments.totalCents}), 0)::bigint from ${commissionPayments} where ${commissionPayments.locationId} = ${active.id} and ${commissionPayments.status} = 'paid' and extract(year from ${commissionPayments.paidOn}) = ${Number(year)})`,
            })
            .from(commissions)
            .where(eq(commissions.locationId, active.id))
            .then((r) => r[0] ?? null)
        : null,
    ]);
    const aidRows = openRes.length
      ? await db.select({ reservationId: reservationLines.reservationId, name: reservationLines.name, side: reservationLines.side }).from(reservationLines).where(and(inArray(reservationLines.reservationId, openRes.map((x) => x.r.id)), eq(reservationLines.kind, 'hearing_aid')))
      : [];
    return {
      location: { id: active.id, code: active.code, name: active.name, status: active.status, town: active.town, province: active.province },
      can,
      protocol: proto,
      stats: {
        screenings: sc?.total ?? null,
        screeningsMonth: sc?.month ?? null,
        screeningsRefer: sc?.refer ?? null,
        teleCompleted: tc?.total ?? null,
        teleOpen: tc?.open ?? null,
        patients: pts,
        reservations: rc?.submitted ?? null,
        reservationsOpen: rc?.open ?? null,
        reservationsAction: rc?.action ?? null,
        docsRequired: rc?.docsRequired ?? null,
        readyForDelivery: rc?.readyForDelivery ?? null,
        awaitingDelivery: rc?.awaitingDelivery ?? null,
        delivered: rc?.delivered ?? null,
        sold: rc?.soldDevices ?? null,
        awaitingDevices: rc?.awaitingDevices ?? null,
        deliveredDevices: rc?.deliveredDevices ?? null,
        commissionsAccrued: cm ? Number(cm.accrued) : null,
        commissionsAwaiting: cm ? Number(cm.awaiting) : null,
        commissionsExpected: cm ? Number(cm.expected) : null,
        commissionsPaid: cm ? Number(cm.paid) : null,
      },
      recentScreenings: recent.map(({ s, p }) => ({ id: s.id, number: s.number, outcome: s.outcome, trial: s.trial, completedAt: s.completedAt, patient: patientBrief(p) })),
      upcomingTele: tc?.upcoming ?? [],
      openReservations: openRes.map(({ r, p }) => ({
        id: r.id,
        number: r.number,
        status: r.status,
        totalCents: r.totalCents,
        statusChangedAt: r.statusChangedAt,
        products: [...new Set(aidRows.filter((a) => a.reservationId === r.id).map((a) => a.name))],
        sides: aidRows.filter((a) => a.reservationId === r.id).map((a) => a.side),
        patient: patientBrief(p),
      })),
    };
  });
}
