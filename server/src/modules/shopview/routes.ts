import { and, asc, eq, ilike, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import { locations, patients, screenings, sessions, visionScreenings } from '../../db/schema.js';
import { isOwner } from '../../lib/access.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/platform.js';

/**
 * Shop view (Miko, December 2026: "the Owner should see how a shop does the eye and hearing tests, exactly like the
 * shopkeeper"). The Owner picks any shop and works in it as its manager would, for this session only. Nothing is
 * stored as a role, so the shop's staff list and notifications do not change; every action carries the Owner's name.
 */
export function registerShopViewRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db } = ctx;

  const requireOwner = (actor: ReturnType<typeof actorOf>) => {
    if (!isOwner(actor)) throw forbidden('Only the Owner can open a shop in shop view');
  };

  /** Every shop the Owner can open (closed shops excluded), with a little activity so the right one is easy to pick. */
  r.get('/api/shop-view/shops', { schema: { querystring: z.object({ q: z.string().trim().max(100).optional() }) } }, async (req) => {
    const actor = actorOf(req);
    requireOwner(actor);
    const q = req.query.q;
    const where = and(
      ne(locations.status, 'closed'),
      q ? or(ilike(locations.name, `%${q}%`), ilike(locations.town, `%${q}%`), ilike(locations.code, `%${q}%`)) : undefined,
    );
    const [rows, pats, hearing, eyes] = await Promise.all([
      db
        .select({ id: locations.id, code: locations.code, name: locations.name, town: locations.town, province: locations.province, status: locations.status })
        .from(locations)
        .where(where)
        .orderBy(sql`case ${locations.status} when 'active' then 0 when 'onboarding' then 1 else 2 end`, asc(locations.name)),
      db.select({ id: patients.locationId, n: sql<number>`count(*)::int` }).from(patients).groupBy(patients.locationId),
      db.select({ id: screenings.locationId, n: sql<number>`count(*)::int` }).from(screenings).groupBy(screenings.locationId),
      db.select({ id: visionScreenings.locationId, n: sql<number>`count(*)::int` }).from(visionScreenings).groupBy(visionScreenings.locationId),
    ]);
    const count = (list: { id: string; n: number }[]) => new Map(list.map((x) => [x.id, x.n]));
    const [p, h, e] = [count(pats), count(hearing), count(eyes)];
    return {
      current: actor.shopViewLocationId,
      items: rows.map((l) => ({ ...l, patients: p.get(l.id) ?? 0, hearingTests: h.get(l.id) ?? 0, eyeTests: e.get(l.id) ?? 0 })),
    };
  });

  /** Open a shop: from the next request on, the Owner works there as its manager. */
  r.post('/api/shop-view', { schema: { body: z.object({ locationId: z.string().uuid() }) } }, async (req) => {
    const actor = actorOf(req);
    requireOwner(actor);
    const [loc] = await db.select({ id: locations.id, code: locations.code, name: locations.name, status: locations.status }).from(locations).where(eq(locations.id, req.body.locationId));
    if (!loc || loc.status === 'closed') throw notFound();
    await db.transaction(async (tx) => {
      await tx.update(sessions).set({ shopViewLocationId: loc.id, activeLocationId: loc.id }).where(eq(sessions.id, actor.sessionId));
      await audit(tx, actor, { action: 'shop_view.opened', entityType: 'location', entityId: loc.id, summary: `Shop view: ${loc.name} (${loc.code})` });
    });
    return { ok: true, shop: { id: loc.id, code: loc.code, name: loc.name } };
  });

  /** Back to head office only. */
  r.delete('/api/shop-view', async (req) => {
    const actor = actorOf(req);
    await db.update(sessions).set({ shopViewLocationId: null, activeLocationId: null }).where(eq(sessions.id, actor.sessionId));
    return { ok: true };
  });
}
