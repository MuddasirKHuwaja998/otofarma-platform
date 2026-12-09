import type { ReservationStatus } from './care.js';

/**
 * Modules 04 and 05 (Otofarma Holding, Phase 2): the sales register and the deliveries.
 * Both are read from the hearing aid reservations, so there is one record per contract and
 * nothing to keep in step. These rules decide how a reservation counts.
 */

/**
 * How a contract counts in the sales register (brief 7: submitted reservations, confirmed sales and
 * cancelled contracts are kept apart). A sale is confirmed when head office approves the contract.
 */
export const SALE_STAGES = ['reserved', 'confirmed', 'cancelled'] as const;
export type SaleStage = (typeof SALE_STAGES)[number];

const RESERVED: readonly ReservationStatus[] = ['submitted', 'under_review', 'docs_required'];
const CONFIRMED: readonly ReservationStatus[] = ['approved', 'payment_pending', 'in_production', 'ready_to_ship', 'shipped', 'ready_for_delivery', 'delivered'];

/** The sale stage of a reservation; drafts are not in the register (null). */
export function saleStage(status: ReservationStatus | string): SaleStage | null {
  if (RESERVED.includes(status as ReservationStatus)) return 'reserved';
  if (CONFIRMED.includes(status as ReservationStatus)) return 'confirmed';
  if (status === 'cancelled') return 'cancelled';
  return null;
}

/** Statuses of a confirmed sale (the register's revenue and hearing aids sold come from these). */
export const CONFIRMED_SALE_STATUSES = CONFIRMED;
export const RESERVED_SALE_STATUSES = RESERVED;

/** Where the hearing aids of a confirmed sale are (brief 8). */
export const DELIVERY_STAGES = ['awaiting_production', 'in_production', 'shipped', 'ready', 'delivered'] as const;
export type DeliveryStage = (typeof DELIVERY_STAGES)[number];

/** The delivery stage of a reservation; null until head office approves it, and once it is cancelled. */
export function deliveryStage(status: ReservationStatus | string): DeliveryStage | null {
  switch (status) {
    case 'approved':
    case 'payment_pending':
      return 'awaiting_production';
    case 'in_production':
    case 'ready_to_ship':
      return 'in_production';
    case 'shipped':
      return 'shipped';
    case 'ready_for_delivery':
      return 'ready';
    case 'delivered':
      return 'delivered';
    default:
      return null;
  }
}

/** Reservation statuses that make up each delivery stage. */
export const DELIVERY_STAGE_STATUSES: Record<DeliveryStage, readonly ReservationStatus[]> = {
  awaiting_production: ['approved', 'payment_pending'],
  in_production: ['in_production', 'ready_to_ship'],
  shipped: ['shipped'],
  ready: ['ready_for_delivery'],
  delivered: ['delivered'],
};

/** Filter values for the delivery column: the stages, plus late deliveries. */
export const DELIVERY_FILTERS = [...DELIVERY_STAGES, 'delayed'] as const;
export type DeliveryFilter = (typeof DELIVERY_FILTERS)[number];

/** How many hearing aids a reservation line is: a binaural kit ("both") is two devices. */
export function devicesOf(side: string | null | undefined): number {
  if (side === 'both') return 2;
  return side === 'right' || side === 'left' ? 1 : 0;
}

/** The ears a contract covers, from its hearing aid lines: right, left or both. */
export function earConfig(sides: readonly (string | null | undefined)[]): 'right' | 'left' | 'both' | null {
  const right = sides.some((s) => s === 'right' || s === 'both');
  const left = sides.some((s) => s === 'left' || s === 'both');
  if (right && left) return 'both';
  return right ? 'right' : left ? 'left' : null;
}

/** Delivery stages in which the hearing aids are still on their way to the facility. */
export const ON_THE_WAY_STAGES: readonly DeliveryStage[] = ['awaiting_production', 'in_production', 'shipped'];

/**
 * A delivery is late when the expected date has passed and the hearing aids have not reached the facility yet
 * (once they are there, handing them over depends on the patient's appointment, not on production or shipping).
 * Dates are calendar days (YYYY-MM-DD) in the company's time zone.
 */
export function isDeliveryDelayed(status: ReservationStatus | string, expectedOn: string | null | undefined, today: string): boolean {
  const stage = deliveryStage(status);
  return !!expectedOn && stage !== null && ON_THE_WAY_STAGES.includes(stage) && expectedOn.slice(0, 10) < today;
}

/** The signed delivery receipt is kept with the reservation's documents under this kind. */
export const DELIVERY_DOC = 'delivery' as const;
export const DELIVERY_RECEIPT_MAX_PAGES = 6;

/** Serial numbers: letters, digits and the separators manufacturers use. */
export const SERIAL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ./_-]{1,39}$/;
