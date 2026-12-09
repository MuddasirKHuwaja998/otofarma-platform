import { and, asc, desc, eq, inArray, isNotNull, ne, sql, type SQL } from 'drizzle-orm';
import {
  FROZEN_COMMISSION_STATUSES,
  OPEN_COMMISSION_STATUSES,
  commissionNumber,
  commissionStatusFor,
  computeCommissions,
  type CommissionEligibility,
  type CommissionResult,
  type CommissionRuleInput,
  type CommissionStatus,
} from '@oto/shared';
import type { Tx } from '../../db/client.js';
import { commissionPayments, commissionRules, commissions, items, reservationEvents, reservationLines, reservations } from '../../db/schema.js';
import { todayIn } from '../../lib/platform.js';
import { nextSeq } from '../care/common.js';

export type RuleRow = typeof commissionRules.$inferSelect;
export type CommissionRow = typeof commissions.$inferSelect;
type ReservationRow = Pick<
  typeof reservations.$inferSelect,
  'id' | 'number' | 'locationId' | 'status' | 'paymentStatus' | 'subtotalCents' | 'discountCents' | 'totalCents' | 'firstSubmittedAt' | 'approvedAt' | 'deliveredOn' | 'cancelReason'
>;
type LineRow = Pick<typeof reservationLines.$inferSelect, 'id' | 'reservationId' | 'kind' | 'itemId' | 'side' | 'quantity' | 'unitCents' | 'vatRate' | 'name' | 'model'>;

const isFrozen = (s: string) => (FROZEN_COMMISSION_STATUSES as readonly string[]).includes(s);
const isOpen = (s: string) => (OPEN_COMMISSION_STATUSES as readonly string[]).includes(s);

export function ruleInput(r: RuleRow): CommissionRuleInput {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind as CommissionRuleInput['kind'],
    value: r.value,
    base: r.base as CommissionRuleInput['base'],
    products: r.products as CommissionRuleInput['products'],
    itemId: r.itemId,
    locationId: r.locationId,
    eligibility: r.eligibility as CommissionEligibility,
    validFrom: r.validFrom,
    validTo: r.validTo,
    promo: r.promo,
    active: r.active,
    createdAt: r.createdAt,
  };
}

/** The rule as it was applied, kept on the commission so later edits never change what was accrued. */
export interface RuleSnapshot {
  name: string;
  kind: string;
  value: number;
  base: string;
  products: string;
  itemId: string | null;
  itemName: string | null;
  locationId: string | null;
  eligibility: string;
  promo: boolean;
}

function snapshotOf(r: CommissionRuleInput, itemNames: Map<string, string>): RuleSnapshot {
  return {
    name: r.name,
    kind: r.kind,
    value: r.value,
    base: r.base,
    products: r.products,
    itemId: r.itemId,
    itemName: r.itemId ? (itemNames.get(r.itemId) ?? null) : null,
    locationId: r.locationId,
    eligibility: r.eligibility,
    promo: r.promo,
  };
}

// ---------------------------------------------------------------------------
// Planning: what the rules say a set of contracts should earn, compared with what is recorded

export type Operation =
  | { op: 'insert'; reservation: ReservationRow; result: CommissionResult; status: CommissionStatus }
  | { op: 'update'; row: CommissionRow; reservation: ReservationRow; result: CommissionResult; status: CommissionStatus }
  | { op: 'delete'; row: CommissionRow }
  | { op: 'cancel'; row: CommissionRow; reservation: ReservationRow };

interface Loaded {
  reservations: ReservationRow[];
  lines: Map<string, LineRow[]>;
  rows: Map<string, CommissionRow[]>;
}

async function loadContracts(tx: Tx, where: SQL): Promise<Loaded> {
  const res = await tx
    .select({
      id: reservations.id,
      number: reservations.number,
      locationId: reservations.locationId,
      status: reservations.status,
      paymentStatus: reservations.paymentStatus,
      subtotalCents: reservations.subtotalCents,
      discountCents: reservations.discountCents,
      totalCents: reservations.totalCents,
      firstSubmittedAt: reservations.firstSubmittedAt,
      approvedAt: reservations.approvedAt,
      deliveredOn: reservations.deliveredOn,
      cancelReason: reservations.cancelReason,
    })
    .from(reservations)
    .where(and(where, ne(reservations.status, 'draft'), isNotNull(reservations.number)));
  const ids = res.map((r) => r.id);
  const lines = new Map<string, LineRow[]>();
  const rows = new Map<string, CommissionRow[]>();
  if (!ids.length) return { reservations: res, lines, rows };
  for (let i = 0; i < ids.length; i += 2000) {
    const chunk = ids.slice(i, i + 2000);
    const [ls, cs] = await Promise.all([
      tx
        .select({
          id: reservationLines.id,
          reservationId: reservationLines.reservationId,
          kind: reservationLines.kind,
          itemId: reservationLines.itemId,
          side: reservationLines.side,
          quantity: reservationLines.quantity,
          unitCents: reservationLines.unitCents,
          vatRate: reservationLines.vatRate,
          name: reservationLines.name,
          model: reservationLines.model,
        })
        .from(reservationLines)
        .where(inArray(reservationLines.reservationId, chunk))
        .orderBy(asc(reservationLines.sort)),
      tx.select().from(commissions).where(and(inArray(commissions.reservationId, chunk), eq(commissions.kind, 'commission'))),
    ]);
    for (const l of ls) lines.set(l.reservationId, [...(lines.get(l.reservationId) ?? []), l]);
    for (const c of cs) rows.set(c.reservationId!, [...(rows.get(c.reservationId!) ?? []), c]);
  }
  return { reservations: res, lines, rows };
}

function contractDate(r: ReservationRow, tz: string) {
  return r.firstSubmittedAt ? todayIn(tz, r.firstSubmittedAt) : todayIn(tz);
}

/** What should change so the recorded commissions match the rules. Pure: nothing is written. */
export function plan(data: Loaded, rules: readonly CommissionRuleInput[], tz: string): Operation[] {
  const ops: Operation[] = [];
  const promoIds = new Set(rules.filter((r) => r.promo).map((r) => r.id));
  for (const res of data.reservations) {
    const rows = data.rows.get(res.id) ?? [];
    if (res.status === 'cancelled') {
      for (const row of rows) if (row.status !== 'cancelled') ops.push({ op: 'cancel', row, reservation: res });
      continue;
    }
    const lines = data.lines.get(res.id) ?? [];
    // Lines whose standard commission is settled: accrued or later, or cancelled by head office.
    const settled = new Set<string>();
    for (const row of rows) {
      if (row.status === 'cancelled' || isFrozen(row.status)) {
        const promo = (row.ruleSnapshot as RuleSnapshot | null)?.promo ?? (row.ruleId ? promoIds.has(row.ruleId) : false);
        if (!promo) for (const d of (row.detail ?? []) as { lineId?: string }[]) if (d.lineId) settled.add(d.lineId);
      }
    }
    const results = computeCommissions(
      {
        locationId: res.locationId,
        contractDate: contractDate(res, tz),
        subtotalCents: res.subtotalCents,
        discountCents: res.discountCents,
        lines: lines.map((l) => ({ id: l.id, kind: l.kind as 'hearing_aid' | 'accessory', itemId: l.itemId, side: l.side, quantity: l.quantity, unitCents: l.unitCents, vatRate: l.vatRate, name: l.model ?? l.name })),
      },
      rules,
      settled,
    );
    const seen = new Set<string>();
    for (const result of results) {
      seen.add(result.ruleId);
      const status = commissionStatusFor(res.status, result.eligibility, res.paymentStatus);
      if (!status || status === 'cancelled') continue;
      const row = rows.find((r) => r.ruleId === result.ruleId);
      if (!row) {
        ops.push({ op: 'insert', reservation: res, result, status });
        continue;
      }
      if (!isOpen(row.status)) continue;
      const same = row.status === status && row.amountCents === result.amountCents && row.baseCents === result.baseCents && row.units === result.units && row.contractValueCents === res.totalCents && JSON.stringify(row.detail) === JSON.stringify(result.lines);
      if (!same) ops.push({ op: 'update', row, reservation: res, result, status });
    }
    for (const row of rows) if (isOpen(row.status) && !seen.has(row.ruleId ?? '')) ops.push({ op: 'delete', row });
  }
  return ops;
}

// ---------------------------------------------------------------------------
// Applying the plan

export interface Accrual {
  reservationId: string;
  locationId: string;
  number: string | null;
  count: number;
  amountCents: number;
}

async function paidDay(tx: Tx, reservationId: string, tz: string): Promise<string | null> {
  const [e] = await tx
    .select({ at: reservationEvents.createdAt })
    .from(reservationEvents)
    .where(and(eq(reservationEvents.reservationId, reservationId), eq(reservationEvents.kind, 'payment'), sql`${reservationEvents.data}->>'paymentStatus' = 'paid'`))
    .orderBy(desc(reservationEvents.createdAt))
    .limit(1);
  return e ? todayIn(tz, e.at) : null;
}

/** The day a commission became due, from its eligibility condition. */
async function accrualDay(tx: Tx, res: ReservationRow, eligibility: string, tz: string): Promise<string> {
  const today = todayIn(tz);
  if (eligibility === 'approved') return res.approvedAt ? todayIn(tz, res.approvedAt) : today;
  const delivered = res.deliveredOn ?? today;
  if (eligibility === 'delivered') return delivered;
  const paid = await paidDay(tx, res.id, tz);
  return paid && paid > delivered ? paid : delivered;
}

/** Recomputes a payment run's total after commissions left it; an empty run is cancelled. */
export async function recalcPayment(tx: Tx, paymentId: string, actorId: string | null, reason: string) {
  const [t] = await tx
    .select({ total: sql<number>`coalesce(sum(${commissions.amountCents}), 0)::bigint`, n: sql<number>`count(*)::int` })
    .from(commissions)
    .where(eq(commissions.paymentId, paymentId));
  const now = new Date();
  if (!t || t.n === 0) {
    await tx
      .update(commissionPayments)
      .set({ status: 'cancelled', totalCents: 0, cancelledAt: now, cancelledBy: actorId, cancelReason: reason, updatedAt: now, lockVersion: sql`${commissionPayments.lockVersion} + 1` })
      .where(and(eq(commissionPayments.id, paymentId), eq(commissionPayments.status, 'awaiting')));
  } else {
    await tx.update(commissionPayments).set({ totalCents: Number(t.total), updatedAt: now, lockVersion: sql`${commissionPayments.lockVersion} + 1` }).where(eq(commissionPayments.id, paymentId));
  }
}

/** Takes a commission off: unpaid ones are cancelled; paid ones keep their history and get a reversal to deduct. */
export async function cancelCommission(tx: Tx, row: CommissionRow, actorId: string | null, reason: string, tz: string): Promise<'cancelled' | 'reversed' | 'none'> {
  const now = new Date();
  if (row.status === 'cancelled') return 'none';
  if (row.status === 'paid') {
    const [existing] = await tx.select({ id: commissions.id }).from(commissions).where(and(eq(commissions.relatedId, row.id), eq(commissions.kind, 'adjustment'), ne(commissions.status, 'cancelled'))).limit(1);
    if (existing) return 'none';
    const today = todayIn(tz);
    await tx.insert(commissions).values({
      number: commissionNumber(await nextSeq(tx, 'commission_number_seq'), today.slice(0, 4)),
      kind: 'adjustment',
      locationId: row.locationId,
      reservationId: row.reservationId,
      status: 'approved',
      amountCents: -row.amountCents,
      contractValueCents: row.contractValueCents,
      accruedOn: today,
      approvedAt: now,
      approvedBy: actorId,
      reason,
      relatedId: row.id,
      createdBy: actorId,
      ruleSnapshot: row.ruleSnapshot,
    });
    return 'reversed';
  }
  await tx
    .update(commissions)
    .set({ status: 'cancelled', paymentId: null, cancelledAt: now, cancelledBy: actorId, cancelReason: reason, updatedAt: now, lockVersion: row.lockVersion + 1 })
    .where(eq(commissions.id, row.id));
  if (row.paymentId) await recalcPayment(tx, row.paymentId, actorId, reason);
  return 'cancelled';
}

export async function applyPlan(tx: Tx, ops: Operation[], ctx: { tz: string; actorId: string | null; rules: readonly CommissionRuleInput[] }): Promise<Accrual[]> {
  if (!ops.length) return [];
  const ruleById = new Map(ctx.rules.map((r) => [r.id, r]));
  const itemIds = [...new Set(ctx.rules.map((r) => r.itemId).filter((x): x is string => !!x))];
  const itemNames = new Map<string, string>();
  if (itemIds.length) for (const i of await tx.select({ id: items.id, name: items.name }).from(items).where(inArray(items.id, itemIds))) itemNames.set(i.id, i.name);
  const accruals = new Map<string, Accrual>();
  const now = new Date();

  for (const o of ops) {
    if (o.op === 'delete') {
      await tx.delete(commissions).where(eq(commissions.id, o.row.id));
      continue;
    }
    if (o.op === 'cancel') {
      const reason = o.reservation.cancelReason ? `Contract ${o.reservation.number} cancelled: ${o.reservation.cancelReason}` : `Contract ${o.reservation.number} cancelled`;
      await cancelCommission(tx, o.row, ctx.actorId, reason, ctx.tz);
      continue;
    }
    const rule = ruleById.get(o.result.ruleId)!;
    const accrued = o.status === 'accrued';
    const day = accrued ? await accrualDay(tx, o.reservation, rule.eligibility, ctx.tz) : null;
    const values = {
      status: o.status,
      eligibility: rule.eligibility,
      units: o.result.units,
      baseCents: o.result.baseCents,
      amountCents: o.result.amountCents,
      contractValueCents: o.reservation.totalCents,
      detail: o.result.lines,
      ruleSnapshot: snapshotOf(rule, itemNames) as unknown as Record<string, unknown>,
      ...(accrued ? { accruedOn: day, number: commissionNumber(await nextSeq(tx, 'commission_number_seq'), day!.slice(0, 4)) } : {}),
      updatedAt: now,
    };
    if (o.op === 'insert') {
      await tx.insert(commissions).values({ ...values, kind: 'commission', locationId: o.reservation.locationId, reservationId: o.reservation.id, ruleId: rule.id, createdBy: ctx.actorId });
    } else {
      await tx.update(commissions).set({ ...values, lockVersion: o.row.lockVersion + 1 }).where(eq(commissions.id, o.row.id));
    }
    if (accrued) {
      const a = accruals.get(o.reservation.id) ?? { reservationId: o.reservation.id, locationId: o.reservation.locationId, number: o.reservation.number, count: 0, amountCents: 0 };
      a.count += 1;
      a.amountCents += o.result.amountCents;
      accruals.set(o.reservation.id, a);
    }
  }
  return [...accruals.values()];
}

export async function activeRules(tx: Tx): Promise<CommissionRuleInput[]> {
  return (await tx.select().from(commissionRules).where(eq(commissionRules.active, true))).map(ruleInput);
}

/** Brings the commissions of the given contracts in line with the rules. Returns what accrued now. */
export async function syncCommissions(tx: Tx, where: SQL, ctx: { tz: string; actorId: string | null; rules?: CommissionRuleInput[] }): Promise<Accrual[]> {
  const rules = ctx.rules ?? (await activeRules(tx));
  const data = await loadContracts(tx, where);
  return applyPlan(tx, plan(data, rules, ctx.tz), { ...ctx, rules });
}

/** The contracts a rule (as it was and as it is now) can touch: by contract date and facility. */
export function ruleScope(tz: string, ...versions: (Pick<RuleRow, 'validFrom' | 'validTo' | 'locationId'> | null | undefined)[]): SQL {
  const vs = versions.filter((v): v is NonNullable<typeof v> => !!v);
  const day = sql`(${reservations.firstSubmittedAt} at time zone ${tz})::date`;
  const parts: SQL[] = [];
  const froms = vs.map((v) => v.validFrom);
  const tos = vs.map((v) => v.validTo);
  if (froms.every((f) => f)) parts.push(sql`${day} >= ${froms.sort()[0]}`);
  if (tos.every((t) => t)) parts.push(sql`${day} <= ${tos.sort().at(-1)}`);
  const locs = vs.map((v) => v.locationId);
  if (locs.every((l) => l)) parts.push(inArray(reservations.locationId, [...new Set(locs as string[])]));
  return parts.length ? and(...parts)! : sql`true`;
}

/** What a rule change would do, without writing it: for the preview in the rule editor. */
export async function previewRuleChange(tx: Tx, tz: string, change: { before: RuleRow | null; after: CommissionRuleInput | null }) {
  const current = await activeRules(tx);
  const next = current.filter((r) => r.id !== (change.before?.id ?? change.after?.id));
  if (change.after?.active) next.push(change.after);
  const data = await loadContracts(tx, ruleScope(tz, change.before, change.after ? { validFrom: change.after.validFrom, validTo: change.after.validTo, locationId: change.after.locationId } : null));
  const ops = plan(data, next, tz);
  const contracts = new Set<string>();
  let estimateDelta = 0;
  let accrueNow = 0;
  let accrueCents = 0;
  for (const o of ops) {
    if (o.op === 'cancel') continue;
    if (o.op === 'delete') {
      contracts.add(o.row.reservationId!);
      estimateDelta -= o.row.amountCents;
      continue;
    }
    contracts.add(o.reservation.id);
    const before = o.op === 'update' ? o.row.amountCents : 0;
    if (o.status === 'accrued') {
      accrueNow += 1;
      accrueCents += o.result.amountCents;
      estimateDelta -= before;
    } else estimateDelta += o.result.amountCents - before;
  }
  return { contracts: contracts.size, estimateDeltaCents: estimateDelta, accrueNow, accrueCents };
}

/** Commissions per contract for the sales register's column (everything not cancelled). */
export async function commissionByContract(tx: Tx, reservationIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!reservationIds.length) return out;
  for (let i = 0; i < reservationIds.length; i += 2000) {
    const rows = await tx
      .select({ id: commissions.reservationId, cents: sql<number>`sum(${commissions.amountCents})::bigint` })
      .from(commissions)
      .where(and(inArray(commissions.reservationId, reservationIds.slice(i, i + 2000)), ne(commissions.status, 'cancelled')))
      .groupBy(commissions.reservationId);
    for (const r of rows) out.set(r.id!, Number(r.cents));
  }
  return out;
}

export { isFrozen, isOpen };
