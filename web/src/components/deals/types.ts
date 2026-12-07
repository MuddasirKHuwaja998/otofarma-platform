export interface Deal {
  id: string;
  number: string;
  name: string;
  businessType: string | null;
  spaceAvailability?: string | null;
  spaceType?: string | null;
  spaceAreaM2?: number | null;
  dealModel: string | null;
  stage: string;
  priorStage: string | null;
  /** Miko's negotiation status (the board column). */
  status: string;
  priorStatus: string | null;
  statusChangedAt: string;
  closedAt: string | null;
  ownerId: string | null;
  ownerName: string | null;
  brandId: string | null;
  brandName: string | null;
  regionId: string | null;
  regionName: string | null;
  town: string;
  province: string | null;
  leadSource: string | null;
  referrer: string | null;
  vatNumber: string | null;
  rationale: string | null;
  siteVisitOn: string | null;
  nextMeetingAt: string | null;
  nextActionText: string | null;
  nextActionDue: string | null;
  nextActionOwnerId: string | null;
  nextActionOwnerName: string | null;
  checklistTemplateId: string | null;
  checklistName: string | null;
  duplicateReview: string;
  duplicateNote: string | null;
  holdReason: string | null;
  holdReviewOn: string | null;
  holdReviewOwnerName: string | null;
  lostReason: string | null;
  lostDecidedOn: string | null;
  signedOn: string | null;
  lastActivityAt: string;
  lockVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface Party {
  id: string;
  role: string;
  kind: string;
  name: string;
  vatNumber: string | null;
  taxCode: string | null;
  email: string | null;
  phone: string | null;
  capacity: string | null;
  sharePercent: number | null;
  notes: string | null;
}

export interface Site {
  id: string;
  label: string;
  addressLine: string;
  city: string;
  province: string | null;
  postcode: string | null;
  useRights: string | null;
  floorAreaM2: number | null;
  availableOn: string | null;
  accessibility: string | null;
  equipment: string | null;
  proposedWorks: string | null;
}

export interface DocumentRow {
  id: string;
  diligenceItemId: string | null;
  offerVersionId: string | null;
  kind: string;
  title: string;
  filename: string;
  mime: string;
  sizeBytes: number;
  docClass: string;
  version: number;
  uploadedAt: string;
  uploaderName: string | null;
}

export interface DiligenceItem {
  id: string;
  siteId: string | null;
  title: string;
  category: string;
  requiredFor: string;
  waivable: boolean;
  docClass: string;
  status: string;
  ownerId: string | null;
  ownerName: string | null;
  reviewerId: string | null;
  reviewerName: string | null;
  dueOn: string | null;
  decision: string | null;
  waiverReason: string | null;
  lockVersion: number;
  visible: boolean;
  documents: DocumentRow[];
}

export interface OfferSummary {
  id: string;
  versionNo: number;
  kind: string;
  status: string;
  title: string;
  validUntil: string | null;
  agreedPriceCents?: number;
  changeSummary?: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  issuedAt: string | null;
  issuedTo?: string[] | null;
  restricted?: boolean;
  lockVersion?: number;
}

export interface Activity {
  id: string;
  kind: string;
  body: string;
  occurredAt: string;
  actorName: string | null;
  /** System entries carry a message code and values, so they can be shown in the reader's language. */
  data?: { msg?: string; params?: Record<string, string | number> } | null;
}

export interface Requirement {
  code: string;
  message: string;
  count?: number;
}

export interface DealDetail {
  deal: Deal;
  duplicateOf: { id: string; number: string; name: string; town: string } | null;
  /** Shops linked to this deal (added by a "new shop" form), when the viewer may see them. */
  shops?: { id: string; code: string; name: string; status: string }[];
  parties: Party[];
  sites: Site[];
  activities: Activity[];
  diligence: DiligenceItem[];
  documents: DocumentRow[];
  offers: OfferSummary[];
  approvals: { id: string; status: string; approverName: string | null; createdAt: string; decidedAt: string | null; subjectId: string; comment: string | null }[];
  conditions: { id: string; description: string; ownerName: string | null; dueOn: string | null; mandatory: boolean; status: string }[];
  signatories: { id: string; name: string; capacity: string; side: string; signedOn: string; offerVersionId: string }[];
  gates: { target: string | null; unmet: Requirement[] };
  health: string[];
  visibility: { terms: boolean; docClasses: string[] };
  permissions: Record<
    | 'edit'
    | 'advance'
    | 'hold'
    | 'reopen'
    | 'duplicateReview'
    | 'assignOwner'
    | 'upload'
    | 'manageDiligence'
    | 'reviewDiligence'
    | 'waiveDiligence'
    | 'prepareOffer'
    | 'submitOffer'
    | 'approveOffer'
    | 'issueOffer'
    | 'sign'
    | 'close'
    | 'changeStatus'
    | 'complete',
    boolean
  >;
  roles: string[];
}
