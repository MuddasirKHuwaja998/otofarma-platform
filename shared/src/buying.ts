import { COMPLETED_STATUSES, STATUS_PHASES, WORKING_STATUSES, type DealStatus } from './enums.js';

/**
 * The simple "Shops I'm buying" view: Miko's twelve statuses read as one path of six steps, with one obvious next
 * move at each point. The formal deal file (diligence, offers, approvals) stays as it is behind it.
 */
export const BUY_STEPS = ['registration', 'evaluation', 'mandate', 'financial', 'agreement', 'welcome'] as const;
export type BuyStep = (typeof BUY_STEPS)[number];

export const BUY_VIEWS = ['active', 'attention', 'paused', 'done', 'closed', 'all'] as const;
export type BuyView = (typeof BUY_VIEWS)[number];

/** The step of the path a status belongs to ("outside" for suspended and closed). */
export function buyStepOf(status: DealStatus): BuyStep | 'outside' {
  return (STATUS_PHASES.find((p) => (p.statuses as readonly string[]).includes(status))?.id ?? 'outside') as BuyStep | 'outside';
}

/**
 * The one move the simple view offers from a status: the next working status, or "complete" at the end.
 * Null when the deal is paused, closed or completed (those offer "resume" instead).
 */
export function nextBuyMove(status: DealStatus): DealStatus | 'complete' | null {
  if (status === 'agreement_approved') return 'complete';
  const i = WORKING_STATUSES.indexOf(status);
  if (i < 0) return null;
  return WORKING_STATUSES[i + 1] ?? 'complete';
}

/** The status before, for "move back a step" (never before the first). */
export function previousBuyStatus(status: DealStatus): DealStatus | null {
  const i = WORKING_STATUSES.indexOf(status);
  return i > 0 ? WORKING_STATUSES[i - 1]! : null;
}

export const isCompletedStatus = (s: DealStatus) => (COMPLETED_STATUSES as readonly string[]).includes(s);

/** How far along the path a status is, 0 to 1 (completed is 1). */
export function buyProgress(status: DealStatus): number {
  if (isCompletedStatus(status)) return 1;
  const i = WORKING_STATUSES.indexOf(status);
  return i < 0 ? 0 : (i + 1) / (WORKING_STATUSES.length + 1);
}

