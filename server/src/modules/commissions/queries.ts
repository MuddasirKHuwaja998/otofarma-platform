import { and, desc, eq, ilike, inArray, isNotNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { COMMISSION_STATUSES, FROZEN_COMMISSION_STATUSES, type CommissionStatus } from '@oto/shared';
import { z } from 'zod';
import type { Tx } from '../../db/client.js';
import { commissionPayments, commissions, locations, patients, reservations, users } from '../../db/schema.js';
import type { RuleSnapshot } from './service.js';

export const CommissionQuery = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  status: z.enum([...COMMISSION_STATUSES, 'adjustments', 'earned', 'expected']).optional(),
  q: z.string().trim().max(80).optional(),
  locationId: z.string().uuid().optional(),
});
export type CommissionFilters = z.infer<typeof CommissionQuery>;

/**
 * The day a commission belongs to: when it accrued (or the adjustment was made); estimates by their contract date.
 * Filters, totals and charts all use it, so the same period always adds up the same way.
 */
export const periodDay = (tz: string) => sql`coalesce(${commissions.accruedOn}, (${reservations.firstSubmittedAt} at time zone ${tz})::date, (${commissions.createdAt} at time zone ${tz})::date)`;

const EARNED: readonly CommissionStatus[] = FROZEN_COMMISSION_STATUSES;

export function commissionConditions(f: CommissionFilters, tz: string, year: number): SQL[] {
  const day = periodDay(tz);
  const out: SQL[] = [sql`extract(year from ${day}) = ${year}`];
  if (f.month) out.push(sql`extract(month from ${day}) = ${f.month}`);
  if (f.status === 'adjustments') out.push(eq(commissions.kind, 'adjustment'));
  else if (f.status === 'earned') out.push(inArray(commissions.status, [...EARNED]));
  else if (f.status === 'expected') out.push(inArray(commissions.status, ['estimated', 'pending']));
  else if (f.status) out.push(eq(commissions.status, f.status));
  if (f.q) {
    const like = `%${f.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    out.push(or(ilike(commissions.number, like), ilike(reservations.number, like), ilike(patients.code, like), ilike(patients.nameKey, like.toLowerCase()), ilike(locations.name, like), ilike(commissionPayments.number, like))!);
  }
  return out;
}

export interface CommissionItem {
  id: string;
  number: string | null;
  kind: 'commission' | 'adjustment';
  status: CommissionStatus;
  location: { id: string; name: string; code: string; town: string | null };
  contract: { id: string; number: string | null; date: string | null; status: string; totalCents: number } | null;
  patient: { code: string; firstName: string; lastName: string } | null;
  products: string[];
  rule: RuleSnapshot | null;
  units: number;
  baseCents: number;
  amountCents: number;
  contractValueCents: number | null;
  periodOn: string;
  accruedOn: string | null;
  approvedAt: Date | null;
  payment: { id: string; number: string; status: string; paidOn: string | null; reference: string | null } | null;
  reason: string | null;
  cancelReason: string | null;
  relatedId: string | null;
  createdBy: string | null;
  lockVersion: number;
}

const MAX_ROWS = 5000;

export async function commissionRows(tx: Tx, where: SQL | undefined, tz: string, opts: { patientNames: boolean }): Promise<CommissionItem[]> {
  const rows = await tx
    .select({
      c: commissions,
      l: { id: locations.id, name: locations.name, code: locations.code, town: locations.town },
      r: { id: reservations.id, number: reservations.number, status: reservations.status, totalCents: reservations.totalCents, snapshot: reservations.patientSnapshot },
      contractDate: sql<string | null>`((${reservations.firstSubmittedAt} at time zone ${tz})::date)::text`,
      p: { code: patients.code, firstName: patients.firstName, lastName: patients.lastName },
      pay: { id: commissionPayments.id, number: commissionPayments.number, status: commissionPayments.status, paidOn: commissionPayments.paidOn, reference: commissionPayments.reference },
      periodOn: sql<string>`(${periodDay(tz)})::text`,
      createdByName: users.name,
    })
    .from(commissions)
    .innerJoin(locations, eq(locations.id, commissions.locationId))
    .leftJoin(reservations, eq(reservations.id, commissions.reservationId))
    .leftJoin(patients, eq(patients.id, reservations.patientId))
    .leftJoin(commissionPayments, eq(commissionPayments.id, commissions.paymentId))
    .leftJoin(users, eq(users.id, commissions.createdBy))
    .where(where)
    .orderBy(desc(sql`${periodDay(tz)}`), desc(commissions.createdAt), desc(commissions.number))
    .limit(MAX_ROWS);
  return rows.map(({ c, l, r, contractDate, p, pay, periodOn, createdByName }) => {
    const snap = (r?.snapshot ?? {}) as { firstName?: string; lastName?: string };
    const detail = (c.detail ?? []) as { name?: string }[];
    return {
      id: c.id,
      number: c.number,
      kind: c.kind as CommissionItem['kind'],
      status: c.status as CommissionStatus,
      location: l,
      contract: r?.id ? { id: r.id, number: r.number, date: contractDate, status: r.status, totalCents: r.totalCents } : null,
      patient: p?.code ? { code: p.code, firstName: opts.patientNames ? (snap.firstName ?? p.firstName) : '', lastName: opts.patientNames ? (snap.lastName ?? p.lastName) : '' } : null,
      products: [...new Set(detail.map((d) => d.name).filter((x): x is string => !!x))],
      rule: (c.ruleSnapshot as RuleSnapshot | null) ?? null,
      units: c.units,
      baseCents: c.baseCents,
      amountCents: c.amountCents,
      contractValueCents: c.contractValueCents,
      periodOn,
      accruedOn: c.accruedOn,
      approvedAt: c.approvedAt,
      payment: pay?.id ? { id: pay.id, number: pay.number, status: pay.status, paidOn: pay.paidOn, reference: pay.reference } : null,
      reason: c.reason,
      cancelReason: c.cancelReason,
      relatedId: c.relatedId,
      createdBy: createdByName ?? null,
      lockVersion: c.lockVersion,
    };
  });
}

export interface CommissionSummary {
  /** Not yet due: contracts with head office (estimated) or approved but not yet eligible (pending). */
  expectedCents: number;
  estimatedCents: number;
  pendingCents: number;
  /** Due: accrued, approved, awaiting payment and paid (adjustments included). */
  earnedCents: number;
  accruedCents: number;
  approvedCents: number;
  awaitingCents: number;
  paidCents: number;
  adjustmentsCents: number;
  cancelledCents: number;
  counts: Record<CommissionStatus, number>;
  adjustments: number;
  total: number;
}

export function commissionSummary(rows: Pick<CommissionItem, 'status' | 'kind' | 'amountCents'>[]): CommissionSummary {
  const sum = (s: CommissionStatus) => rows.filter((r) => r.status === s).reduce((t, r) => t + r.amountCents, 0);
  const counts = Object.fromEntries(COMMISSION_STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length])) as Record<CommissionStatus, number>;
  const s = {
    estimatedCents: sum('estimated'),
    pendingCents: sum('pending'),
    accruedCents: sum('accrued'),
    approvedCents: sum('approved'),
    awaitingCents: sum('awaiting_payment'),
    paidCents: sum('paid'),
    cancelledCents: sum('cancelled'),
  };
  const adj = rows.filter((r) => r.kind === 'adjustment' && r.status !== 'cancelled');
  return {
    ...s,
    expectedCents: s.estimatedCents + s.pendingCents,
    earnedCents: s.accruedCents + s.approvedCents + s.awaitingCents + s.paidCents,
    adjustmentsCents: adj.reduce((t, r) => t + r.amountCents, 0),
    adjustments: adj.length,
    counts,
    total: rows.length,
  };
}

/** Earned (accrued and later, adjustments included) month by month, this year and the one before, and per year. */
export async function commissionPerformance(tx: Tx, scope: SQL | undefined, paymentScope: SQL | undefined, tz: string, year: number) {
  const day = periodDay(tz);
  const earned = and(scope, inArray(commissions.status, [...EARNED]), isNotNull(commissions.accruedOn));
  const yearOf = sql<number>`extract(year from ${day})::int`;
  const monthOf = sql<number>`extract(month from ${day})::int`;
  const paidYear = sql<number>`extract(year from ${commissionPayments.paidOn})::int`;
  const paidMonth = sql<number>`extract(month from ${commissionPayments.paidOn})::int`;
  const [months, years, paid] = await Promise.all([
    tx
      .select({ year: yearOf, month: monthOf, cents: sql<number>`coalesce(sum(${commissions.amountCents}), 0)::bigint`, n: sql<number>`count(*)::int` })
      .from(commissions)
      .innerJoin(locations, eq(locations.id, commissions.locationId))
      .leftJoin(reservations, eq(reservations.id, commissions.reservationId))
      .where(and(earned, sql`${yearOf} in (${year}, ${year - 1})`))
      .groupBy(sql`1`, sql`2`),
    tx
      .select({ year: yearOf, cents: sql<number>`coalesce(sum(${commissions.amountCents}), 0)::bigint`, n: sql<number>`count(*)::int` })
      .from(commissions)
      .innerJoin(locations, eq(locations.id, commissions.locationId))
      .leftJoin(reservations, eq(reservations.id, commissions.reservationId))
      .where(earned)
      .groupBy(sql`1`)
      .orderBy(sql`1 desc`),
    tx
      .select({ month: paidMonth, cents: sql<number>`coalesce(sum(${commissionPayments.totalCents}), 0)::bigint` })
      .from(commissionPayments)
      .innerJoin(locations, eq(locations.id, commissionPayments.locationId))
      .where(and(paymentScope, eq(commissionPayments.status, 'paid'), sql`${paidYear} = ${year}`))
      .groupBy(sql`1`),
  ]);
  const series = (y: number) =>
    Array.from({ length: 12 }, (_, i) => {
      const m = months.find((x) => x.year === y && x.month === i + 1);
      return { month: i + 1, cents: Number(m?.cents ?? 0), count: m?.n ?? 0, paidCents: y === year ? Number(paid.find((p) => p.month === i + 1)?.cents ?? 0) : 0 };
    });
  return { year, monthly: series(year), previous: series(year - 1), years: years.map((y) => ({ year: y.year, cents: Number(y.cents), count: y.n })) };
}

export interface PaymentItem {
  id: string;
  number: string;
  status: string;
  location: { id: string; name: string; code: string; town: string | null };
  totalCents: number;
  count: number;
  paidOn: string | null;
  reference: string | null;
  note: string | null;
  createdAt: Date;
  createdBy: string | null;
  paidBy: string | null;
  cancelReason: string | null;
  from: string | null;
  to: string | null;
  lockVersion: number;
}

export async function paymentRows(tx: Tx, where: SQL | undefined, limit = 200): Promise<PaymentItem[]> {
  const rows = await tx
    .select({
      p: commissionPayments,
      l: { id: locations.id, name: locations.name, code: locations.code, town: locations.town },
      count: sql<number>`(select count(*)::int from ${commissions} where ${commissions.paymentId} = ${commissionPayments.id})`,
      from: sql<string | null>`(select min(c2.accrued_on)::text from ${commissions} c2 where c2.payment_id = ${commissionPayments.id})`,
      to: sql<string | null>`(select max(c3.accrued_on)::text from ${commissions} c3 where c3.payment_id = ${commissionPayments.id})`,
      createdBy: sql<string | null>`(select u.name from ${users} u where u.id = ${commissionPayments.createdBy})`,
      paidBy: sql<string | null>`(select u.name from ${users} u where u.id = ${commissionPayments.paidBy})`,
    })
    .from(commissionPayments)
    .innerJoin(locations, eq(locations.id, commissionPayments.locationId))
    .where(where)
    .orderBy(desc(commissionPayments.createdAt))
    .limit(limit);
  return rows.map(({ p, l, count, from, to, createdBy, paidBy }) => ({
    id: p.id,
    number: p.number,
    status: p.status,
    location: l,
    totalCents: p.totalCents,
    count,
    paidOn: p.paidOn,
    reference: p.reference,
    note: p.note,
    createdAt: p.createdAt,
    createdBy,
    paidBy,
    cancelReason: p.cancelReason,
    from,
    to,
    lockVersion: p.lockVersion,
  }));
}

/** Per facility, over the given commission rows: for head office's overview table. */
export function byFacility(rows: CommissionItem[]) {
  const map = new Map<string, { location: CommissionItem['location']; rows: CommissionItem[] }>();
  for (const r of rows) {
    const e = map.get(r.location.id) ?? { location: r.location, rows: [] };
    e.rows.push(r);
    map.set(r.location.id, e);
  }
  return [...map.values()]
    .map((e) => ({ location: e.location, ...commissionSummary(e.rows) }))
    .sort((a, b) => b.earnedCents - a.earnedCents || b.expectedCents - a.expectedCents || a.location.name.localeCompare(b.location.name));
}

/** Open work for head office: commissions to approve and approved ones not yet in a payment run. */
export async function hqCommissionCounts(tx: Tx, scope: SQL | undefined) {
  const [row] = await tx
    .select({
      toApprove: sql<number>`count(*) filter (where ${commissions.status} = 'accrued')::int`,
      toApproveCents: sql<number>`coalesce(sum(${commissions.amountCents}) filter (where ${commissions.status} = 'accrued'), 0)::bigint`,
      readyToPay: sql<number>`count(distinct ${commissions.locationId}) filter (where ${commissions.status} = 'approved')::int`,
      readyCents: sql<number>`coalesce(sum(${commissions.amountCents}) filter (where ${commissions.status} = 'approved'), 0)::bigint`,
      awaitingCents: sql<number>`coalesce(sum(${commissions.amountCents}) filter (where ${commissions.status} = 'awaiting_payment'), 0)::bigint`,
    })
    .from(commissions)
    .innerJoin(locations, eq(locations.id, commissions.locationId))
    .where(and(scope, ne(commissions.status, 'cancelled')));
  return { toApprove: row?.toApprove ?? 0, toApproveCents: Number(row?.toApproveCents ?? 0), readyToPay: row?.readyToPay ?? 0, readyCents: Number(row?.readyCents ?? 0), awaitingCents: Number(row?.awaitingCents ?? 0) };
}
