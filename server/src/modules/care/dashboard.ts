import { and, desc, eq, sql } from 'drizzle-orm';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import { patients, screenings } from '../../db/schema.js';
import { canOnLocation } from '../../lib/access.js';
import { todayIn } from '../../lib/platform.js';
import { activeLocation } from '../supplies/centre.js';
import { activeProtocol, patientBrief } from './common.js';
import { screeningCounts } from './screenings.js';
import { teleCounts } from './tele.js';

/** The figures on an affiliated facility's dashboard (modules not built yet report null). */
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
        // Later steps: reservations, sales, deliveries and commissions.
        reservations: null,
        sold: null,
        awaitingDelivery: null,
        delivered: null,
        commissionsAccrued: null,
        commissionsAwaiting: null,
        commissionsPaid: null,
      },
      recentScreenings: recent.map(({ s, p }) => ({ id: s.id, number: s.number, outcome: s.outcome, trial: s.trial, completedAt: s.completedAt, patient: patientBrief(p) })),
      upcomingTele: tc?.upcoming ?? [],
    };
  });
}
