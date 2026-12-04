import { aliasedTable, and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { MAX_LINES_PER_REQUEST, MAX_QTY_PER_LINE, SUPPLY_PRIORITIES, SUPPLY_STATUSES, shipmentNumber, supplyNumber, type SupplyStatus } from '@oto/shared';
import { actorOf, idempotencyKey, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import { items, locations, shipmentLines, shipments, supplyEvents, supplyRequestLines, supplyRequests, users } from '../../db/schema.js';
import { canOnLocation, hasPermission, locationScopeCondition, type Actor } from '../../lib/access.js';
import { badRequest, blocked, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit, runIdempotent } from '../../lib/platform.js';
import { avatarUrls } from '../people/avatars.js';
import { addEvent, moveStock, nextSeq, notifyMany, recomputeStatus, reservedByItem, usersWithPermissionFor } from './service.js';

const uuid = z.string().uuid();
const optText = (max: number) => z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().max(max).nullable().optional());

export const RequestLinesBody = z
  .array(z.object({ itemId: uuid, quantity: z.number().int().min(1, 'At least 1').max(MAX_QTY_PER_LINE) }))
  .min(1, 'Add at least one item')
  .max(MAX_LINES_PER_REQUEST);

export const NewRequestBody = z.object({
  priority: z.enum(SUPPLY_PRIORITIES).default('normal'),
  neededBy: z.preprocess((v) => (v === '' ? null : v), z.string().date().nullable().optional()),
  note: optText(2000),
  lines: RequestLinesBody,
});

type LocationRow = typeof locations.$inferSelect;
type Access = { hq: boolean; centre: boolean; approve: boolean; ship: boolean };

/** What the actor may do on one shop's requests. */
export function supplyAccess(actor: Actor, loc: { id: string; regionId: string | null }): Access {
  const approve = canOnLocation(actor, loc, 'request.queue');
  const ship = canOnLocation(actor, loc, 'fulfilment.manage');
  const centre = canOnLocation(actor, loc, 'centre.workspace');
  return { hq: approve || ship, centre, approve, ship };
}

async function loadRequest(db: AppContext['db'] | Tx, actor: Actor, id: string, lock = false) {
  const [req] = lock
    ? await db.select().from(supplyRequests).where(eq(supplyRequests.id, id)).for('update')
    : await db.select().from(supplyRequests).where(eq(supplyRequests.id, id));
  if (!req) throw notFound();
  const [loc] = await db.select().from(locations).where(eq(locations.id, req.locationId));
  const access = supplyAccess(actor, loc!);
  if (!access.hq && !access.centre) throw notFound();
  return { req, loc: loc!, access };
}

/** Link for a notification: head office opens the queue, shops open their own page. */
const hqLink = (id: string) => `/hq/requests/${id}`;
const centreLink = (id: string) => `/centre/requests/${id}`;

/**
 * Creates a request for a shop in the caller's transaction. Shared by head office (on the shop's behalf)
 * and the shop's own staff. Suspended or closed shops cannot order (brief section 4).
 */
export async function createSupplyRequest(
  tx: Tx,
  actor: Actor,
  loc: LocationRow,
  body: z.infer<typeof NewRequestBody>,
  opts: { raisedByHq: boolean; approve?: boolean },
) {
  if (loc.status === 'suspended' || loc.status === 'closed') throw blocked('This shop is not trading, so it cannot order materials');
  const itemIds = [...new Set(body.lines.map((l) => l.itemId))];
  if (itemIds.length !== body.lines.length) throw badRequest('Each item can appear only once', { lines: 'Each item can appear only once' });
  const found = await tx.select({ id: items.id, active: items.active }).from(items).where(inArray(items.id, itemIds));
  if (found.length !== itemIds.length || found.some((i) => !i.active)) throw badRequest('One of the items is no longer available', { lines: 'One of the items is no longer available' });
  const number = supplyNumber(await nextSeq(tx, 'supply_number_seq'));
  const approveNow = !!opts.approve;
  const [row] = await tx
    .insert(supplyRequests)
    .values({
      number,
      locationId: loc.id,
      status: approveNow ? 'approved' : 'submitted',
      priority: body.priority,
      neededBy: body.neededBy ?? null,
      note: body.note ?? null,
      raisedByHq: opts.raisedByHq,
      requestedBy: actor.userId,
      ...(approveNow ? { decidedBy: actor.userId, decidedAt: new Date() } : {}),
    })
    .returning();
  await tx.insert(supplyRequestLines).values(
    body.lines.map((l, i) => ({ requestId: row!.id, itemId: l.itemId, position: i, qtyRequested: l.quantity, qtyApproved: approveNow ? l.quantity : null })),
  );
  await addEvent(tx, row!.id, actor.userId, 'submitted', { body: body.note ?? null, data: { lines: body.lines.length, raisedByHq: opts.raisedByHq } });
  if (approveNow) await addEvent(tx, row!.id, actor.userId, 'approved', { data: { all: true } });
  await audit(tx, actor, { action: approveNow ? 'supply.created_approved' : 'supply.submitted', entityType: 'supply_request', entityId: row!.id, summary: `${number} ${loc.name}` });
  const params = { number, shop: loc.name };
  if (approveNow) {
    await notifyMany(tx, await usersWithPermissionFor(tx, 'fulfilment.manage', loc), actor.userId, {
      kind: 'supply_to_ship',
      title: `${number}: ready to ship to ${loc.name}`,
      link: hqLink(row!.id),
      eventKey: `supply:${row!.id}:to_ship`,
      params,
    });
  } else {
    await notifyMany(tx, await usersWithPermissionFor(tx, 'request.queue', loc), actor.userId, {
      kind: 'supply_new',
      title: `New materials request ${number} from ${loc.name}`,
      link: hqLink(row!.id),
      eventKey: `supply:${row!.id}:new`,
      params,
    });
  }
  return row!;
}

/** The full request as one shop or head office sees it. Internal notes and stock figures are for HQ only. */
export async function requestDetail(db: AppContext['db'], actor: Actor, id: string) {
  const { req, loc, access } = await loadRequest(db, actor, id);
  const requester = aliasedTable(users, 'requester');
  const decider = aliasedTable(users, 'decider');
  const [names] = await db
    .select({ requestedByName: requester.name, decidedByName: decider.name })
    .from(supplyRequests)
    .leftJoin(requester, eq(requester.id, supplyRequests.requestedBy))
    .leftJoin(decider, eq(decider.id, supplyRequests.decidedBy))
    .where(eq(supplyRequests.id, req.id));
  const lines = await db
    .select({
      id: supplyRequestLines.id,
      itemId: items.id,
      code: items.code,
      name: items.name,
      kind: items.kind,
      unit: items.unit,
      category: items.category,
      warehouseStock: items.warehouseStock,
      qtyRequested: supplyRequestLines.qtyRequested,
      qtyApproved: supplyRequestLines.qtyApproved,
      decisionReason: supplyRequestLines.decisionReason,
      qtyShipped: supplyRequestLines.qtyShipped,
      qtyReceived: supplyRequestLines.qtyReceived,
      qtyIssue: supplyRequestLines.qtyIssue,
      qtyWrittenOff: supplyRequestLines.qtyWrittenOff,
    })
    .from(supplyRequestLines)
    .innerJoin(items, eq(items.id, supplyRequestLines.itemId))
    .where(eq(supplyRequestLines.requestId, req.id))
    .orderBy(asc(supplyRequestLines.position));
  const reserved = access.hq ? await reservedByItem(db, lines.map((l) => l.itemId)) : new Map<string, number>();
  const shipper = aliasedTable(users, 'shipper');
  const receiver = aliasedTable(users, 'receiver');
  const shipRows = await db
    .select({
      id: shipments.id,
      number: shipments.number,
      status: shipments.status,
      carrier: shipments.carrier,
      tracking: shipments.tracking,
      ddtNumber: shipments.ddtNumber,
      note: shipments.note,
      shippedAt: shipments.shippedAt,
      shippedByName: shipper.name,
      receivedAt: shipments.receivedAt,
      receivedByName: receiver.name,
      receiptNote: shipments.receiptNote,
      hasIssue: shipments.hasIssue,
    })
    .from(shipments)
    .leftJoin(shipper, eq(shipper.id, shipments.shippedBy))
    .leftJoin(receiver, eq(receiver.id, shipments.receivedBy))
    .where(eq(shipments.requestId, req.id))
    .orderBy(asc(shipments.shippedAt));
  const shipLines = shipRows.length
    ? await db
        .select({ id: shipmentLines.id, shipmentId: shipmentLines.shipmentId, lineId: shipmentLines.lineId, quantity: shipmentLines.quantity, qtyAccepted: shipmentLines.qtyAccepted })
        .from(shipmentLines)
        .where(inArray(shipmentLines.shipmentId, shipRows.map((s) => s.id)))
    : [];
  const events = await db
    .select({ id: supplyEvents.id, kind: supplyEvents.kind, body: supplyEvents.body, internal: supplyEvents.internal, data: supplyEvents.data, createdAt: supplyEvents.createdAt, actorId: supplyEvents.actorId, actorName: users.name })
    .from(supplyEvents)
    .leftJoin(users, eq(users.id, supplyEvents.actorId))
    .where(and(eq(supplyEvents.requestId, req.id), access.hq ? sql`true` : eq(supplyEvents.internal, false)))
    .orderBy(asc(supplyEvents.createdAt));
  const photos = await avatarUrls(db);
  const anyShipped = lines.some((l) => l.qtyShipped > 0);
  return {
    ...req,
    ...names,
    location: {
      id: loc.id,
      code: loc.code,
      name: loc.name,
      status: loc.status,
      addressLine: loc.addressLine,
      town: loc.town,
      postcode: loc.postcode,
      province: loc.province,
      phone: loc.phone,
      managerName: loc.managerName,
    },
    lines: lines.map((l) => {
      const res = reserved.get(l.itemId) ?? 0;
      const base = { ...l, toShip: Math.max((l.qtyApproved ?? 0) - l.qtyShipped, 0) };
      if (!access.hq) {
        const { warehouseStock: _w, ...rest } = base;
        void _w;
        return rest;
      }
      return { ...base, reserved: res, available: l.warehouseStock - res };
    }),
    shipments: shipRows.map((s) => ({ ...s, lines: shipLines.filter((x) => x.shipmentId === s.id) })),
    events: events.map((e) => ({ ...e, avatarUrl: e.actorId ? (photos.get(e.actorId) ?? null) : null })),
    can: {
      decide: access.approve && req.status === 'submitted',
      ship: access.ship && (req.status === 'approved' || req.status === 'in_delivery') && lines.some((l) => (l.qtyApproved ?? 0) > l.qtyShipped),
      receive: (access.centre || access.hq) && shipRows.some((s) => s.status === 'in_transit'),
      resolveIssues: access.approve && lines.some((l) => l.qtyIssue > 0),
      cancel: !anyShipped && ((access.approve && (req.status === 'submitted' || req.status === 'approved')) || (access.centre && req.status === 'submitted')),
      comment: true,
      internal: access.hq,
    },
    viewer: access.hq ? 'hq' : 'centre',
  };
}

export function registerRequestRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db } = ctx;

  /** Head-office queue: every shop request the viewer covers (approvers and the warehouse). */
  r.get(
    '/api/supply-requests',
    {
      schema: {
        querystring: z.object({
          status: z.enum([...SUPPLY_STATUSES, 'open', 'todo', 'issues', 'all']).optional(),
          locationId: uuid.optional(),
          q: z.string().trim().max(100).optional(),
        }),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      if (!hasPermission(actor, 'request.queue') && !hasPermission(actor, 'fulfilment.manage')) throw forbidden();
      const scope = or(locationScopeCondition(actor, 'request.queue', locations), locationScopeCondition(actor, 'fulfilment.manage', locations))!;
      const approve = hasPermission(actor, 'request.queue');
      const ship = hasPermission(actor, 'fulfilment.manage');
      const conds = [scope];
      const st = req.query.status ?? 'todo';
      const issueCond = sql`exists (select 1 from ${supplyRequestLines} where ${supplyRequestLines.requestId} = ${supplyRequests.id} and ${supplyRequestLines.qtyIssue} > 0)`;
      const todoParts = [];
      if (approve) todoParts.push(eq(supplyRequests.status, 'submitted'), issueCond);
      if (ship)
        todoParts.push(
          sql`(${supplyRequests.status} in ('approved','in_delivery') and exists (select 1 from ${supplyRequestLines} where ${supplyRequestLines.requestId} = ${supplyRequests.id} and coalesce(${supplyRequestLines.qtyApproved},0) > ${supplyRequestLines.qtyShipped}))`,
        );
      if (st === 'todo') conds.push(todoParts.length ? or(...todoParts)! : sql`false`);
      else if (st === 'open') conds.push(inArray(supplyRequests.status, ['submitted', 'approved', 'in_delivery']));
      else if (st === 'issues') conds.push(issueCond);
      else if (st !== 'all') conds.push(eq(supplyRequests.status, st));
      if (req.query.locationId) conds.push(eq(supplyRequests.locationId, req.query.locationId));
      if (req.query.q) {
        const like = `%${req.query.q}%`;
        conds.push(or(ilike(supplyRequests.number, like), ilike(locations.name, like), ilike(locations.code, like), ilike(locations.town, like))!);
      }
      const rows = await listRequests(db, and(...conds)!);
      // Tab counts, within the same scope.
      const countRow = (cond: ReturnType<typeof sql>) =>
        db
          .select({ n: sql<number>`count(*)::int` })
          .from(supplyRequests)
          .innerJoin(locations, eq(locations.id, supplyRequests.locationId))
          .where(and(scope, cond))
          .then((x) => x[0]!.n);
      const [todo, open, issues, submitted] = await Promise.all([
        countRow(todoParts.length ? or(...todoParts)! : sql`false`),
        countRow(sql`${supplyRequests.status} in ('submitted','approved','in_delivery')`),
        countRow(issueCond),
        countRow(sql`${supplyRequests.status} = 'submitted'`),
      ]);
      return { items: rows, counts: { todo, open, issues, submitted }, can: { approve, ship } };
    },
  );

  r.post(
    '/api/supply-requests',
    { schema: { body: NewRequestBody.extend({ locationId: uuid, approve: z.boolean().optional() }) } },
    async (req) => {
      const actor = actorOf(req);
      const [loc] = await db.select().from(locations).where(eq(locations.id, req.body.locationId));
      if (!loc || !canOnLocation(actor, loc, 'request.queue')) throw notFound();
      const { locationId: _l, approve, ...body } = req.body;
      void _l;
      return db.transaction((tx) => createSupplyRequest(tx, actor, loc, body, { raisedByHq: true, approve }));
    },
  );

  r.get('/api/supply-requests/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => requestDetail(db, actorOf(req), req.params.id));

  /** Approve, reduce or decline each line (brief section 7). Declining everything rejects the request. */
  r.post(
    '/api/supply-requests/:id/decision',
    {
      schema: {
        params: z.object({ id: uuid }),
        body: z.object({
          lockVersion: z.number().int().optional(),
          note: optText(2000),
          lines: z.array(z.object({ lineId: uuid, qtyApproved: z.number().int().min(0).max(MAX_QTY_PER_LINE), reason: optText(300) })).min(1),
        }),
      },
    },
    async (req, reply) => {
      const actor = actorOf(req);
      const result = await runIdempotent(db, actor, `supply-decision:${req.params.id}`, idempotencyKey(req), async (tx) => {
        const { req: sr, loc, access } = await loadRequest(tx, actor, req.params.id, true);
        if (!access.approve) throw forbidden();
        if (sr.status !== 'submitted') throw conflict('This request has already been decided');
        if (req.body.lockVersion !== undefined && req.body.lockVersion !== sr.lockVersion) throw conflict();
        const lines = await tx.select().from(supplyRequestLines).where(eq(supplyRequestLines.requestId, sr.id));
        const byId = new Map(req.body.lines.map((l) => [l.lineId, l]));
        const fields: Record<string, string> = {};
        lines.forEach((l, i) => {
          const d = byId.get(l.id);
          if (!d) fields[`lines.${i}`] = 'Decide every line';
          else if (d.qtyApproved > l.qtyRequested) fields[`lines.${i}.qtyApproved`] = 'Cannot approve more than requested';
          else if (d.qtyApproved < l.qtyRequested && !d.reason) fields[`lines.${i}.reason`] = 'Say why you reduce or decline this line';
        });
        if (Object.keys(fields).length) throw badRequest('Check the highlighted lines', fields);
        let totalApproved = 0;
        for (const l of lines) {
          const d = byId.get(l.id)!;
          totalApproved += d.qtyApproved;
          await tx
            .update(supplyRequestLines)
            .set({ qtyApproved: d.qtyApproved, decisionReason: d.qtyApproved < l.qtyRequested ? (d.reason ?? null) : null })
            .where(eq(supplyRequestLines.id, l.id));
        }
        const status: SupplyStatus = totalApproved > 0 ? 'approved' : 'rejected';
        const reduced = lines.some((l) => byId.get(l.id)!.qtyApproved < l.qtyRequested);
        await tx
          .update(supplyRequests)
          .set({
            status,
            decidedBy: actor.userId,
            decidedAt: new Date(),
            decisionNote: req.body.note ?? null,
            closedAt: status === 'rejected' ? new Date() : null,
            updatedAt: new Date(),
            lockVersion: sql`${supplyRequests.lockVersion} + 1`,
          })
          .where(eq(supplyRequests.id, sr.id));
        await addEvent(tx, sr.id, actor.userId, status, { body: req.body.note ?? null, data: { reduced } });
        await audit(tx, actor, { action: `supply.${status}`, entityType: 'supply_request', entityId: sr.id, summary: sr.number, data: { reduced } });
        const params = { number: sr.number, shop: loc.name, status };
        const shopUsers = await usersWithPermissionFor(tx, 'centre.workspace', loc);
        await notifyMany(tx, shopUsers, actor.userId, { kind: status === 'approved' ? 'supply_approved' : 'supply_rejected', title: `${sr.number} ${status}`, link: centreLink(sr.id), eventKey: `supply:${sr.id}:decided`, params });
        if (sr.requestedBy && !shopUsers.includes(sr.requestedBy) && sr.requestedBy !== actor.userId)
          await notifyMany(tx, [sr.requestedBy], actor.userId, { kind: status === 'approved' ? 'supply_approved' : 'supply_rejected', title: `${sr.number} ${status}`, link: hqLink(sr.id), eventKey: `supply:${sr.id}:decided`, params });
        if (status === 'approved')
          await notifyMany(tx, await usersWithPermissionFor(tx, 'fulfilment.manage', loc), actor.userId, {
            kind: 'supply_to_ship',
            title: `${sr.number}: ready to ship to ${loc.name}`,
            link: hqLink(sr.id),
            eventKey: `supply:${sr.id}:to_ship`,
            params,
          });
        return { status: 200, body: { id: sr.id, status } };
      });
      return reply.code(result.status).send(result.body);
    },
  );

  /** One shipment: any part of the approved balance, from warehouse stock (brief section 7, dispatch). */
  r.post(
    '/api/supply-requests/:id/shipments',
    {
      schema: {
        params: z.object({ id: uuid }),
        body: z.object({
          lines: z.array(z.object({ lineId: uuid, quantity: z.number().int().min(0).max(MAX_QTY_PER_LINE) })).min(1),
          carrier: optText(80),
          tracking: optText(120),
          ddtNumber: optText(60),
          note: optText(1000),
        }),
      },
    },
    async (req, reply) => {
      const actor = actorOf(req);
      const result = await runIdempotent(db, actor, `supply-ship:${req.params.id}`, idempotencyKey(req), async (tx) => {
        const { req: sr, loc, access } = await loadRequest(tx, actor, req.params.id, true);
        if (!access.ship) throw forbidden();
        if (sr.status !== 'approved' && sr.status !== 'in_delivery') throw conflict('Only approved requests can be shipped');
        const lines = await tx.select().from(supplyRequestLines).where(eq(supplyRequestLines.requestId, sr.id));
        const wanted = req.body.lines.filter((l) => l.quantity > 0);
        if (!wanted.length) throw badRequest('Enter at least one quantity to ship', { lines: 'Enter at least one quantity to ship' });
        const fields: Record<string, string> = {};
        for (const w of wanted) {
          const l = lines.find((x) => x.id === w.lineId);
          const idx = req.body.lines.indexOf(w);
          if (!l) fields[`lines.${idx}`] = 'Unknown line';
          else if (w.quantity > (l.qtyApproved ?? 0) - l.qtyShipped) fields[`lines.${idx}.quantity`] = `At most ${(l.qtyApproved ?? 0) - l.qtyShipped}`;
        }
        if (Object.keys(fields).length) throw badRequest('A line cannot ship more than its approved balance', fields);
        const number = shipmentNumber(await nextSeq(tx, 'shipment_number_seq'));
        const [shp] = await tx
          .insert(shipments)
          .values({ number, requestId: sr.id, carrier: req.body.carrier ?? null, tracking: req.body.tracking ?? null, ddtNumber: req.body.ddtNumber ?? null, note: req.body.note ?? null, shippedBy: actor.userId })
          .returning();
        for (const w of wanted) {
          const l = lines.find((x) => x.id === w.lineId)!;
          await tx.insert(shipmentLines).values({ shipmentId: shp!.id, lineId: l.id, quantity: w.quantity });
          await tx.update(supplyRequestLines).set({ qtyShipped: l.qtyShipped + w.quantity }).where(eq(supplyRequestLines.id, l.id));
          await moveStock(tx, { itemId: l.itemId, locationId: null, kind: 'dispatch', quantity: -w.quantity, requestId: sr.id, shipmentId: shp!.id, reason: number, actorId: actor.userId });
        }
        const status = await recomputeStatus(tx, sr.id);
        const units = wanted.reduce((s, w) => s + w.quantity, 0);
        await addEvent(tx, sr.id, actor.userId, 'shipped', { data: { shipment: number, units, carrier: req.body.carrier ?? null, tracking: req.body.tracking ?? null, ddt: req.body.ddtNumber ?? null } });
        await audit(tx, actor, { action: 'supply.shipped', entityType: 'shipment', entityId: shp!.id, summary: `${number} for ${sr.number}`, data: { units } });
        const params = { number: sr.number, shipment: number, shop: loc.name };
        await notifyMany(tx, await usersWithPermissionFor(tx, 'centre.workspace', loc), actor.userId, {
          kind: 'supply_shipped',
          title: `${sr.number}: shipment ${number} is on its way`,
          link: centreLink(sr.id),
          eventKey: `supply:${shp!.id}:shipped`,
          params,
        });
        return { status: 201, body: { id: shp!.id, number, requestStatus: status } };
      });
      return reply.code(result.status).send(result.body);
    },
  );

  /**
   * The shop confirms what arrived. Missing or damaged units stay open on the request until head office
   * sends them again or writes them off. Repeating the same confirmation changes nothing.
   */
  r.post(
    '/api/shipments/:id/receipt',
    {
      schema: {
        params: z.object({ id: uuid }),
        body: z.object({ lines: z.array(z.object({ shipmentLineId: uuid, qtyAccepted: z.number().int().min(0).max(MAX_QTY_PER_LINE) })).min(1), note: optText(1000) }),
      },
    },
    async (req, reply) => {
      const actor = actorOf(req);
      const result = await runIdempotent(db, actor, `supply-receipt:${req.params.id}`, idempotencyKey(req), async (tx) => {
        const [shp] = await tx.select().from(shipments).where(eq(shipments.id, req.params.id)).for('update');
        if (!shp) throw notFound();
        const { req: sr, loc, access } = await loadRequest(tx, actor, shp.requestId, true);
        if (!access.centre && !access.hq) throw notFound();
        if (shp.status !== 'in_transit') throw conflict('This delivery has already been confirmed');
        const sl = await tx.select().from(shipmentLines).where(eq(shipmentLines.shipmentId, shp.id));
        const byId = new Map(req.body.lines.map((l) => [l.shipmentLineId, l.qtyAccepted]));
        const fields: Record<string, string> = {};
        sl.forEach((x, i) => {
          const acc = byId.get(x.id);
          if (acc === undefined) fields[`lines.${i}`] = 'Confirm every line';
          else if (acc > x.quantity) fields[`lines.${i}.qtyAccepted`] = `At most ${x.quantity}`;
        });
        if (Object.keys(fields).length) throw badRequest('Check the quantities', fields);
        let short = 0;
        for (const x of sl) {
          const acc = byId.get(x.id)!;
          short += x.quantity - acc;
          await tx.update(shipmentLines).set({ qtyAccepted: acc }).where(eq(shipmentLines.id, x.id));
          const [line] = await tx.select().from(supplyRequestLines).where(eq(supplyRequestLines.id, x.lineId));
          await tx
            .update(supplyRequestLines)
            .set({ qtyReceived: line!.qtyReceived + acc, qtyIssue: line!.qtyIssue + (x.quantity - acc) })
            .where(eq(supplyRequestLines.id, x.lineId));
          if (acc > 0) await moveStock(tx, { itemId: line!.itemId, locationId: loc.id, kind: 'receipt', quantity: acc, requestId: sr.id, shipmentId: shp.id, reason: shp.number, actorId: actor.userId });
        }
        await tx
          .update(shipments)
          .set({ status: 'received', receivedBy: actor.userId, receivedAt: new Date(), receiptNote: req.body.note ?? null, hasIssue: short > 0 })
          .where(eq(shipments.id, shp.id));
        const status = await recomputeStatus(tx, sr.id);
        await addEvent(tx, sr.id, actor.userId, short > 0 ? 'received_with_issue' : 'received', { body: req.body.note ?? null, data: { shipment: shp.number, short } });
        await audit(tx, actor, { action: short > 0 ? 'supply.received_with_issue' : 'supply.received', entityType: 'shipment', entityId: shp.id, summary: shp.number, data: { short } });
        if (short > 0)
          await notifyMany(tx, await usersWithPermissionFor(tx, 'request.queue', loc), actor.userId, {
            kind: 'supply_issue',
            title: `${sr.number}: ${short} units missing or damaged at ${loc.name}`,
            link: hqLink(sr.id),
            eventKey: `supply:${shp.id}:issue`,
            params: { number: sr.number, shop: loc.name, count: short },
          });
        return { status: 200, body: { id: shp.id, requestStatus: status, short } };
      });
      return reply.code(result.status).send(result.body);
    },
  );

  /** Missing or damaged units: send them again, or write them off with a reason. */
  r.post(
    '/api/supply-requests/:id/lines/:lineId/issue',
    { schema: { params: z.object({ id: uuid, lineId: uuid }), body: z.object({ action: z.enum(['reship', 'write_off']), note: optText(500) }) } },
    async (req) => {
      const actor = actorOf(req);
      return db.transaction(async (tx) => {
        const { req: sr, access } = await loadRequest(tx, actor, req.params.id, true);
        if (!access.approve) throw forbidden();
        const [line] = await tx.select().from(supplyRequestLines).where(and(eq(supplyRequestLines.id, req.params.lineId), eq(supplyRequestLines.requestId, sr.id)));
        if (!line) throw notFound();
        if (line.qtyIssue === 0) throw conflict('Nothing is open on this line');
        if (req.body.action === 'write_off' && !req.body.note) throw badRequest('Say why', { note: 'Say why these units are written off' });
        await tx
          .update(supplyRequestLines)
          .set(
            req.body.action === 'reship'
              ? { qtyShipped: line.qtyShipped - line.qtyIssue, qtyIssue: 0 }
              : { qtyWrittenOff: line.qtyWrittenOff + line.qtyIssue, qtyIssue: 0 },
          )
          .where(eq(supplyRequestLines.id, line.id));
        const status = await recomputeStatus(tx, sr.id);
        await addEvent(tx, sr.id, actor.userId, req.body.action === 'reship' ? 'issue_reship' : 'issue_written_off', { body: req.body.note ?? null, data: { units: line.qtyIssue } });
        await audit(tx, actor, { action: `supply.issue_${req.body.action}`, entityType: 'supply_request', entityId: sr.id, summary: sr.number, data: { lineId: line.id, units: line.qtyIssue } });
        return { ok: true, status };
      });
    },
  );

  r.post(
    '/api/supply-requests/:id/cancel',
    { schema: { params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(3, 'Say why').max(500) }) } },
    async (req) => {
      const actor = actorOf(req);
      return db.transaction(async (tx) => {
        const { req: sr, loc, access } = await loadRequest(tx, actor, req.params.id, true);
        const lines = await tx.select({ shipped: supplyRequestLines.qtyShipped }).from(supplyRequestLines).where(eq(supplyRequestLines.requestId, sr.id));
        const allowed =
          !lines.some((l) => l.shipped > 0) &&
          ((access.approve && (sr.status === 'submitted' || sr.status === 'approved')) || (access.centre && sr.status === 'submitted'));
        if (!allowed) throw conflict('This request can no longer be cancelled');
        await tx
          .update(supplyRequests)
          .set({ status: 'cancelled', closedAt: new Date(), updatedAt: new Date(), lockVersion: sql`${supplyRequests.lockVersion} + 1` })
          .where(eq(supplyRequests.id, sr.id));
        await addEvent(tx, sr.id, actor.userId, 'cancelled', { body: req.body.reason });
        await audit(tx, actor, { action: 'supply.cancelled', entityType: 'supply_request', entityId: sr.id, summary: sr.number, data: { reason: req.body.reason } });
        const others = access.hq ? await usersWithPermissionFor(tx, 'centre.workspace', loc) : await usersWithPermissionFor(tx, 'request.queue', loc);
        await notifyMany(tx, others, actor.userId, {
          kind: 'supply_cancelled',
          title: `${sr.number} cancelled`,
          link: access.hq ? centreLink(sr.id) : hqLink(sr.id),
          eventKey: `supply:${sr.id}:cancelled`,
          params: { number: sr.number, shop: loc.name },
        });
        return { ok: true };
      });
    },
  );

  r.post(
    '/api/supply-requests/:id/comments',
    { schema: { params: z.object({ id: uuid }), body: z.object({ body: z.string().trim().min(1).max(2000), internal: z.boolean().default(false) }) } },
    async (req) => {
      const actor = actorOf(req);
      return db.transaction(async (tx) => {
        const { req: sr, loc, access } = await loadRequest(tx, actor, req.params.id);
        // Internal remarks are for head office only (brief section 6).
        const internal = access.hq && req.body.internal;
        await addEvent(tx, sr.id, actor.userId, 'comment', { body: req.body.body, internal });
        await tx.update(supplyRequests).set({ updatedAt: new Date() }).where(eq(supplyRequests.id, sr.id));
        if (!internal) {
          const recipients = access.hq ? await usersWithPermissionFor(tx, 'centre.workspace', loc) : await usersWithPermissionFor(tx, 'request.queue', loc);
          await notifyMany(tx, recipients, actor.userId, {
            kind: 'supply_comment',
            title: `New message on ${sr.number}`,
            link: access.hq ? centreLink(sr.id) : hqLink(sr.id),
            eventKey: `supply:${sr.id}:comment:${Date.now()}`,
            params: { number: sr.number, shop: loc.name, name: actor.name },
          });
        }
        return { ok: true };
      });
    },
  );
}

/** List rows with their totals, shared by the head-office queue and the shop's own list. */
export async function listRequests(db: AppContext['db'], where: ReturnType<typeof and>) {
  const requester = aliasedTable(users, 'requester');
  return db
    .select({
      id: supplyRequests.id,
      number: supplyRequests.number,
      status: supplyRequests.status,
      priority: supplyRequests.priority,
      neededBy: supplyRequests.neededBy,
      raisedByHq: supplyRequests.raisedByHq,
      createdAt: supplyRequests.createdAt,
      updatedAt: supplyRequests.updatedAt,
      locationId: locations.id,
      locationCode: locations.code,
      locationName: locations.name,
      locationTown: locations.town,
      requestedByName: requester.name,
      lines: sql<number>`(select count(*)::int from ${supplyRequestLines} where ${supplyRequestLines.requestId} = ${supplyRequests.id})`,
      qtyRequested: sql<number>`(select coalesce(sum(${supplyRequestLines.qtyRequested}),0)::int from ${supplyRequestLines} where ${supplyRequestLines.requestId} = ${supplyRequests.id})`,
      qtyApproved: sql<number>`(select coalesce(sum(coalesce(${supplyRequestLines.qtyApproved},0)),0)::int from ${supplyRequestLines} where ${supplyRequestLines.requestId} = ${supplyRequests.id})`,
      qtyShipped: sql<number>`(select coalesce(sum(${supplyRequestLines.qtyShipped}),0)::int from ${supplyRequestLines} where ${supplyRequestLines.requestId} = ${supplyRequests.id})`,
      qtyReceived: sql<number>`(select coalesce(sum(${supplyRequestLines.qtyReceived}),0)::int from ${supplyRequestLines} where ${supplyRequestLines.requestId} = ${supplyRequests.id})`,
      qtyIssue: sql<number>`(select coalesce(sum(${supplyRequestLines.qtyIssue}),0)::int from ${supplyRequestLines} where ${supplyRequestLines.requestId} = ${supplyRequests.id})`,
      firstItem: sql<string | null>`(select ${items.name} from ${supplyRequestLines} join ${items} on ${items.id} = ${supplyRequestLines.itemId} where ${supplyRequestLines.requestId} = ${supplyRequests.id} order by ${supplyRequestLines.position} limit 1)`,
    })
    .from(supplyRequests)
    .innerJoin(locations, eq(locations.id, supplyRequests.locationId))
    .leftJoin(requester, eq(requester.id, supplyRequests.requestedBy))
    .where(where)
    .orderBy(sql`case when ${supplyRequests.priority} = 'urgent' and ${supplyRequests.status} in ('submitted','approved','in_delivery') then 0 else 1 end`, desc(supplyRequests.createdAt))
    .limit(300);
}
