import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CENTRE_ROLES, LOCATION_STATUSES, LOCATION_TYPES, OPEN_SUPPLY_STATUSES, PROVINCE_REGION, locationCode } from '@oto/shared';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import { assignments, deals, items, locations, locationStock, regions, supplyRequests, users } from '../../db/schema.js';
import { canOnLocation, hasPermission, locationScopeCondition, requireOnLocation, requirePermission, type Actor } from '../../lib/access.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { assertLockVersion, audit } from '../../lib/platform.js';
import { avatarUrls } from '../people/avatars.js';
import { moveStock, nextSeq, regionIdForProvince } from './service.js';

const uuid = z.string().uuid();
/** Optional text: empty strings are stored as null. */
const optText = (max: number) => z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().max(max).nullable().optional());

export const LocationBody = z.object({
  name: z.string().trim().min(2, 'Enter the shop name').max(160),
  type: z.enum(LOCATION_TYPES).default('hearing_care'),
  status: z.enum(LOCATION_STATUSES).optional(),
  addressLine: optText(200),
  town: z.string().trim().min(2, 'Enter the town').max(120),
  postcode: z.preprocess((v) => (v === '' ? null : v), z.string().trim().regex(/^\d{5}$/, 'The postcode has 5 digits').nullable().optional()),
  province: z.preprocess(
    (v) => (v === '' ? null : typeof v === 'string' ? v.trim().toUpperCase() : v),
    z.string().refine((p) => p in PROVINCE_REGION, 'Choose a province').nullable().optional(),
  ),
  phone: z.preprocess((v) => (v === '' ? null : v), z.string().trim().regex(/^[+\d][\d\s./-]{5,24}$/, 'Check the phone number').nullable().optional()),
  email: z.preprocess((v) => (v === '' ? null : v), z.string().trim().email('Check the email address').max(200).nullable().optional()),
  managerName: optText(120),
  notes: optText(2000),
  dealId: uuid.nullable().optional(),
});

/** Loads a shop the actor may see with a permission; out-of-scope shops answer 404. */
export async function loadLocationFor(db: AppContext['db'], actor: Actor, id: string, permission: Parameters<typeof canOnLocation>[2]) {
  const [loc] = await db.select().from(locations).where(eq(locations.id, id));
  if (!loc || !canOnLocation(actor, loc, permission)) throw notFound();
  return loc;
}

/** Shop stock: every active item, with the shop's quantity (0 when it has none). */
export async function stockForLocation(db: AppContext['db'], locationId: string) {
  return db
    .select({
      itemId: items.id,
      code: items.code,
      name: items.name,
      kind: items.kind,
      category: items.category,
      unit: items.unit,
      active: items.active,
      salePriceCents: items.salePriceCents,
      quantity: sql<number>`coalesce(${locationStock.quantity}, 0)::int`,
      updatedAt: locationStock.updatedAt,
    })
    .from(items)
    .leftJoin(locationStock, and(eq(locationStock.itemId, items.id), eq(locationStock.locationId, locationId)))
    .where(or(eq(items.active, true), sql`coalesce(${locationStock.quantity}, 0) > 0`))
    .orderBy(asc(items.kind), asc(items.name));
}

export const StockCountBody = z.object({
  quantity: z.number().int().min(0).max(999_999),
  reason: optText(300),
});

/** Records a stock count for one item at a shop (the new quantity, not a difference). */
export async function setShopCount(db: AppContext['db'], actor: Actor, locationId: string, itemId: string, body: z.infer<typeof StockCountBody>) {
  return db.transaction(async (tx) => {
    const [item] = await tx.select({ id: items.id, name: items.name }).from(items).where(eq(items.id, itemId));
    if (!item) throw notFound();
    const [row] = await tx
      .select({ quantity: locationStock.quantity })
      .from(locationStock)
      .where(and(eq(locationStock.locationId, locationId), eq(locationStock.itemId, itemId)))
      .for('update');
    const delta = body.quantity - (row?.quantity ?? 0);
    const balance = await moveStock(tx, { itemId, locationId, kind: 'count', quantity: delta, reason: body.reason ?? null, actorId: actor.userId });
    await audit(tx, actor, { action: 'stock.counted', entityType: 'location', entityId: locationId, data: { itemId, quantity: body.quantity, delta } });
    return { itemId, quantity: balance };
  });
}

export function registerLocationRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db } = ctx;

  r.get(
    '/api/locations',
    { schema: { querystring: z.object({ q: z.string().trim().max(100).optional(), status: z.enum(LOCATION_STATUSES).optional() }) } },
    async (req) => {
      const actor = actorOf(req);
      requirePermission(actor, 'location.view');
      const conds = [locationScopeCondition(actor, 'location.view', locations)];
      if (req.query.status) conds.push(eq(locations.status, req.query.status));
      if (req.query.q) {
        const like = `%${req.query.q}%`;
        conds.push(or(ilike(locations.name, like), ilike(locations.code, like), ilike(locations.town, like), ilike(locations.managerName, like))!);
      }
      const rows = await db
        .select({
          id: locations.id,
          code: locations.code,
          name: locations.name,
          type: locations.type,
          status: locations.status,
          town: locations.town,
          province: locations.province,
          addressLine: locations.addressLine,
          managerName: locations.managerName,
          phone: locations.phone,
          regionName: regions.name,
          openRequests: sql<number>`(select count(*)::int from ${supplyRequests} where ${supplyRequests.locationId} = ${locations.id} and ${supplyRequests.status} in ('submitted','approved','in_delivery'))`,
          people: sql<number>`(select count(distinct ${assignments.userId})::int from ${assignments} where ${assignments.scopeKind} = 'location' and ${assignments.scopeId} = ${locations.id} and ${assignments.revokedAt} is null)`,
          createdAt: locations.createdAt,
        })
        .from(locations)
        .leftJoin(regions, eq(regions.id, locations.regionId))
        .where(and(...conds))
        .orderBy(asc(locations.name));
      const counts = await db
        .select({ status: locations.status, n: sql<number>`count(*)::int` })
        .from(locations)
        .where(locationScopeCondition(actor, 'location.view', locations))
        .groupBy(locations.status);
      return { items: rows, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])), canManage: hasPermission(actor, 'location.manage') };
    },
  );

  r.post('/api/locations', { schema: { body: LocationBody } }, async (req) => {
    const actor = actorOf(req);
    requirePermission(actor, 'location.manage');
    const b = req.body;
    return db.transaction(async (tx) => {
      const regionId = await regionIdForProvince(tx, b.province);
      // A regional manager can add shops only in their own region.
      if (!canOnLocation(actor, { id: '00000000-0000-0000-0000-000000000000', regionId }, 'location.manage')) throw forbidden('You can add shops only in your region');
      const dup = await tx
        .select({ id: locations.id, code: locations.code, name: locations.name })
        .from(locations)
        .where(and(sql`lower(${locations.name}) = lower(${b.name})`, sql`lower(${locations.town}) = lower(${b.town})`))
        .limit(1);
      if (dup[0]) throw badRequest(`${dup[0].name} in ${b.town} is already registered (${dup[0].code})`, { name: 'A shop with this name already exists in this town' });
      const code = locationCode(await nextSeq(tx, 'location_code_seq'));
      const [loc] = await tx
        .insert(locations)
        .values({ ...b, code, status: b.status ?? 'onboarding', regionId, createdBy: actor.userId, statusChangedAt: new Date() })
        .returning();
      await audit(tx, actor, { action: 'location.created', entityType: 'location', entityId: loc!.id, summary: `${code} ${b.name}` });
      return loc;
    });
  });

  r.get('/api/locations/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const loc = await loadLocationFor(db, actor, req.params.id, 'location.view');
    const [region] = loc.regionId ? await db.select({ name: regions.name }).from(regions).where(eq(regions.id, loc.regionId)) : [];
    const [deal] = loc.dealId ? await db.select({ id: deals.id, number: deals.number, name: deals.name }).from(deals).where(eq(deals.id, loc.dealId)) : [];
    const peopleRows = await db
      .select({ assignmentId: assignments.id, userId: users.id, name: users.name, email: users.email, role: assignments.role, status: users.status, lastLoginAt: users.lastLoginAt })
      .from(assignments)
      .innerJoin(users, eq(users.id, assignments.userId))
      .where(and(eq(assignments.scopeKind, 'location'), eq(assignments.scopeId, loc.id), isNull(assignments.revokedAt)))
      .orderBy(users.name);
    const photos = await avatarUrls(db);
    const [{ open }] = (await db
      .select({ open: sql<number>`count(*)::int` })
      .from(supplyRequests)
      .where(and(eq(supplyRequests.locationId, loc.id), inArray(supplyRequests.status, [...OPEN_SUPPLY_STATUSES])))) as [{ open: number }];
    return {
      ...loc,
      regionName: region?.name ?? null,
      deal: deal ?? null,
      people: peopleRows.map((p) => ({ ...p, avatarUrl: photos.get(p.userId) ?? null })),
      openRequests: open,
      canManage: canOnLocation(actor, loc, 'location.manage'),
      canRequest: canOnLocation(actor, loc, 'request.queue'),
    };
  });

  r.patch(
    '/api/locations/:id',
    { schema: { params: z.object({ id: uuid }), body: LocationBody.partial().extend({ lockVersion: z.number().int().optional(), statusReason: optText(300) }) } },
    async (req) => {
      const actor = actorOf(req);
      const loc = await loadLocationFor(db, actor, req.params.id, 'location.view');
      requireOnLocation(actor, loc, 'location.manage');
      assertLockVersion(loc.lockVersion, req.body.lockVersion);
      const { lockVersion: _lv, statusReason, ...b } = req.body;
      void _lv;
      return db.transaction(async (tx) => {
        const regionId = b.province !== undefined ? await regionIdForProvince(tx, b.province) : loc.regionId;
        const statusChanged = b.status && b.status !== loc.status;
        const [row] = await tx
          .update(locations)
          .set({
            ...b,
            regionId,
            ...(statusChanged ? { statusChangedAt: new Date() } : {}),
            updatedAt: new Date(),
            lockVersion: sql`${locations.lockVersion} + 1`,
          })
          .where(and(eq(locations.id, loc.id), eq(locations.lockVersion, loc.lockVersion)))
          .returning();
        if (!row) throw conflict();
        const changed = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== (loc as Record<string, unknown>)[k]);
        await audit(tx, actor, {
          action: statusChanged ? 'location.status_changed' : 'location.updated',
          entityType: 'location',
          entityId: loc.id,
          summary: statusChanged ? `${loc.status} → ${b.status}${statusReason ? `: ${statusReason}` : ''}` : undefined,
          data: { fields: changed, ...(statusChanged ? { from: loc.status, to: b.status, reason: statusReason ?? null } : {}) },
        });
        return row;
      });
    },
  );

  r.get('/api/locations/:id/stock', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    const loc = await loadLocationFor(db, actor, req.params.id, 'location.view');
    return { items: await stockForLocation(db, loc.id), canCount: canOnLocation(actor, loc, 'location.manage') };
  });

  r.put(
    '/api/locations/:id/stock/:itemId',
    { schema: { params: z.object({ id: uuid, itemId: uuid }), body: StockCountBody } },
    async (req) => {
      const actor = actorOf(req);
      const loc = await loadLocationFor(db, actor, req.params.id, 'location.view');
      requireOnLocation(actor, loc, 'location.manage');
      return setShopCount(db, actor, loc.id, req.params.itemId, req.body);
    },
  );

  /** Pickers: shops and deals an administrator can attach access to. */
  r.get('/api/admin/scope-options', async (req) => {
    const actor = actorOf(req);
    if (!hasPermission(actor, 'users.manage')) throw forbidden();
    const [locRows, dealRows] = await Promise.all([
      db.select({ id: locations.id, code: locations.code, name: locations.name, town: locations.town, status: locations.status }).from(locations).orderBy(locations.name),
      db.select({ id: deals.id, number: deals.number, name: deals.name }).from(deals).orderBy(desc(deals.updatedAt)).limit(500),
    ]);
    return { locations: locRows, deals: dealRows, centreRoles: CENTRE_ROLES };
  });
}
