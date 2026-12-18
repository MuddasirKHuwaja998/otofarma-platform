import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ITEM_KINDS, SUPPLY_STATUSES } from '@oto/shared';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import { items, locations, locationStock, sessions, shipments, supplyRequests } from '../../db/schema.js';
import { centreLocationIds, type Actor } from '../../lib/access.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { setShopCount, StockCountBody, stockForLocation } from './locations.js';
import { createSupplyRequest, listRequests, NewRequestBody } from './requests.js';
import { itemImageUrls } from './service.js';

const uuid = z.string().uuid();

/**
 * The shop the centre user is working in: the one chosen in this session, else their first shop.
 * Every centre screen shows it, and a manager of several shops can switch (brief section 1).
 */
export async function activeLocation(db: AppContext['db'], actor: Actor) {
  const ids = centreLocationIds(actor);
  if (!ids.length) throw forbidden('No shop is assigned to your account yet');
  const rows = await db.select().from(locations).where(inArray(locations.id, ids)).orderBy(asc(locations.name));
  if (!rows.length) throw notFound();
  const active = rows.find((l) => l.id === actor.activeLocationId) ?? rows[0]!;
  return { active, all: rows };
}

export function registerCentreRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db } = ctx;

  r.get('/api/centre/context', async (req) => {
    const actor = actorOf(req);
    const { active, all } = await activeLocation(db, actor);
    return {
      active: { id: active.id, code: active.code, name: active.name, town: active.town, status: active.status },
      locations: all.map((l) => ({ id: l.id, code: l.code, name: l.name, town: l.town, status: l.status })),
      role: actor.assignments.find((a) => a.scopeKind === 'location' && a.scopeId === active.id)?.role ?? null,
      /** The Owner is looking at this shop in shop view (they work here as its manager would). */
      shopView: actor.shopViewLocationId === active.id,
    };
  });

  r.post('/api/centre/active-location', { schema: { body: z.object({ locationId: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    if (!centreLocationIds(actor).includes(req.body.locationId)) throw notFound();
    await db.update(sessions).set({ activeLocationId: req.body.locationId }).where(eq(sessions.id, actor.sessionId));
    return { ok: true };
  });

  r.get('/api/centre/home', async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    const [recent, incoming, counts, stockRows] = await Promise.all([
      listRequests(db, and(eq(supplyRequests.locationId, active.id))!).then((r) => r.slice(0, 6)),
      db
        .select({ id: shipments.id, number: shipments.number, requestId: shipments.requestId, requestNumber: supplyRequests.number, shippedAt: shipments.shippedAt, carrier: shipments.carrier, tracking: shipments.tracking })
        .from(shipments)
        .innerJoin(supplyRequests, eq(supplyRequests.id, shipments.requestId))
        .where(and(eq(supplyRequests.locationId, active.id), eq(shipments.status, 'in_transit')))
        .orderBy(asc(shipments.shippedAt)),
      db
        .select({ status: supplyRequests.status, n: sql<number>`count(*)::int` })
        .from(supplyRequests)
        .where(eq(supplyRequests.locationId, active.id))
        .groupBy(supplyRequests.status),
      db
        .select({ n: sql<number>`count(*)::int`, units: sql<number>`coalesce(sum(${locationStock.quantity}),0)::int` })
        .from(locationStock)
        .where(and(eq(locationStock.locationId, active.id), sql`${locationStock.quantity} > 0`)),
    ]);
    const byStatus = Object.fromEntries(counts.map((c) => [c.status, c.n])) as Record<string, number>;
    const [products] = await db.select({ n: sql<number>`count(*)::int` }).from(items).where(and(eq(items.active, true), eq(items.kind, 'product')));
    return {
      location: {
        id: active.id,
        code: active.code,
        name: active.name,
        status: active.status,
        addressLine: active.addressLine,
        town: active.town,
        province: active.province,
        phone: active.phone,
        managerName: active.managerName,
      },
      recent,
      incoming,
      counts: {
        waiting: byStatus.submitted ?? 0,
        approved: (byStatus.approved ?? 0) + (byStatus.in_delivery ?? 0),
        delivered: byStatus.delivered ?? 0,
        stockItems: stockRows[0]?.n ?? 0,
        stockUnits: stockRows[0]?.units ?? 0,
        products: products?.n ?? 0,
      },
    };
  });

  r.get(
    '/api/centre/requests',
    { schema: { querystring: z.object({ status: z.enum([...SUPPLY_STATUSES, 'open', 'all']).optional() }) } },
    async (req) => {
      const actor = actorOf(req);
      const { active } = await activeLocation(db, actor);
      const st = req.query.status ?? 'all';
      const conds = [eq(supplyRequests.locationId, active.id)];
      if (st === 'open') conds.push(inArray(supplyRequests.status, ['submitted', 'approved', 'in_delivery']));
      else if (st !== 'all') conds.push(eq(supplyRequests.status, st));
      return { items: await listRequests(db, and(...conds)!) };
    },
  );

  r.post('/api/centre/requests', { schema: { body: NewRequestBody } }, async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    return db.transaction((tx) => createSupplyRequest(tx, actor, active, req.body, { raisedByHq: false }));
  });

  /** What the shop can order and sell: the active catalogue, with the shop's own quantity. */
  r.get('/api/centre/catalogue', { schema: { querystring: z.object({ kind: z.enum(ITEM_KINDS).optional() }) } }, async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    const conds = [eq(items.active, true)];
    if (req.query.kind) conds.push(eq(items.kind, req.query.kind));
    const rows = await db
      .select({
        id: items.id,
        code: items.code,
        name: items.name,
        kind: items.kind,
        category: items.category,
        unit: items.unit,
        description: items.description,
        salePriceCents: items.salePriceCents,
        vatIncluded: items.vatIncluded,
        vatRate: items.vatRate,
        line: items.line,
        formFactor: items.formFactor,
        imagePath: items.imagePath,
        brand: items.brand,
        model: items.model,
        technologyLevel: items.technologyLevel,
        availability: items.availability,
        inShop: sql<number>`coalesce(${locationStock.quantity}, 0)::int`,
      })
      .from(items)
      .leftJoin(locationStock, and(eq(locationStock.itemId, items.id), eq(locationStock.locationId, active.id)))
      .where(and(...conds))
      .orderBy(asc(items.kind), asc(items.category), asc(items.name));
    const images = await itemImageUrls(db, rows);
    return { items: rows.map(({ imagePath: _p, ...r }) => ({ ...r, imageUrl: images.get(r.id) ?? null })) };
  });

  r.get('/api/centre/stock', async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    return { items: await stockForLocation(db, active.id), canCount: true };
  });

  r.put('/api/centre/stock/:itemId', { schema: { params: z.object({ itemId: uuid }), body: StockCountBody } }, async (req) => {
    const actor = actorOf(req);
    const { active } = await activeLocation(db, actor);
    return setShopCount(db, actor, active.id, req.params.itemId, req.body);
  });

  void desc;
}
