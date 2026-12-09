import { and, asc, desc, eq, exists, ilike, inArray, isNotNull, ne, or, sql, type SQL } from 'drizzle-orm';
import {
  CONFIRMED_SALE_STATUSES,
  DELIVERY_DOC,
  DELIVERY_STAGE_STATUSES,
  DELIVERY_STAGES,
  ON_THE_WAY_STAGES,
  RESERVED_SALE_STATUSES,
  deliveryStage,
  devicesOf,
  earConfig,
  isDeliveryDelayed,
  saleStage,
  type DeliveryFilter,
  type DeliveryStage,
  type ReservationStatus,
  type SaleStage,
} from '@oto/shared';
import { z } from 'zod';
import type { Tx } from '../../db/client.js';
import { locations, patients, reservationDocuments, reservationLines, reservations } from '../../db/schema.js';
import { patientBrief } from '../care/common.js';
import { commissionByContract } from '../commissions/service.js';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** The filters of the sales register, shared by the screen and the exports (brief 7). */
export const SalesQuery = z.object({
  from: day.optional(),
  to: day.optional(),
  q: z.string().trim().max(80).optional(),
  model: z.string().trim().max(120).optional(),
  stage: z.enum(['reserved', 'confirmed', 'cancelled']).optional(),
  status: z
    .enum(['submitted', 'under_review', 'docs_required', 'approved', 'payment_pending', 'in_production', 'ready_to_ship', 'shipped', 'ready_for_delivery', 'delivered', 'cancelled'])
    .optional(),
  payment: z.enum(['unpaid', 'deposit', 'paid']).optional(),
  delivery: z.enum(['awaiting_production', 'in_production', 'shipped', 'ready', 'delivered', 'delayed']).optional(),
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  locationId: z.string().uuid().optional(),
});
export type SalesFilters = z.infer<typeof SalesQuery>;

/** The contract date of the register: when the facility first sent it, in the company's time zone. */
const contractDay = (tz: string) => sql`(${reservations.firstSubmittedAt} at time zone ${tz})::date`;

/** Conditions for the register's filters (the scope — facility or network — is added by the caller). */
export function salesConditions(f: SalesFilters, tz: string, today: string): SQL[] {
  const out: SQL[] = [isNotNull(reservations.number), ne(reservations.status, 'draft')];
  if (f.from) out.push(sql`${contractDay(tz)} >= ${f.from}`);
  if (f.to) out.push(sql`${contractDay(tz)} <= ${f.to}`);
  if (f.q) {
    const like = `%${f.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    out.push(or(ilike(reservations.number, like), ilike(patients.nameKey, like.toLowerCase()), ilike(patients.code, like), ilike(locations.name, like))!);
  }
  if (f.model) {
    out.push(
      exists(
        sql`(select 1 from ${reservationLines} where ${reservationLines.reservationId} = ${reservations.id} and ${reservationLines.kind} = 'hearing_aid' and coalesce(${reservationLines.model}, ${reservationLines.name}) = ${f.model})`,
      ),
    );
  }
  if (f.stage === 'reserved') out.push(inArray(reservations.status, [...RESERVED_SALE_STATUSES]));
  if (f.stage === 'confirmed') out.push(inArray(reservations.status, [...CONFIRMED_SALE_STATUSES]));
  if (f.stage === 'cancelled') out.push(eq(reservations.status, 'cancelled'));
  if (f.status) out.push(eq(reservations.status, f.status));
  if (f.payment) out.push(eq(reservations.paymentStatus, f.payment));
  if (f.delivery) out.push(deliveryCondition(f.delivery, today));
  return out;
}

export function deliveryCondition(filter: DeliveryFilter, today: string): SQL {
  if (filter === 'delayed') {
    const open = ON_THE_WAY_STAGES.flatMap((s) => DELIVERY_STAGE_STATUSES[s]);
    return and(inArray(reservations.status, [...open]), isNotNull(reservations.expectedDeliveryOn), sql`${reservations.expectedDeliveryOn} < ${today}`)!;
  }
  return inArray(reservations.status, [...DELIVERY_STAGE_STATUSES[filter]]);
}

export interface SaleRow {
  id: string;
  number: string;
  contractDate: string | null;
  status: ReservationStatus;
  stage: SaleStage;
  delivery: DeliveryStage | null;
  delayed: boolean;
  expectedDeliveryOn: string | null;
  deliveredOn: string | null;
  patient: ReturnType<typeof patientBrief>;
  location: { id: string; name: string; code: string; town: string | null };
  models: string[];
  devices: number;
  ear: 'right' | 'left' | 'both' | null;
  accessories: number;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  paymentMethod: string | null;
  paymentStatus: string;
  depositReceivedCents: number;
  /** The facility's commission on the contract (estimated or earned); null when no rule applies. */
  commissionCents: number | null;
}

const MAX_ROWS = 5000;

/** The register's rows for the given conditions, newest contracts first. */
export async function saleRows(tx: Tx, where: SQL | undefined, tz: string, today: string): Promise<SaleRow[]> {
  const rows = await tx
    .select({ r: reservations, p: patients, l: { id: locations.id, name: locations.name, code: locations.code, town: locations.town }, contractDate: sql<string>`${contractDay(tz)}::text` })
    .from(reservations)
    .innerJoin(patients, eq(patients.id, reservations.patientId))
    .innerJoin(locations, eq(locations.id, reservations.locationId))
    .where(where)
    .orderBy(desc(reservations.firstSubmittedAt), desc(reservations.number))
    .limit(MAX_ROWS);
  const ids = rows.map((x) => x.r.id);
  const lines = ids.length
    ? await tx
        .select({ reservationId: reservationLines.reservationId, kind: reservationLines.kind, side: reservationLines.side, name: reservationLines.name, model: reservationLines.model, quantity: reservationLines.quantity })
        .from(reservationLines)
        .where(inArray(reservationLines.reservationId, ids))
        .orderBy(asc(reservationLines.sort))
    : [];
  const byRes = new Map<string, typeof lines>();
  for (const l of lines) byRes.set(l.reservationId, [...(byRes.get(l.reservationId) ?? []), l]);
  const commission = await commissionByContract(tx, ids);
  return rows.map(({ r, p, l, contractDate }) => {
    const mine = byRes.get(r.id) ?? [];
    const aids = mine.filter((x) => x.kind === 'hearing_aid');
    const snap = (r.patientSnapshot ?? {}) as { firstName?: string; lastName?: string };
    const status = r.status as ReservationStatus;
    return {
      id: r.id,
      number: r.number!,
      contractDate,
      status,
      stage: saleStage(status) ?? 'reserved',
      delivery: deliveryStage(status),
      delayed: isDeliveryDelayed(status, r.expectedDeliveryOn, today),
      expectedDeliveryOn: r.expectedDeliveryOn,
      deliveredOn: r.deliveredOn,
      patient: { ...patientBrief(p), firstName: snap.firstName ?? p.firstName, lastName: snap.lastName ?? p.lastName },
      location: l,
      models: [...new Set(aids.map((a) => a.model ?? a.name))],
      devices: aids.reduce((n, a) => n + devicesOf(a.side), 0),
      ear: earConfig(aids.map((a) => a.side)),
      accessories: mine.filter((x) => x.kind === 'accessory').reduce((n, a) => n + a.quantity, 0),
      subtotalCents: r.subtotalCents,
      discountCents: r.discountCents,
      totalCents: r.totalCents,
      paymentMethod: r.paymentMethod,
      paymentStatus: r.paymentStatus,
      depositReceivedCents: r.depositReceivedCents,
      commissionCents: commission.get(r.id) ?? null,
    };
  });
}

/** The headline figures of a set of rows: only confirmed sales count as sold (brief 7). */
export function salesSummary(rows: SaleRow[]) {
  const confirmed = rows.filter((r) => r.stage === 'confirmed');
  const reserved = rows.filter((r) => r.stage === 'reserved');
  const revenueCents = confirmed.reduce((s, r) => s + r.totalCents, 0);
  return {
    devices: confirmed.reduce((s, r) => s + r.devices, 0),
    confirmed: confirmed.length,
    revenueCents,
    averageCents: confirmed.length ? Math.round(revenueCents / confirmed.length) : 0,
    reserved: reserved.length,
    reservedCents: reserved.reduce((s, r) => s + r.totalCents, 0),
    cancelled: rows.filter((r) => r.stage === 'cancelled').length,
    delivered: confirmed.filter((r) => r.delivery === 'delivered').length,
    total: rows.length,
  };
}

/** Month by month and year by year, confirmed sales only (by contract date). */
export async function salesPerformance(tx: Tx, scope: SQL | undefined, tz: string, year: number) {
  const confirmed = inArray(reservations.status, [...CONFIRMED_SALE_STATUSES]);
  const devices = sql<number>`coalesce(sum((select coalesce(sum(case when ${reservationLines.side} = 'both' then 2 when ${reservationLines.side} in ('right','left') then 1 else 0 end), 0) from ${reservationLines} where ${reservationLines.reservationId} = ${reservations.id} and ${reservationLines.kind} = 'hearing_aid')), 0)::int`;
  const yearOf = sql<number>`extract(year from ${reservations.firstSubmittedAt} at time zone ${tz})::int`;
  const monthOf = sql<number>`extract(month from ${reservations.firstSubmittedAt} at time zone ${tz})::int`;
  const base = and(scope, confirmed, isNotNull(reservations.firstSubmittedAt));
  const [months, years] = await Promise.all([
    tx
      .select({ year: yearOf, month: monthOf, contracts: sql<number>`count(*)::int`, revenueCents: sql<number>`coalesce(sum(${reservations.totalCents}), 0)::bigint`, devices })
      .from(reservations)
      .innerJoin(locations, eq(locations.id, reservations.locationId))
      .where(and(base, sql`${yearOf} in (${year}, ${year - 1})`))
      // By position: the time zone is a query parameter, so the same expression written twice would not match.
      .groupBy(sql`1`, sql`2`),
    tx
      .select({ year: yearOf, contracts: sql<number>`count(*)::int`, revenueCents: sql<number>`coalesce(sum(${reservations.totalCents}), 0)::bigint`, devices })
      .from(reservations)
      .innerJoin(locations, eq(locations.id, reservations.locationId))
      .where(base)
      .groupBy(sql`1`)
      .orderBy(sql`1 desc`),
  ]);
  const series = (y: number) =>
    Array.from({ length: 12 }, (_, i) => {
      const m = months.find((x) => x.year === y && x.month === i + 1);
      return { month: i + 1, contracts: m?.contracts ?? 0, devices: m?.devices ?? 0, revenueCents: Number(m?.revenueCents ?? 0) };
    });
  return {
    year,
    monthly: series(year),
    previous: series(year - 1),
    years: years.map((y) => ({ year: y.year, contracts: y.contracts, devices: y.devices, revenueCents: Number(y.revenueCents) })),
  };
}

/** The hearing aid models sold in the scope, for the model filter. */
export async function soldModels(tx: Tx, scope: SQL | undefined): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ model: sql<string>`coalesce(${reservationLines.model}, ${reservationLines.name})` })
    .from(reservationLines)
    .innerJoin(reservations, eq(reservations.id, reservationLines.reservationId))
    .innerJoin(locations, eq(locations.id, reservations.locationId))
    .where(and(scope, eq(reservationLines.kind, 'hearing_aid'), isNotNull(reservations.number)));
  return rows.map((r) => r.model).sort((a, b) => a.localeCompare(b, 'it'));
}

// ---------------------------------------------------------------------------
// Deliveries (module 05)

export const DELIVERY_VIEWS = ['todo', 'transit', 'delayed', 'delivered', 'all'] as const;
export type DeliveryView = (typeof DELIVERY_VIEWS)[number];

export function deliveryViewCondition(view: DeliveryView, today: string): SQL {
  switch (view) {
    case 'todo':
      return eq(reservations.status, 'ready_for_delivery');
    case 'transit':
      return inArray(reservations.status, ['approved', 'payment_pending', 'in_production', 'ready_to_ship', 'shipped']);
    case 'delayed':
      return deliveryCondition('delayed', today);
    case 'delivered':
      return eq(reservations.status, 'delivered');
    default:
      return inArray(reservations.status, [...CONFIRMED_SALE_STATUSES]);
  }
}

export interface DeliveryRow {
  id: string;
  number: string;
  status: ReservationStatus;
  stage: DeliveryStage;
  delayed: boolean;
  patient: ReturnType<typeof patientBrief>;
  location: { id: string; name: string; code: string; town: string | null };
  devices: { lineId: string; name: string; model: string | null; side: string | null; serialRight: string | null; serialLeft: string | null }[];
  ear: 'right' | 'left' | 'both' | null;
  orderedOn: string | null;
  productionStartedAt: Date | null;
  shippedAt: Date | null;
  expectedDeliveryOn: string | null;
  deliveredOn: string | null;
  carrier: string | null;
  tracking: string | null;
  receiptPages: number;
  balanceCents: number;
}

export async function deliveryRows(tx: Tx, where: SQL | undefined, tz: string, today: string, limit = 400): Promise<DeliveryRow[]> {
  const rows = await tx
    .select({ r: reservations, p: patients, l: { id: locations.id, name: locations.name, code: locations.code, town: locations.town }, orderedOn: sql<string | null>`(${reservations.approvedAt} at time zone ${tz})::date::text` })
    .from(reservations)
    .innerJoin(patients, eq(patients.id, reservations.patientId))
    .innerJoin(locations, eq(locations.id, reservations.locationId))
    .where(where)
    // What needs the facility first, then the late ones, then by expected date; delivered ones newest first.
    .orderBy(
      sql`case when ${reservations.status} = 'ready_for_delivery' then 0 when ${reservations.status} = 'delivered' then 3 when ${reservations.expectedDeliveryOn} < ${today} then 1 else 2 end`,
      sql`case when ${reservations.status} = 'delivered' then null else ${reservations.expectedDeliveryOn} end asc nulls last`,
      desc(reservations.deliveredOn),
      desc(reservations.statusChangedAt),
    )
    .limit(limit);
  const ids = rows.map((x) => x.r.id);
  const [lines, receipts] = ids.length
    ? await Promise.all([
        tx.select().from(reservationLines).where(and(inArray(reservationLines.reservationId, ids), eq(reservationLines.kind, 'hearing_aid'))).orderBy(asc(reservationLines.sort)),
        tx
          .select({ reservationId: reservationDocuments.reservationId, n: sql<number>`count(*)::int` })
          .from(reservationDocuments)
          .where(and(inArray(reservationDocuments.reservationId, ids), eq(reservationDocuments.kind, DELIVERY_DOC)))
          .groupBy(reservationDocuments.reservationId),
      ])
    : [[], []];
  return rows.map(({ r, p, l, orderedOn }) => {
    const aids = lines.filter((x) => x.reservationId === r.id);
    const status = r.status as ReservationStatus;
    return {
      id: r.id,
      number: r.number!,
      status,
      stage: deliveryStage(status) ?? 'awaiting_production',
      delayed: isDeliveryDelayed(status, r.expectedDeliveryOn, today),
      patient: patientBrief(p),
      location: l,
      devices: aids.map((a) => ({ lineId: a.id, name: a.name, model: a.model, side: a.side, serialRight: a.serialRight, serialLeft: a.serialLeft })),
      ear: earConfig(aids.map((a) => a.side)),
      orderedOn,
      productionStartedAt: r.productionStartedAt,
      shippedAt: r.shippedAt,
      expectedDeliveryOn: r.expectedDeliveryOn,
      deliveredOn: r.deliveredOn,
      carrier: r.shippingCarrier,
      tracking: r.shippingTracking,
      receiptPages: receipts.find((x) => x.reservationId === r.id)?.n ?? 0,
      balanceCents: Math.max(0, r.totalCents - r.depositReceivedCents),
    };
  });
}

/** Hearing aids (devices) and contracts at each delivery stage, plus the late ones (brief 8). */
export async function deliveryCounts(tx: Tx, scope: SQL | undefined, today: string) {
  const devices = sql<number>`coalesce(sum((select coalesce(sum(case when ${reservationLines.side} = 'both' then 2 when ${reservationLines.side} in ('right','left') then 1 else 0 end), 0) from ${reservationLines} where ${reservationLines.reservationId} = ${reservations.id} and ${reservationLines.kind} = 'hearing_aid')), 0)::int`;
  const rows = await tx
    .select({ status: reservations.status, delayed: sql<boolean>`(${reservations.status} not in ('ready_for_delivery', 'delivered') and ${reservations.expectedDeliveryOn} is not null and ${reservations.expectedDeliveryOn} < ${today})`, contracts: sql<number>`count(*)::int`, devices })
    .from(reservations)
    .innerJoin(locations, eq(locations.id, reservations.locationId))
    .where(and(scope, inArray(reservations.status, [...CONFIRMED_SALE_STATUSES])))
    .groupBy(reservations.status, sql`2`);
  const out = Object.fromEntries([...DELIVERY_STAGES, 'delayed'].map((k) => [k, { devices: 0, contracts: 0 }])) as Record<DeliveryStage | 'delayed', { devices: number; contracts: number }>;
  for (const r of rows) {
    const stage = deliveryStage(r.status);
    if (!stage) continue;
    out[stage].devices += r.devices;
    out[stage].contracts += r.contracts;
    if (r.delayed) {
      out.delayed.devices += r.devices;
      out.delayed.contracts += r.contracts;
    }
  }
  return out;
}
