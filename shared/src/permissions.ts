import type { DocClass, Role, ReviewerFocus } from './enums.js';

/**
 * Every permission the platform checks. The server enforces these on every request
 * (screens, search, exports, attachments, reports, notifications — brief section 1);
 * the web app only uses them to decide what to show.
 */
export const PERMISSIONS = [
  // Head-office administration
  'users.manage',
  'settings.manage',
  'audit.view',
  // Deals
  'deal.view',
  'deal.create',
  'deal.edit',
  'deal.advance',
  'deal.hold',
  'deal.reopen',
  'deal.duplicate_review',
  'deal.assign_owner',
  'deal.restricted_view',
  'deal.document_upload',
  'diligence.manage',
  'diligence.review',
  'diligence.waive',
  'offer.prepare',
  'offer.submit',
  'offer.approve',
  'offer.issue',
  'deal.sign',
  'deal.close',
  'approvals.view',
  // Shops, catalogue, stock and supply requests
  'location.view',
  'location.manage',
  'location.activate',
  'catalogue.manage',
  /** See shop supply requests, raise them for a shop and approve, reduce or decline their lines. */
  'request.queue',
  /** Ship approved quantities and keep the warehouse stock. */
  'fulfilment.manage',
  // Affiliated facilities' patient work (Phase 2)
  /** Register and update the patients of one's own facility. */
  'patient.manage',
  /** Run AUDIOTEST hearing screenings in one's own facility. */
  'screening.run',
  /** Ask for and follow teleaudiology consultations for one's own facility. */
  'tele.request',
  /** Head office: see patients, screenings and consultations across the network. */
  'clinical.view',
  /** Head office: the screening protocol, its approval and the calibration profiles. */
  'clinical.manage',
  /** Head office: the teleaudiology desk (schedule, link, report, close). */
  'tele.manage',
  /** Prepare, complete and submit hearing aid reservations for one's own facility. */
  'reservation.manage',
  /** Apply a discount to a reservation (recorded with the reason). */
  'reservation.discount',
  /** Head office: verify reservations and documents, ask for what is missing, move the statuses. */
  'reservation.review',
  /** Download the sales register as Excel or PDF (one's own facility, or the network for head office). */
  'sales.export',
  /** See one's own facility's commissions, payments and statements (read only). */
  'commission.view',
  /** Head office: commission rules and agreements, approval, adjustments and payments. */
  'commission.manage',
  // Later milestones (declared now so the matrix is complete)
  'reports.view',
  'centre.workspace',
  'centre.team',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Role → permissions. One place, used by server enforcement, docs and the web app. */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  hq_admin: [
    'users.manage',
    'settings.manage',
    'audit.view',
    'location.view',
    'location.manage',
    'catalogue.manage',
    'request.queue',
    'fulfilment.manage',
    'reports.view',
  ],
  deal_manager: [
    'deal.view',
    'deal.create',
    'deal.edit',
    'deal.advance',
    'deal.hold',
    'deal.restricted_view',
    'deal.document_upload',
    'diligence.manage',
    'offer.prepare',
    'offer.submit',
    'offer.issue',
    'deal.sign',
    'approvals.view',
  ],
  hq_approver: [
    'deal.view',
    'deal.advance',
    'deal.hold',
    'deal.reopen',
    'deal.duplicate_review',
    'deal.assign_owner',
    'deal.restricted_view',
    'deal.document_upload',
    'diligence.review',
    'diligence.waive',
    'offer.approve',
    'deal.sign',
    'deal.close',
    'approvals.view',
    'location.view',
    'location.activate',
    'request.queue',
    'reports.view',
  ],
  hq_reviewer: ['deal.view', 'deal.restricted_view', 'diligence.review', 'deal.document_upload'],
  network_ops: ['location.view', 'location.manage', 'request.queue', 'fulfilment.manage', 'reports.view'],
  warehouse: ['location.view', 'fulfilment.manage'],
  centre_manager: ['centre.workspace', 'centre.team', 'patient.manage', 'screening.run', 'tele.request', 'reservation.manage', 'reservation.discount', 'sales.export', 'commission.view'],
  centre_staff: ['centre.workspace', 'patient.manage', 'screening.run', 'tele.request', 'reservation.manage'],
  hq_clinical: ['clinical.view', 'clinical.manage', 'tele.manage'],
  hq_contracts: ['reservation.review', 'reservation.discount', 'sales.export'],
  hq_finance: ['commission.manage', 'sales.export'],
};

export function roleHas(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/**
 * Which document classes a role may open inside a deal it can see.
 * Reviewers see only the restricted sections assigned to them (brief section 1).
 */
export function visibleDocClasses(role: Role, focus: ReviewerFocus | null): readonly DocClass[] {
  switch (role) {
    case 'deal_manager':
    case 'hq_approver':
      return ['general', 'finance', 'payroll', 'identity', 'legal'];
    case 'hq_reviewer':
      return focus === 'finance' ? ['general', 'finance', 'payroll'] : ['general', 'legal', 'identity'];
    default:
      return [];
  }
}

/** Reviewers with a finance focus may see commercial terms; legal reviewers may not. */
export function canSeeTerms(role: Role, focus: ReviewerFocus | null): boolean {
  if (role === 'deal_manager' || role === 'hq_approver') return true;
  return role === 'hq_reviewer' && focus === 'finance';
}
