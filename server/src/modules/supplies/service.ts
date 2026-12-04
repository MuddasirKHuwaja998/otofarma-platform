import { and, eq, inArray, sql } from 'drizzle-orm';
import { OPEN_SUPPLY_STATUSES, regionForProvince, type SupplyStatus } from '@oto/shared';
import type { Db, Tx } from '../../db/client.js';
import { assignments, itemImages, items, locationStock, regions, stockMovements, supplyEvents, supplyRequestLines, supplyRequests, users } from '../../db/schema.js';
import { blocked } from '../../lib/errors.js';
import { notify, type NotifyInput } from '../../lib/platform.js';
import { roleHas, type Permission, type Role } from '@oto/shared';

type Conn = Db | Tx;

export async function nextSeq(tx: Tx, seq: 'location_code_seq' | 'item_code_seq' | 'supply_number_seq' | 'shipment_number_seq'): Promise<number> {
  const res = await tx.execute(sql.raw(`select nextval('${seq}')::int as n`));
  return Number((res.rows[0] as { n: number }).n);
}

export async function regionIdForProvince(tx: Conn, province: string | null | undefined): Promise<string | null> {
  const name = regionForProvince(province);
  if (!name) return null;
  const [row] = await tx.select({ id: regions.id }).from(regions).where(eq(regions.name, name));
  return row?.id ?? null;
}

export interface StockMove {
  itemId: string;
  /** Null for the central warehouse. */
  locationId: string | null;
  kind: 'restock' | 'count' | 'dispatch' | 'receipt' | 'correction';
  /** Signed change in units. */
  quantity: number;
  requestId?: string | null;
  shipmentId?: string | null;
  reason?: string | null;
  actorId: string | null;
}

/**
 * Applies one stock change and writes it to the ledger in the caller's transaction.
 * Stock never goes below zero: the caller gets a clear message instead.
 */
export async function moveStock(tx: Tx, m: StockMove): Promise<number> {
  let balance: number;
  if (m.locationId === null) {
    const [row] = await tx
      .update(items)
      .set({ warehouseStock: sql`${items.warehouseStock} + ${m.quantity}`, updatedAt: new Date() })
      .where(eq(items.id, m.itemId))
      .returning({ stock: items.warehouseStock, name: items.name });
    if (!row) throw blocked('This item no longer exists');
    if (row.stock < 0) throw blocked(`Not enough "${row.name}" in the warehouse`, { itemId: m.itemId, short: -row.stock });
    balance = row.stock;
  } else {
    const [row] = await tx
      .insert(locationStock)
      .values({ locationId: m.locationId, itemId: m.itemId, quantity: m.quantity, updatedBy: m.actorId })
      .onConflictDoUpdate({
        target: [locationStock.locationId, locationStock.itemId],
        set: { quantity: sql`${locationStock.quantity} + ${m.quantity}`, updatedBy: m.actorId, updatedAt: new Date() },
      })
      .returning({ quantity: locationStock.quantity });
    if (row!.quantity < 0) throw blocked('A shop cannot have fewer than zero units', { itemId: m.itemId });
    balance = row!.quantity;
  }
  if (m.quantity !== 0) {
    await tx.insert(stockMovements).values({
      itemId: m.itemId,
      locationId: m.locationId,
      kind: m.kind,
      quantity: m.quantity,
      balanceAfter: balance,
      requestId: m.requestId ?? null,
      shipmentId: m.shipmentId ?? null,
      reason: m.reason ?? null,
      actorId: m.actorId,
    });
  }
  return balance;
}

/**
 * Units promised but not yet shipped, per item: approved quantity less shipped, on open requests.
 * Available warehouse stock = on hand − reserved (brief section 7).
 */
export async function reservedByItem(db: Conn, itemIds?: string[]): Promise<Map<string, number>> {
  if (itemIds && itemIds.length === 0) return new Map();
  const rows = await db
    .select({
      itemId: supplyRequestLines.itemId,
      reserved: sql<number>`coalesce(sum(greatest(coalesce(${supplyRequestLines.qtyApproved}, 0) - ${supplyRequestLines.qtyShipped}, 0)), 0)::int`,
    })
    .from(supplyRequestLines)
    .innerJoin(supplyRequests, eq(supplyRequests.id, supplyRequestLines.requestId))
    .where(and(inArray(supplyRequests.status, ['approved', 'in_delivery']), itemIds ? inArray(supplyRequestLines.itemId, itemIds) : sql`true`))
    .groupBy(supplyRequestLines.itemId);
  return new Map(rows.map((r) => [r.itemId, Number(r.reserved)]));
}

/** After shipping or receiving: delivered once every approved unit is accounted for. */
export async function recomputeStatus(tx: Tx, requestId: string): Promise<SupplyStatus> {
  const lines = await tx.select().from(supplyRequestLines).where(eq(supplyRequestLines.requestId, requestId));
  const approved = lines.reduce((s, l) => s + (l.qtyApproved ?? 0), 0);
  const shipped = lines.reduce((s, l) => s + l.qtyShipped, 0);
  const accounted = lines.every((l) => l.qtyReceived + l.qtyWrittenOff >= (l.qtyApproved ?? 0));
  const status: SupplyStatus = approved > 0 && accounted ? 'delivered' : shipped > 0 ? 'in_delivery' : 'approved';
  await tx
    .update(supplyRequests)
    .set({
      status,
      closedAt: status === 'delivered' ? new Date() : null,
      updatedAt: new Date(),
      lockVersion: sql`${supplyRequests.lockVersion} + 1`,
    })
    .where(eq(supplyRequests.id, requestId));
  return status;
}

export async function addEvent(
  tx: Tx,
  requestId: string,
  actorId: string | null,
  kind: string,
  opts: { body?: string | null; internal?: boolean; data?: Record<string, unknown> } = {},
): Promise<void> {
  await tx.insert(supplyEvents).values({ requestId, actorId, kind, body: opts.body ?? null, internal: opts.internal ?? false, data: opts.data ?? null });
}

/** Active head-office users who hold a permission for a shop (by network, region or that shop). */
export async function usersWithPermissionFor(tx: Conn, permission: Permission, loc: { id: string; regionId: string | null }): Promise<string[]> {
  const rows = await tx
    .select({ userId: assignments.userId, role: assignments.role, scopeKind: assignments.scopeKind, scopeId: assignments.scopeId, validTo: assignments.validTo })
    .from(assignments)
    .innerJoin(users, eq(users.id, assignments.userId))
    .where(and(eq(users.status, 'active'), sql`${assignments.revokedAt} is null`, sql`${assignments.validFrom} <= current_date`, sql`(${assignments.validTo} is null or ${assignments.validTo} >= current_date)`));
  const ids = new Set<string>();
  for (const r of rows) {
    if (!roleHas(r.role as Role, permission)) continue;
    const covers = r.scopeKind === 'all' || (r.scopeKind === 'region' && r.scopeId === loc.regionId) || (r.scopeKind === 'location' && r.scopeId === loc.id);
    if (covers) ids.add(r.userId);
  }
  return [...ids];
}

export async function notifyMany(tx: Tx, userIds: string[], except: string | null, input: Omit<NotifyInput, 'eventKey'> & { eventKey: string }) {
  for (const id of new Set(userIds)) {
    if (id === except) continue;
    await notify(tx, id, input);
  }
}

export const isOpen = (status: string) => (OPEN_SUPPLY_STATUSES as readonly string[]).includes(status);

/** Versioned address of an uploaded item photo: a new photo gets a new URL, so browsers keep each one for good. */
export const itemImageUrl = (itemId: string, updatedAt: Date) => `/api/items/${itemId}/image?v=${updatedAt.getTime()}`;

/** Photo address for each item: an uploaded photo first, else the picture shipped with the app, else none. */
export async function itemImageUrls(db: Conn, rows: { id: string; imagePath: string | null }[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!rows.length) return out;
  const uploads = await db
    .select({ itemId: itemImages.itemId, updatedAt: itemImages.updatedAt })
    .from(itemImages)
    .where(inArray(itemImages.itemId, rows.map((r) => r.id)));
  const up = new Map(uploads.map((u) => [u.itemId, u.updatedAt]));
  for (const r of rows) {
    const u = up.get(r.id);
    if (u) out.set(r.id, itemImageUrl(r.id, u));
    else if (r.imagePath) out.set(r.id, r.imagePath);
  }
  return out;
}
