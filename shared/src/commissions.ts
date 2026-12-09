import { devicesOf } from './sales.js';

/**
 * Module 06 (Otofarma Holding, Phase 2): commissions and earnings.
 *
 * Head office sets commercial agreements as rules; every contract a facility sends gets its commissions worked
 * out from them. Until the contract is eligible they are estimates and follow the rules as they change; once the
 * eligibility condition is met (by default: delivery to the patient) they are accrued and frozen, and any later
 * correction is an adjustment. This file is the calculation alone, the same on the server and in the tests.
 */

/** A fixed amount per unit sold, or a percentage of the line's value. */
export const COMMISSION_KINDS = ['percent', 'fixed'] as const;
export type CommissionKind = (typeof COMMISSION_KINDS)[number];

/** Percentages are taken on the value without VAT ("net") or with it ("gross"), after the contract's discount. */
export const COMMISSION_BASES = ['net', 'gross'] as const;
export type CommissionBase = (typeof COMMISSION_BASES)[number];

/** Which lines of a contract a rule covers. */
export const COMMISSION_PRODUCTS = ['all', 'hearing_aids', 'accessories', 'item'] as const;
export type CommissionProducts = (typeof COMMISSION_PRODUCTS)[number];

/** When the commission becomes due (brief 9.1: "different commission eligibility conditions"). */
export const COMMISSION_ELIGIBILITY = ['approved', 'delivered', 'delivered_paid'] as const;
export type CommissionEligibility = (typeof COMMISSION_ELIGIBILITY)[number];

/** Brief 9.2. Adjustments are their own entries; "cancelled" covers cancelled and reversed commissions. */
export const COMMISSION_STATUSES = ['estimated', 'pending', 'accrued', 'approved', 'awaiting_payment', 'paid', 'cancelled'] as const;
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];

/** Statuses the engine still works out from the rules; the others are frozen. */
export const OPEN_COMMISSION_STATUSES: readonly CommissionStatus[] = ['estimated', 'pending'];
export const FROZEN_COMMISSION_STATUSES: readonly CommissionStatus[] = ['accrued', 'approved', 'awaiting_payment', 'paid'];

export const COMMISSION_ENTRY_KINDS = ['commission', 'adjustment'] as const;
export type CommissionEntryKind = (typeof COMMISSION_ENTRY_KINDS)[number];

export const COMMISSION_PAYMENT_STATUSES = ['awaiting', 'paid', 'cancelled'] as const;
export type CommissionPaymentStatus = (typeof COMMISSION_PAYMENT_STATUSES)[number];

/** Limits that keep a typing mistake from becoming a commission: up to 100% or 10,000 € per unit. */
export const MAX_PERCENT_BP = 10_000;
export const MAX_FIXED_CENTS = 1_000_000;

export interface CommissionRuleInput {
  id: string;
  name: string;
  kind: CommissionKind;
  /** Percent: basis points (1250 = 12.5%). Fixed: cents per unit. */
  value: number;
  base: CommissionBase;
  products: CommissionProducts;
  itemId: string | null;
  /** A facility-specific agreement, or null for every facility. */
  locationId: string | null;
  eligibility: CommissionEligibility;
  validFrom: string | null;
  validTo: string | null;
  /** Promotional rules add to the standard one instead of replacing it. */
  promo: boolean;
  active: boolean;
  /** Later rules win ties between equally specific ones. */
  createdAt: string | Date;
}

export interface CommissionLineInput {
  id: string;
  kind: 'hearing_aid' | 'accessory';
  itemId: string | null;
  side: string | null;
  quantity: number;
  /** Price charged per unit, VAT included. */
  unitCents: number;
  vatRate: number | null;
  name: string;
}

export interface CommissionContractInput {
  locationId: string;
  /** The day the facility sent the contract (rules apply by this date). */
  contractDate: string;
  subtotalCents: number;
  discountCents: number;
  lines: CommissionLineInput[];
}

export interface CommissionLineResult {
  lineId: string;
  name: string;
  units: number;
  baseCents: number;
  amountCents: number;
}

export interface CommissionResult {
  ruleId: string;
  eligibility: CommissionEligibility;
  units: number;
  baseCents: number;
  amountCents: number;
  lines: CommissionLineResult[];
}

/** Hearing aids count per device (a binaural kit is two); accessories per piece. */
export function unitsOf(line: Pick<CommissionLineInput, 'kind' | 'side' | 'quantity'>): number {
  return line.kind === 'hearing_aid' ? devicesOf(line.side) * Math.max(1, line.quantity) : line.quantity;
}

/**
 * VAT taken out for the "net" value when the price list gives no rate (prices entered "VAT included"): the usual
 * Italian rates, 4% for hearing aids and 22% for other products.
 */
export const DEFAULT_VAT_RATE = { hearing_aid: 4, accessory: 22 } as const;

/**
 * What each line is worth after the contract's discount (shared in proportion to the lines' prices, the last line
 * taking the rounding), with VAT ("gross") or without ("net").
 */
export function lineValues(contract: Pick<CommissionContractInput, 'subtotalCents' | 'discountCents' | 'lines'>): { gross: number; net: number }[] {
  const grossOf = contract.lines.map((l) => l.unitCents * l.quantity);
  const subtotal = grossOf.reduce((a, b) => a + b, 0);
  const discount = Math.min(Math.max(0, contract.discountCents), subtotal);
  let given = 0;
  return contract.lines.map((l, i) => {
    const share = i === contract.lines.length - 1 ? discount - given : subtotal ? Math.round((discount * grossOf[i]!) / subtotal) : 0;
    given += share;
    const gross = grossOf[i]! - share;
    const rate = l.vatRate ?? DEFAULT_VAT_RATE[l.kind];
    const net = rate ? Math.round(gross / (1 + rate / 100)) : gross;
    return { gross, net };
  });
}

/** Whether a rule covers a line of a contract (active, in its dates, its facility, its products). */
export function ruleCovers(rule: CommissionRuleInput, contract: Pick<CommissionContractInput, 'locationId' | 'contractDate'>, line: Pick<CommissionLineInput, 'kind' | 'itemId'>): boolean {
  if (!rule.active) return false;
  if (rule.locationId && rule.locationId !== contract.locationId) return false;
  const day = contract.contractDate.slice(0, 10);
  if (rule.validFrom && day < rule.validFrom.slice(0, 10)) return false;
  if (rule.validTo && day > rule.validTo.slice(0, 10)) return false;
  switch (rule.products) {
    case 'all':
      return true;
    case 'hearing_aids':
      return line.kind === 'hearing_aid';
    case 'accessories':
      return line.kind === 'accessory';
    case 'item':
      return !!rule.itemId && rule.itemId === line.itemId;
  }
}

/**
 * How specific a rule is: a facility's own agreement beats the network one, and a product beats a family of
 * products, which beats everything.
 */
export function specificity(rule: Pick<CommissionRuleInput, 'locationId' | 'products'>): number {
  return (rule.locationId ? 3 : 0) + (rule.products === 'item' ? 2 : rule.products === 'all' ? 0 : 1);
}

const time = (d: string | Date) => (typeof d === 'string' ? Date.parse(d) : d.getTime());

/**
 * The commissions of a contract, one per rule applied. Each line takes the most specific standard rule that covers
 * it (the newest if two are equally specific), plus every promotional rule that covers it.
 *
 * `settledLines` are lines whose standard commission is already settled (accrued, paid or cancelled by head
 * office): they get no other standard rule, so replacing a rule never pays the same line twice.
 */
export function computeCommissions(contract: CommissionContractInput, rules: readonly CommissionRuleInput[], settledLines: ReadonlySet<string> = new Set()): CommissionResult[] {
  const values = lineValues(contract);
  const byRule = new Map<string, CommissionResult>();
  contract.lines.forEach((line, i) => {
    const covering = rules.filter((r) => ruleCovers(r, contract, line));
    const standard = settledLines.has(line.id)
      ? undefined
      : covering
          .filter((r) => !r.promo)
          .sort((a, b) => specificity(b) - specificity(a) || time(b.createdAt) - time(a.createdAt) || b.id.localeCompare(a.id))[0];
    const applied = [...(standard ? [standard] : []), ...covering.filter((r) => r.promo)];
    for (const rule of applied) {
      const units = unitsOf(line);
      const baseCents = rule.base === 'gross' ? values[i]!.gross : values[i]!.net;
      const amountCents = rule.kind === 'percent' ? Math.round((baseCents * rule.value) / 10_000) : rule.value * units;
      if (amountCents === 0) continue;
      const r = byRule.get(rule.id) ?? { ruleId: rule.id, eligibility: rule.eligibility, units: 0, baseCents: 0, amountCents: 0, lines: [] };
      r.units += units;
      r.baseCents += baseCents;
      r.amountCents += amountCents;
      r.lines.push({ lineId: line.id, name: line.name, units, baseCents, amountCents });
      byRule.set(rule.id, r);
    }
  });
  return [...byRule.values()];
}

/** Where a contract's commission stands, from the contract and the rule's eligibility condition. */
export function commissionStatusFor(reservationStatus: string, eligibility: CommissionEligibility, paymentStatus: string): 'estimated' | 'pending' | 'accrued' | 'cancelled' | null {
  if (reservationStatus === 'cancelled') return 'cancelled';
  if (reservationStatus === 'draft') return null;
  if (['submitted', 'under_review', 'docs_required'].includes(reservationStatus)) return 'estimated';
  const delivered = reservationStatus === 'delivered';
  if (eligibility === 'approved') return 'accrued';
  if (eligibility === 'delivered') return delivered ? 'accrued' : 'pending';
  return delivered && paymentStatus === 'paid' ? 'accrued' : 'pending';
}

/** "12.5%" / "12,5%" from basis points. */
export function percentLabel(bp: number, locale = 'it-IT'): string {
  return `${(bp / 100).toLocaleString(locale, { maximumFractionDigits: 2 })}%`;
}

export const commissionNumber = (n: number, year: string | number) => `CM-${year}-${String(n).padStart(6, '0')}`;
export const commissionPaymentNumber = (n: number, year: string | number) => `PG-${year}-${String(n).padStart(4, '0')}`;
