import { eq, inArray, type SQL } from 'drizzle-orm';
import type { Tx } from '../../db/client.js';
import { locations, reservations } from '../../db/schema.js';
import { notifyMany, usersWithPermissionFor } from '../supplies/service.js';
import { syncCommissions, type Accrual } from './service.js';

/**
 * Tells each facility about the commissions that just accrued (brief 9.3: "commission accrual notification").
 * One contract gives one notice; a batch (a rule applied to past contracts) gives one notice per facility.
 * Sent to the facility's managers, including whoever confirmed the delivery: it is the platform speaking.
 */
export async function notifyAccruals(tx: Tx, accruals: Accrual[], opts: { batch?: boolean } = {}) {
  if (!accruals.length) return;
  const byLocation = new Map<string, Accrual[]>();
  for (const a of accruals) byLocation.set(a.locationId, [...(byLocation.get(a.locationId) ?? []), a]);
  const locs = await tx.select({ id: locations.id, regionId: locations.regionId, name: locations.name }).from(locations).where(inArray(locations.id, [...byLocation.keys()]));
  for (const loc of locs) {
    const list = byLocation.get(loc.id)!;
    const audience = await usersWithPermissionFor(tx, 'commission.view', loc);
    if (!audience.length) continue;
    const cents = list.reduce((t, a) => t + a.amountCents, 0);
    if (list.length === 1 && !opts.batch) {
      const a = list[0]!;
      await notifyMany(tx, audience, null, {
        kind: 'commission_accrued',
        title: `Commission accrued on ${a.number}: ${(cents / 100).toFixed(2)} €`,
        link: '/centre/commissions',
        eventKey: `commission:${a.reservationId}:accrued:${cents}`,
        params: { number: a.number ?? '', cents },
      });
    } else {
      await notifyMany(tx, audience, null, {
        kind: 'commission_accrued_many',
        title: `${list.length} commissions accrued: ${(cents / 100).toFixed(2)} €`,
        link: '/centre/commissions',
        eventKey: `commission:${loc.id}:accrued:${list.map((a) => a.reservationId).sort().join(',').slice(0, 180)}:${cents}`,
        params: { count: list.length, cents },
      });
    }
  }
}

/** After any change to a contract: commissions follow it, and the facility hears about any that accrued. */
export async function syncContract(tx: Tx, reservationId: string, ctx: { tz: string; actorId: string | null }) {
  const accruals = await syncCommissions(tx, eq(reservations.id, reservationId), ctx);
  await notifyAccruals(tx, accruals);
  return accruals;
}

/** After a rule change: every contract it can touch, with one notice per facility. */
export async function syncScope(tx: Tx, where: SQL, ctx: { tz: string; actorId: string | null }) {
  const accruals = await syncCommissions(tx, where, ctx);
  await notifyAccruals(tx, accruals, { batch: true });
  return accruals;
}
