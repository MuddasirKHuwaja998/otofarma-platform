import type { Stage } from './enums.js';

/** The stage a deal moves to when it advances normally. */
export const NEXT_STAGE: Partial<Record<Stage, Stage>> = {
  prospect: 'qualified',
  qualified: 'due_diligence',
  due_diligence: 'offer',
  offer: 'final_agreement',
  final_agreement: 'signed',
  signed: 'closed_won',
};

/** Stages from which a deal may be put on hold or closed as lost. */
export const PAUSABLE_STAGES: readonly Stage[] = [
  'prospect',
  'qualified',
  'due_diligence',
  'offer',
  'final_agreement',
  'signed',
];

export function isOpenStage(stage: Stage): boolean {
  return stage !== 'closed_won' && stage !== 'closed_lost';
}

/** Stages where offer or agreement versions can be prepared. */
export const OFFER_STAGES: readonly Stage[] = ['offer', 'final_agreement'];

/** Number of days without activity after which a deal is flagged as stale. */
export const STALE_AFTER_DAYS = 14;
/** Offers expiring within this many days are flagged. */
export const EXPIRY_WARNING_DAYS = 7;
