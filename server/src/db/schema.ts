import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

/**
 * Database schema. Conventions:
 * - stable internal UUIDs plus separate human-readable numbers (brief section 9);
 * - all times stored as UTC timestamptz, shown in the configured zone;
 * - money as integer cents (bigint);
 * - `lockVersion` columns give optimistic locking (409 when a record changed since it was opened);
 * - who-and-when on every significant change, plus an append-only audit table.
 */

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const money = (name: string) => bigint(name, { mode: 'number' });

// ---------------------------------------------------------------------------
// Reference data

export const regions = pgTable('regions', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const brands = pgTable('brands', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// People and access

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash'),
    locale: text('locale').notNull().default('en'),
    preferences: jsonb('preferences').$type<Record<string, unknown>>().notNull().default({}),
    mfaSecret: text('mfa_secret'),
    mfaEnabled: boolean('mfa_enabled').notNull().default(false),
    status: text('status').$type<'active' | 'disabled'>().notNull().default('active'),
    lastLoginAt: ts('last_login_at'),
    /** Always told about new registrations from the client form (in the platform and by email). */
    notifyRegistrations: boolean('notify_registrations').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_email_unique').on(sql`lower(${t.email})`)],
);

export const assignments = pgTable(
  'assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    scopeKind: text('scope_kind').notNull(),
    scopeId: uuid('scope_id'),
    reviewerFocus: text('reviewer_focus'),
    validFrom: date('valid_from', { mode: 'string' }).notNull().default(sql`current_date`),
    validTo: date('valid_to', { mode: 'string' }),
    revokedAt: ts('revoked_at'),
    revokedBy: uuid('revoked_by'),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('assignments_user_idx').on(t.userId)],
);

export const invitations = pgTable('invitations', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  role: text('role').notNull(),
  scopeKind: text('scope_kind').notNull(),
  scopeId: uuid('scope_id'),
  reviewerFocus: text('reviewer_focus'),
  /** "full": every head-office role, network-wide (for the people who run the platform). */
  preset: text('preset'),
  validTo: date('valid_to', { mode: 'string' }),
  expiresAt: ts('expires_at').notNull(),
  acceptedAt: ts('accepted_at'),
  revokedAt: ts('revoked_at'),
  invitedBy: uuid('invited_by'),
  userId: uuid('user_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mfaVerified: boolean('mfa_verified').notNull().default(false),
    activeLocationId: uuid('active_location_id'),
    /** Owner only: the shop opened in "shop view", where the Owner works exactly as that shop's manager. */
    shopViewLocationId: uuid('shop_view_location_id').references((): AnyPgColumn => locations.id, { onDelete: 'set null' }),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: ts('created_at').notNull().defaultNow(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

// ---------------------------------------------------------------------------
// Platform: audit, idempotency, notifications

export const auditEvents = pgTable(
  'audit_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
    actorId: uuid('actor_id'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    dealId: uuid('deal_id'),
    summary: text('summary'),
    data: jsonb('data').$type<Record<string, unknown>>(),
    ip: text('ip'),
    requestId: text('request_id'),
  },
  (t) => [index('audit_entity_idx').on(t.entityType, t.entityId), index('audit_deal_idx').on(t.dealId)],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    key: text('key').notNull(),
    userId: uuid('user_id').notNull(),
    route: text('route').notNull(),
    statusCode: integer('status_code').notNull(),
    response: jsonb('response'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.key, t.userId] })],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    body: text('body'),
    link: text('link'),
    /** Values the web app uses to phrase the notification in the reader's language. */
    params: jsonb('params').$type<Record<string, string | number>>(),
    eventKey: text('event_key').notNull(),
    readAt: ts('read_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('notifications_event_unique').on(t.userId, t.eventKey)],
);

// ---------------------------------------------------------------------------
// Head-office configuration

export const approvalRules = pgTable('approval_rules', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  appliesTo: text('applies_to').notNull().default('any'),
  minAmountCents: money('min_amount_cents').notNull().default(0),
  maxAmountCents: money('max_amount_cents'),
  approverId: uuid('approver_id')
    .notNull()
    .references(() => users.id),
  mandate: text('mandate'),
  active: boolean('active').notNull().default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const checklistTemplates = pgTable('checklist_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  dealModel: text('deal_model').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const checklistTemplateItems = pgTable('checklist_template_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  templateId: uuid('template_id')
    .notNull()
    .references(() => checklistTemplates.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  category: text('category').notNull(),
  requiredFor: text('required_for').notNull(),
  waivable: boolean('waivable').notNull().default(false),
  docClass: text('doc_class').notNull().default('general'),
  perSite: boolean('per_site').notNull().default(false),
  sort: integer('sort').notNull().default(0),
});

export const docTemplates = pgTable('doc_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  body: text('body').notNull(),
  version: integer('version').notNull().default(1),
  active: boolean('active').notNull().default(true),
  updatedBy: uuid('updated_by'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Deals

export const deals = pgTable(
  'deals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').notNull().unique(),
    name: text('name').notNull(),
    /** Empty when a registration arrives without it (every field of the form is optional). */
    businessType: text('business_type'),
    dealModel: text('deal_model'),
    stage: text('stage').notNull().default('prospect'),
    priorStage: text('prior_stage'),
    /** Miko's negotiation status (the board columns); the stage above keeps the formal steps. */
    status: text('status').notNull().default('new'),
    /** The status before suspending or closing, restored when the deal reopens. */
    priorStatus: text('prior_status'),
    statusChangedAt: ts('status_changed_at').notNull().defaultNow(),
    ownerId: uuid('owner_id').references(() => users.id),
    brandId: uuid('brand_id').references(() => brands.id),
    regionId: uuid('region_id').references(() => regions.id),
    town: text('town').notNull(),
    province: text('province'),
    leadSource: text('lead_source'),
    referrer: text('referrer'),
    vatNumber: text('vat_number'),
    /** Space the business offers to Otofarma Holding (registration form, section B). */
    spaceAvailability: text('space_availability'),
    spaceType: text('space_type'),
    spaceAreaM2: integer('space_area_m2'),
    rationale: text('rationale'),
    siteVisitOn: date('site_visit_on', { mode: 'string' }),
    nextMeetingAt: ts('next_meeting_at'),
    nextActionText: text('next_action_text'),
    nextActionDue: ts('next_action_due'),
    nextActionOwnerId: uuid('next_action_owner_id').references(() => users.id),
    checklistTemplateId: uuid('checklist_template_id').references(() => checklistTemplates.id),
    duplicateReview: text('duplicate_review').notNull().default('none'),
    duplicateOfId: uuid('duplicate_of_id'),
    duplicateNote: text('duplicate_note'),
    holdReason: text('hold_reason'),
    holdReviewOwnerId: uuid('hold_review_owner_id').references(() => users.id),
    holdReviewOn: date('hold_review_on', { mode: 'string' }),
    lostReason: text('lost_reason'),
    lostDecidedOn: date('lost_decided_on', { mode: 'string' }),
    signedOn: date('signed_on', { mode: 'string' }),
    effectiveOn: date('effective_on', { mode: 'string' }),
    closedAt: ts('closed_at'),
    lastActivityAt: ts('last_activity_at').notNull().defaultNow(),
    lockVersion: integer('lock_version').notNull().default(1),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('deals_stage_idx').on(t.stage), index('deals_status_idx').on(t.status), index('deals_owner_idx').on(t.ownerId), index('deals_region_idx').on(t.regionId)],
);

export const dealParties = pgTable(
  'deal_parties',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    dealId: uuid('deal_id')
      .notNull()
      .references(() => deals.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    kind: text('kind').notNull().default('person'),
    name: text('name').notNull(),
    vatNumber: text('vat_number'),
    taxCode: text('tax_code'),
    email: text('email'),
    phone: text('phone'),
    capacity: text('capacity'),
    sharePercent: integer('share_percent_bp'),
    notes: text('notes'),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('deal_parties_deal_idx').on(t.dealId)],
);

export const dealSites = pgTable(
  'deal_sites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    dealId: uuid('deal_id')
      .notNull()
      .references(() => deals.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    addressLine: text('address_line').notNull(),
    city: text('city').notNull(),
    province: text('province'),
    postcode: text('postcode'),
    useRights: text('use_rights'),
    floorAreaM2: integer('floor_area_m2'),
    availableOn: date('available_on', { mode: 'string' }),
    accessibility: text('accessibility'),
    equipment: text('equipment'),
    proposedWorks: text('proposed_works'),
    matchedLocationId: uuid('matched_location_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('deal_sites_deal_idx').on(t.dealId)],
);

export const dealActivities = pgTable(
  'deal_activities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    dealId: uuid('deal_id')
      .notNull()
      .references(() => deals.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    body: text('body').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
    actorId: uuid('actor_id'),
    data: jsonb('data').$type<Record<string, unknown>>(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('deal_activities_deal_idx').on(t.dealId, t.occurredAt)],
);

export const diligenceItems = pgTable(
  'diligence_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    dealId: uuid('deal_id')
      .notNull()
      .references(() => deals.id, { onDelete: 'cascade' }),
    siteId: uuid('site_id').references(() => dealSites.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    category: text('category').notNull(),
    requiredFor: text('required_for').notNull(),
    waivable: boolean('waivable').notNull().default(false),
    docClass: text('doc_class').notNull().default('general'),
    status: text('status').notNull().default('requested'),
    ownerId: uuid('owner_id').references(() => users.id),
    reviewerId: uuid('reviewer_id').references(() => users.id),
    dueOn: date('due_on', { mode: 'string' }),
    decision: text('decision'),
    decidedBy: uuid('decided_by'),
    decidedAt: ts('decided_at'),
    waiverReason: text('waiver_reason'),
    sort: integer('sort').notNull().default(0),
    lockVersion: integer('lock_version').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('diligence_deal_idx').on(t.dealId)],
);

export const documents = pgTable(
  'documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    dealId: uuid('deal_id').references(() => deals.id, { onDelete: 'cascade' }),
    diligenceItemId: uuid('diligence_item_id').references(() => diligenceItems.id, { onDelete: 'set null' }),
    offerVersionId: uuid('offer_version_id'),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    filename: text('filename').notNull(),
    mime: text('mime').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    docClass: text('doc_class').notNull().default('general'),
    version: integer('version').notNull().default(1),
    supersedesId: uuid('supersedes_id'),
    scanStatus: text('scan_status').notNull().default('clean'),
    uploadedBy: uuid('uploaded_by'),
    uploadedAt: ts('uploaded_at').notNull().defaultNow(),
  },
  (t) => [index('documents_deal_idx').on(t.dealId)],
);

/** Public client form links: a general one, and personal ones whose submissions go to a named person. */
export const intakeLinks = pgTable('intake_links', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  label: text('label').notNull(),
  ownerId: uuid('owner_id').references(() => users.id),
  isDefault: boolean('is_default').notNull().default(false),
  active: boolean('active').notNull().default(true),
  createdBy: uuid('created_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

/** What a shop owner sent through the form, kept as received together with their privacy consent. */
export const intakeSubmissions = pgTable(
  'intake_submissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    linkId: uuid('link_id').references(() => intakeLinks.id),
    dealId: uuid('deal_id').references(() => deals.id, { onDelete: 'set null' }),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    /** Set only when the visitor ticked a consent box; the privacy notice shown is in privacyVersion. */
    consentAt: ts('consent_at'),
    privacyVersion: integer('privacy_version'),
    /** The thank-you email: who it went to and how it went ('sent', 'failed', 'not_configured', 'no_address'). */
    confirmationEmailTo: text('confirmation_email_to'),
    confirmationEmailStatus: text('confirmation_email_status'),
    confirmationEmailError: text('confirmation_email_error'),
    ipHash: text('ip_hash'),
    userAgent: text('user_agent'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('intake_submissions_deal_idx').on(t.dealId)],
);

/**
 * A personal invitation to fill in the client form: head office types a name and an email, the person gets
 * their own link (form already addressed to them), and what they send becomes a deal owned by the sender.
 */
export const intakeInvites = pgTable(
  'intake_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    token: text('token').notNull().unique(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    email: text('email').notNull(),
    phone: text('phone'),
    company: text('company'),
    message: text('message'),
    locale: text('locale').notNull().default('it'),
    ownerId: uuid('owner_id').references(() => users.id),
    createdBy: uuid('created_by').references(() => users.id),
    emailStatus: text('email_status').notNull().default('not_sent'),
    emailError: text('email_error'),
    emailSentAt: ts('email_sent_at'),
    sendCount: integer('send_count').notNull().default(0),
    openedAt: ts('opened_at'),
    completedAt: ts('completed_at'),
    revokedAt: ts('revoked_at'),
    expiresAt: ts('expires_at').notNull(),
    /** 'deal': the answers become a deal. 'shop': sent from Negozi, the answers also add the shop (in onboarding). */
    target: text('target').notNull().default('deal'),
    dealId: uuid('deal_id').references(() => deals.id, { onDelete: 'set null' }),
    locationId: uuid('location_id').references(() => locations.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('intake_invites_created_idx').on(t.createdAt), index('intake_invites_email_idx').on(sql`lower(${t.email})`)],
);

/** Profile photos, kept apart from users so the photo is only read when it is shown. */
export const userAvatars = pgTable('user_avatars', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  contentType: text('content_type').notNull(),
  content: bytea('content').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const documentBlobs = pgTable('document_blobs', {
  documentId: uuid('document_id')
    .primaryKey()
    .references(() => documents.id, { onDelete: 'cascade' }),
  content: bytea('content').notNull(),
});

// ---------------------------------------------------------------------------
// Offers, agreements and approvals

export const offerVersions = pgTable(
  'offer_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    dealId: uuid('deal_id')
      .notNull()
      .references(() => deals.id, { onDelete: 'cascade' }),
    versionNo: integer('version_no').notNull(),
    kind: text('kind').notNull(),
    status: text('status').notNull().default('draft'),
    title: text('title').notNull(),
    validUntil: date('valid_until', { mode: 'string' }),
    currency: text('currency').notNull().default('EUR'),
    acquisitionType: text('acquisition_type').notNull().default('none'),
    percentAcquiredBp: integer('percent_acquired_bp'),
    fixedConsiderationCents: money('fixed_consideration_cents').notNull().default(0),
    payableToSellersCents: money('payable_to_sellers_cents').notNull().default(0),
    payableTreatment: text('payable_treatment').notNull().default('included'),
    debtAssumedCents: money('debt_assumed_cents').notNull().default(0),
    debtTreatment: text('debt_treatment').notNull().default('included'),
    agreedPriceCents: money('agreed_price_cents').notNull().default(0),
    terms: text('terms'),
    changeSummary: text('change_summary'),
    basedOnId: uuid('based_on_id'),
    approvalRuleId: uuid('approval_rule_id'),
    mandate: text('mandate'),
    designatedApproverId: uuid('designated_approver_id'),
    submittedBy: uuid('submitted_by'),
    submittedAt: ts('submitted_at'),
    decidedBy: uuid('decided_by'),
    decidedAt: ts('decided_at'),
    decisionNote: text('decision_note'),
    issuedBy: uuid('issued_by'),
    issuedAt: ts('issued_at'),
    issuedTo: jsonb('issued_to').$type<string[]>(),
    pdfDocumentId: uuid('pdf_document_id'),
    templateId: uuid('template_id'),
    templateVersion: integer('template_version'),
    lockVersion: integer('lock_version').notNull().default(1),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('offer_versions_deal_version_unique').on(t.dealId, t.versionNo)],
);

export const offerSites = pgTable(
  'offer_sites',
  {
    offerVersionId: uuid('offer_version_id')
      .notNull()
      .references(() => offerVersions.id, { onDelete: 'cascade' }),
    dealSiteId: uuid('deal_site_id')
      .notNull()
      .references(() => dealSites.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.offerVersionId, t.dealSiteId] })],
);

export const offerObligations = pgTable('offer_obligations', {
  id: uuid('id').primaryKey().defaultRandom(),
  offerVersionId: uuid('offer_version_id')
    .notNull()
    .references(() => offerVersions.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  description: text('description'),
  payer: text('payer').notNull(),
  payee: text('payee').notNull(),
  basis: text('basis').notNull(),
  amountCents: money('amount_cents'),
  percentBp: integer('percent_bp'),
  frequency: text('frequency').notNull(),
  startOn: date('start_on', { mode: 'string' }),
  endOn: date('end_on', { mode: 'string' }),
  ownerId: uuid('owner_id'),
  sort: integer('sort').notNull().default(0),
});

export const offerPayments = pgTable('offer_payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  offerVersionId: uuid('offer_version_id')
    .notNull()
    .references(() => offerVersions.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  description: text('description'),
  amountCents: money('amount_cents').notNull(),
  dueOn: date('due_on', { mode: 'string' }),
  milestone: text('milestone'),
  settlementRef: text('settlement_ref'),
  sort: integer('sort').notNull().default(0),
});

export const offerPayFigures = pgTable('offer_pay_figures', {
  id: uuid('id').primaryKey().defaultRandom(),
  offerVersionId: uuid('offer_version_id')
    .notNull()
    .references(() => offerVersions.id, { onDelete: 'cascade' }),
  personLabel: text('person_label').notNull(),
  figureKind: text('figure_kind').notNull(),
  amountCents: money('amount_cents').notNull(),
  frequency: text('frequency').notNull().default('yearly'),
  sort: integer('sort').notNull().default(0),
});

export const approvals = pgTable(
  'approvals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subjectType: text('subject_type').notNull(),
    subjectId: uuid('subject_id').notNull(),
    dealId: uuid('deal_id').references(() => deals.id, { onDelete: 'cascade' }),
    requestedBy: uuid('requested_by').notNull(),
    approverId: uuid('approver_id').notNull(),
    ruleId: uuid('rule_id'),
    amountCents: money('amount_cents'),
    status: text('status').notNull().default('pending'),
    comment: text('comment'),
    decidedAt: ts('decided_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('approvals_approver_idx').on(t.approverId, t.status)],
);

export const agreementSignatories = pgTable('agreement_signatories', {
  id: uuid('id').primaryKey().defaultRandom(),
  dealId: uuid('deal_id')
    .notNull()
    .references(() => deals.id, { onDelete: 'cascade' }),
  offerVersionId: uuid('offer_version_id').notNull(),
  partyId: uuid('party_id'),
  name: text('name').notNull(),
  capacity: text('capacity').notNull(),
  side: text('side').notNull().default('seller'),
  signedOn: date('signed_on', { mode: 'string' }).notNull(),
  authorityDocumentId: uuid('authority_document_id'),
  recordedBy: uuid('recorded_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const dealConditions = pgTable('deal_conditions', {
  id: uuid('id').primaryKey().defaultRandom(),
  dealId: uuid('deal_id')
    .notNull()
    .references(() => deals.id, { onDelete: 'cascade' }),
  description: text('description').notNull(),
  ownerId: uuid('owner_id').references(() => users.id),
  dueOn: date('due_on', { mode: 'string' }),
  mandatory: boolean('mandatory').notNull().default(true),
  status: text('status').notNull().default('open'),
  note: text('note'),
  resolvedBy: uuid('resolved_by'),
  resolvedAt: ts('resolved_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Shops, catalogue, stock and supply requests

/** A shop in the network (brief: location). Code is permanent and human-readable. */
export const locations = pgTable(
  'locations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    type: text('type').notNull().default('hearing_care'),
    status: text('status').notNull().default('onboarding'),
    addressLine: text('address_line'),
    town: text('town').notNull(),
    postcode: text('postcode'),
    province: text('province'),
    regionId: uuid('region_id').references(() => regions.id),
    phone: text('phone'),
    email: text('email'),
    managerName: text('manager_name'),
    notes: text('notes'),
    dealId: uuid('deal_id').references(() => deals.id, { onDelete: 'set null' }),
    statusChangedAt: ts('status_changed_at'),
    lockVersion: integer('lock_version').notNull().default(1),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('locations_region_idx').on(t.regionId)],
);

/** Items HQ manages: materials the shops use, and products they sell (the selling list). */
export const items = pgTable(
  'items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    category: text('category').notNull().default('other'),
    unit: text('unit').notNull().default('pz'),
    description: text('description'),
    /** Selling-list price, as written in the price list. Products only. */
    salePriceCents: money('sale_price_cents'),
    /** Whether that price already includes VAT; null while head office has not confirmed it. */
    vatIncluded: boolean('vat_included'),
    /** VAT rate (%) added on top when the price is quoted without VAT (4 for hearing aids, 22 otherwise). */
    vatRate: integer('vat_rate'),
    /** Product line or accessory group, used to filter the selling list ("DIVA 2", "Paracerume"…). */
    line: text('line'),
    /** Hearing-aid style: cic, endo, ric, bte, open_fit, cros. */
    formFactor: text('form_factor'),
    /** A picture shipped with the app (path under /catalogo); an uploaded photo takes precedence. */
    imagePath: text('image_path'),
    // Hearing aid catalogue (Phase 2): reservations read the official price from here.
    brand: text('brand'),
    model: text('model'),
    /** Technology level as head office names it ("Premium", "Advanced", "Essential"…). */
    technologyLevel: text('technology_level'),
    /** available, on_order (longer lead time) or unavailable (cannot be reserved). */
    availability: text('availability').notNull().default('available'),
    /** Units on hand at the central warehouse. */
    warehouseStock: integer('warehouse_stock').notNull().default(0),
    reorderLevel: integer('reorder_level'),
    active: boolean('active').notNull().default(true),
    lockVersion: integer('lock_version').notNull().default(1),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('items_code_unique').on(sql`lower(${t.code})`), index('items_kind_idx').on(t.kind)],
);

/** A photo uploaded for a catalogue item, kept apart so lists never load the bytes. */
export const itemImages = pgTable('item_images', {
  itemId: uuid('item_id')
    .primaryKey()
    .references(() => items.id, { onDelete: 'cascade' }),
  contentType: text('content_type').notNull(),
  content: bytea('content').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** What each shop has on hand, per item. */
export const locationStock = pgTable(
  'location_stock',
  {
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    quantity: integer('quantity').notNull().default(0),
    updatedBy: uuid('updated_by'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.locationId, t.itemId] })],
);

export const supplyRequests = pgTable(
  'supply_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').notNull().unique(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    status: text('status').notNull().default('submitted'),
    priority: text('priority').notNull().default('normal'),
    neededBy: date('needed_by', { mode: 'string' }),
    note: text('note'),
    /** Raised by the shop itself, or by HQ on the shop's behalf. */
    raisedByHq: boolean('raised_by_hq').notNull().default(false),
    requestedBy: uuid('requested_by').references(() => users.id),
    decidedBy: uuid('decided_by').references(() => users.id),
    decidedAt: ts('decided_at'),
    decisionNote: text('decision_note'),
    closedAt: ts('closed_at'),
    lockVersion: integer('lock_version').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('supply_requests_location_idx').on(t.locationId), index('supply_requests_status_idx').on(t.status)],
);

export const supplyRequestLines = pgTable(
  'supply_request_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => supplyRequests.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id),
    position: integer('position').notNull().default(0),
    qtyRequested: integer('qty_requested').notNull(),
    qtyApproved: integer('qty_approved'),
    decisionReason: text('decision_reason'),
    qtyShipped: integer('qty_shipped').notNull().default(0),
    qtyReceived: integer('qty_received').notNull().default(0),
    /** Units shipped but reported missing or damaged on receipt. */
    qtyIssue: integer('qty_issue').notNull().default(0),
    /** Reported-missing units HQ decided not to send again (an authorised adjustment). */
    qtyWrittenOff: integer('qty_written_off').notNull().default(0),
  },
  (t) => [index('supply_request_lines_request_idx').on(t.requestId)],
);

export const shipments = pgTable(
  'shipments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').notNull().unique(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => supplyRequests.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('in_transit'),
    carrier: text('carrier'),
    tracking: text('tracking'),
    /** Italian transport document number (DDT). */
    ddtNumber: text('ddt_number'),
    note: text('note'),
    shippedBy: uuid('shipped_by').references(() => users.id),
    shippedAt: ts('shipped_at').notNull().defaultNow(),
    receivedBy: uuid('received_by').references(() => users.id),
    receivedAt: ts('received_at'),
    receiptNote: text('receipt_note'),
    hasIssue: boolean('has_issue').notNull().default(false),
  },
  (t) => [index('shipments_request_idx').on(t.requestId)],
);

export const shipmentLines = pgTable('shipment_lines', {
  id: uuid('id').primaryKey().defaultRandom(),
  shipmentId: uuid('shipment_id')
    .notNull()
    .references(() => shipments.id, { onDelete: 'cascade' }),
  lineId: uuid('line_id')
    .notNull()
    .references(() => supplyRequestLines.id, { onDelete: 'cascade' }),
  quantity: integer('quantity').notNull(),
  qtyAccepted: integer('qty_accepted'),
});

/** Stock ledger: every change to warehouse or shop stock, one row per movement. */
export const stockMovements = pgTable(
  'stock_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    /** Null for the central warehouse. */
    locationId: uuid('location_id').references(() => locations.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    quantity: integer('quantity').notNull(),
    balanceAfter: integer('balance_after').notNull(),
    requestId: uuid('request_id'),
    shipmentId: uuid('shipment_id'),
    reason: text('reason'),
    actorId: uuid('actor_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('stock_movements_item_idx').on(t.itemId), index('stock_movements_location_idx').on(t.locationId)],
);

/** The history of a supply request. Internal entries are visible to HQ only. */
export const supplyEvents = pgTable(
  'supply_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => supplyRequests.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    body: text('body'),
    internal: boolean('internal').notNull().default(false),
    data: jsonb('data').$type<Record<string, unknown>>(),
    actorId: uuid('actor_id').references(() => users.id),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('supply_events_request_idx').on(t.requestId)],
);

// ---------------------------------------------------------------------------
// Affiliated facilities: patients, AUDIOTEST screenings and teleaudiology (Phase 2)

/** A patient of one affiliated facility. Health data: only that facility and HQ clinical staff see it. */
export const patients = pgTable(
  'patients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Permanent reference, e.g. PZ-000123. */
    code: text('code').notNull().unique(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    /** Lower-case, accent-free "first last" for matching and search. */
    nameKey: text('name_key').notNull(),
    phone: text('phone'),
    phoneDigits: text('phone_digits'),
    age: integer('age'),
    ageRecordedOn: date('age_recorded_on'),
    // Identity (Miko, December 2026: complete and right before any test or contract; the codice fiscale is worked out).
    sex: text('sex'),
    birthDate: date('birth_date'),
    /** "Napoli (NA)" or the country, as shown; the code below is what the codice fiscale uses. */
    birthPlace: text('birth_place'),
    birthPlaceCode: text('birth_place_code'),
    taxCode: text('tax_code'),
    email: text('email'),
    addressLine: text('address_line'),
    streetNumber: text('street_number'),
    town: text('town'),
    province: text('province'),
    postcode: text('postcode'),
    // Consent, recorded with the operator, the time and the wording version.
    privacyAcceptedAt: ts('privacy_accepted_at'),
    healthConsentAt: ts('health_consent_at'),
    teleConsentAt: ts('tele_consent_at'),
    consentVersion: text('consent_version'),
    consentBy: uuid('consent_by').references(() => users.id),
    /** The patient's form (details and consents) signed: on the screen, or on paper and scanned back. */
    formSignedAt: ts('form_signed_at'),
    formSignMethod: text('form_sign_method').$type<'screen' | 'paper'>(),
    formSignatureId: uuid('form_signature_id'),
    notes: text('notes'),
    lockVersion: integer('lock_version').notNull().default(1),
    createdBy: uuid('created_by').references(() => users.id),
    updatedBy: uuid('updated_by').references(() => users.id),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('patients_location_idx').on(t.locationId, t.nameKey),
    index('patients_phone_idx').on(t.phoneDigits),
  ],
);

/** Versions of the screening protocol. One is active; approval by the clinical team ends trial mode. */
export const screeningProtocols = pgTable('screening_protocols', {
  id: uuid('id').primaryKey().defaultRandom(),
  version: integer('version').notNull().unique(),
  config: jsonb('config').$type<Record<string, unknown>>().notNull(),
  notes: text('notes'),
  active: boolean('active').notNull().default(false),
  /** Who approved it for patient use (name and qualification as written by HQ) and when. */
  approvedByName: text('approved_by_name'),
  approvedAt: ts('approved_at'),
  approvedBy: uuid('approved_by').references(() => users.id),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: ts('created_at').notNull().defaultNow(),
});

/** A validated headphone set-up: the digital level that gives 0 dB HL at each frequency. */
export const calibrationProfiles = pgTable('calibration_profiles', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  headphoneModel: text('headphone_model').notNull(),
  deviceNote: text('device_note'),
  volumeInstruction: text('volume_instruction'),
  referenceDbfs: jsonb('reference_dbfs').$type<Record<string, number>>().notNull(),
  maxLevel: integer('max_level').notNull(),
  validatedByName: text('validated_by_name'),
  validatedOn: date('validated_on'),
  validUntil: date('valid_until'),
  active: boolean('active').notNull().default(true),
  lockVersion: integer('lock_version').notNull().default(1),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** One AUDIOTEST screening. The result is recomputed by the server from the recorded trials. */
/**
 * Every signature of a patient's form, kept for the record: a signature drawn on the screen (its strokes), or the
 * paper form signed by hand and uploaded. A new one is needed when the patient's identity details change.
 */
/** Each signature line of the ODIENS contract signed on the screen, kept for the record (also after a change). */
export const reservationSignatures = pgTable(
  'reservation_signatures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reservationId: uuid('reservation_id')
      .notNull()
      .references(() => reservations.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    strokes: jsonb('strokes').$type<{ width: number; height: number; strokes: [number, number][][] }>().notNull(),
    /** Fingerprint of the contract as signed: products, prices, payment, insurance, patient. */
    contractHash: text('contract_hash').notNull(),
    signedBy: uuid('signed_by').references(() => users.id),
    signedAt: ts('signed_at').notNull().defaultNow(),
  },
  (t) => [index('reservation_signatures_idx').on(t.reservationId, t.signedAt)],
);

export const patientSignatures = pgTable(
  'patient_signatures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    method: text('method').$type<'screen' | 'paper'>().notNull(),
    strokes: jsonb('strokes').$type<{ width: number; height: number; strokes: [number, number][][] }>(),
    content: bytea('content'),
    mime: text('mime'),
    filename: text('filename'),
    sizeBytes: integer('size_bytes'),
    sha256: text('sha256'),
    /** The details the patient signed for (name, sex, birth, codice fiscale, consents), as a fingerprint. */
    detailsHash: text('details_hash').notNull(),
    consentVersion: text('consent_version').notNull(),
    signedBy: uuid('signed_by').references(() => users.id),
    signedAt: ts('signed_at').notNull().defaultNow(),
  },
  (t) => [index('patient_signatures_patient_idx').on(t.patientId, t.signedAt)],
);

export const screenings = pgTable(
  'screenings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').notNull().unique(),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    operatorId: uuid('operator_id').references(() => users.id),
    protocolId: uuid('protocol_id').references(() => screeningProtocols.id),
    /** The protocol and level ceilings used, frozen at the start. */
    config: jsonb('config').$type<Record<string, unknown>>().notNull(),
    calibrationId: uuid('calibration_id').references(() => calibrationProfiles.id),
    calibration: jsonb('calibration').$type<Record<string, unknown>>(),
    mode: text('mode').notNull(),
    /** Run before the protocol was approved by the clinical team. */
    trial: boolean('trial').notNull(),
    status: text('status').notNull().default('in_progress'),
    checks: jsonb('checks').$type<Record<string, unknown>>(),
    trials: jsonb('trials').$type<unknown[]>(),
    summary: jsonb('summary').$type<Record<string, unknown>>(),
    interpretation: jsonb('interpretation').$type<Record<string, unknown>>(),
    outcome: text('outcome'),
    repeatOf: uuid('repeat_of'),
    startedAt: ts('started_at').notNull().defaultNow(),
    completedAt: ts('completed_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('screenings_location_idx').on(t.locationId, t.createdAt), index('screenings_patient_idx').on(t.patientId)],
);

/** VISTATEST: an indicative vision screening at a facility; every score is recomputed from the stored answers. */
export const visionScreenings = pgTable(
  'vision_screenings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').notNull().unique(),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    operatorId: uuid('operator_id').references(() => users.id),
    /** Run before the clinical team approved VISTATEST for patient use. */
    trial: boolean('trial').notNull(),
    status: text('status').notNull().default('in_progress'),
    /** Screen calibration, distance, correction worn and the conditions confirmed by the operator. */
    setup: jsonb('setup').$type<Record<string, unknown>>(),
    /** The answers of every test, as recorded. */
    trials: jsonb('trials').$type<Record<string, unknown>>().notNull().default({}),
    /** Scores recomputed from the answers. */
    results: jsonb('results').$type<Record<string, unknown>>().notNull().default({}),
    findings: jsonb('findings').$type<unknown[]>(),
    outcome: text('outcome'),
    startedAt: ts('started_at').notNull().defaultNow(),
    completedAt: ts('completed_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('vision_screenings_location_idx').on(t.locationId, t.createdAt), index('vision_screenings_patient_idx').on(t.patientId)],
);

/** A teleaudiology consultation asked for by a facility and handled by the HQ desk. */
export const teleConsults = pgTable(
  'tele_consults',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').notNull().unique(),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    screeningId: uuid('screening_id').references(() => screenings.id),
    kind: text('kind').notNull(),
    /** The slot the facility asked for (appointments). */
    preferredAt: ts('preferred_at'),
    scheduledAt: ts('scheduled_at'),
    status: text('status').notNull().default('requested'),
    specialistName: text('specialist_name'),
    joinUrl: text('join_url'),
    notes: text('notes'),
    report: text('report'),
    reportAt: ts('report_at'),
    reportBy: uuid('report_by').references(() => users.id),
    cancelReason: text('cancel_reason'),
    requestedBy: uuid('requested_by').references(() => users.id),
    statusChangedAt: ts('status_changed_at').notNull().defaultNow(),
    lockVersion: integer('lock_version').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('tele_consults_location_idx').on(t.locationId, t.status), index('tele_consults_status_idx').on(t.status, t.scheduledAt)],
);

/** Small network-wide settings (key → JSON value), e.g. which reservation documents are required. */
export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<unknown>().notNull(),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** A hearing aid reservation and contract, prepared by a facility and verified by head office. */
export const reservations = pgTable(
  'reservations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Contract number, given at the first submission (CT-2026-00001). */
    number: text('number').unique(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id),
    screeningId: uuid('screening_id').references(() => screenings.id),
    status: text('status').notNull().default('draft'),
    /** The patient's details as they were when the reservation was submitted. */
    patientSnapshot: jsonb('patient_snapshot').$type<Record<string, unknown>>(),
    subtotalCents: money('subtotal_cents').notNull().default(0),
    discountCents: money('discount_cents').notNull().default(0),
    discountReason: text('discount_reason'),
    discountBy: uuid('discount_by').references(() => users.id),
    totalCents: money('total_cents').notNull().default(0),
    paymentMethod: text('payment_method'),
    paymentOther: text('payment_other'),
    financingProvider: text('financing_provider'),
    installmentsCount: integer('installments_count'),
    installmentCents: money('installment_cents'),
    initialDepositCents: money('initial_deposit_cents'),
    financingStatus: text('financing_status'),
    depositReceivedCents: money('deposit_received_cents').notNull().default(0),
    paymentStatus: text('payment_status').notNull().default('unpaid'),
    paymentNotes: text('payment_notes'),
    requirements: text('requirements'),
    notes: text('notes'),
    // The ODIENS form (Miko, December 2026): prescription, insurance, ASL, audioprotesista, and the signed contract.
    prescriptionSource: text('prescription_source'),
    insurance: boolean('insurance'),
    aslPractice: boolean('asl_practice').notNull().default(false),
    asl: text('asl'),
    audioprosthetist: text('audioprosthetist'),
    /** Signed on the screen (all signature lines) or uploaded signed on paper; cleared when the contract changes. */
    contractSignedAt: ts('contract_signed_at'),
    contractSignMethod: text('contract_sign_method').$type<'screen' | 'paper'>(),
    contractHash: text('contract_hash'),
    /** What head office asked the facility to fix, while the status is docs_required. */
    requestMessage: text('request_message'),
    shippingCarrier: text('shipping_carrier'),
    shippingTracking: text('shipping_tracking'),
    expectedDeliveryOn: date('expected_delivery_on'),
    /** When head office put the hearing aids into production and shipped them (module 05). */
    productionStartedAt: ts('production_started_at'),
    shippedAt: ts('shipped_at'),
    cancelReason: text('cancel_reason'),
    createdBy: uuid('created_by').references(() => users.id),
    submittedBy: uuid('submitted_by').references(() => users.id),
    submittedAt: ts('submitted_at'),
    firstSubmittedAt: ts('first_submitted_at'),
    approvedAt: ts('approved_at'),
    approvedBy: uuid('approved_by').references(() => users.id),
    deliveredAt: ts('delivered_at'),
    /** The day the patient received the hearing aids, as the facility confirmed it (may be before deliveredAt). */
    deliveredOn: date('delivered_on'),
    deliveryConfirmedBy: uuid('delivery_confirmed_by').references(() => users.id),
    statusChangedAt: ts('status_changed_at').notNull().defaultNow(),
    lockVersion: integer('lock_version').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('reservations_location_idx').on(t.locationId, t.status),
    index('reservations_status_idx').on(t.status, t.statusChangedAt),
    index('reservations_patient_idx').on(t.patientId),
    index('reservations_sales_idx').on(t.locationId, t.firstSubmittedAt),
  ],
);

/** One product on a reservation; the price is copied from the catalogue and never changes after. */
export const reservationLines = pgTable(
  'reservation_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reservationId: uuid('reservation_id')
      .notNull()
      .references(() => reservations.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id').references(() => items.id),
    /** hearing_aid (one per ear) or accessory. */
    kind: text('kind').notNull(),
    side: text('side'),
    quantity: integer('quantity').notNull().default(1),
    code: text('code').notNull(),
    name: text('name').notNull(),
    brand: text('brand'),
    model: text('model'),
    technologyLevel: text('technology_level'),
    listPriceCents: money('list_price_cents').notNull(),
    vatIncluded: boolean('vat_included'),
    vatRate: integer('vat_rate'),
    /** Price charged per unit, VAT included. */
    unitCents: money('unit_cents').notNull(),
    /** Serial numbers of the hearing aids, filled in by head office when known (a binaural kit has both). */
    serialRight: text('serial_right'),
    serialLeft: text('serial_left'),
    sort: integer('sort').notNull().default(0),
  },
  (t) => [index('reservation_lines_res_idx').on(t.reservationId)],
);

/** An uploaded document or photo for a reservation, with head office's check. */
export const reservationDocuments = pgTable(
  'reservation_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reservationId: uuid('reservation_id')
      .notNull()
      .references(() => reservations.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    page: integer('page').notNull().default(1),
    filename: text('filename').notNull(),
    mime: text('mime').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    width: integer('width'),
    height: integer('height'),
    /** Warnings from the quality check on the device (blurry, dark, small). */
    qualityFlags: text('quality_flags').array(),
    reviewStatus: text('review_status').notNull().default('pending'),
    reviewNote: text('review_note'),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewedAt: ts('reviewed_at'),
    uploadedBy: uuid('uploaded_by').references(() => users.id),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('reservation_documents_res_idx').on(t.reservationId, t.kind)],
);

export const reservationDocumentBlobs = pgTable('reservation_document_blobs', {
  documentId: uuid('document_id')
    .primaryKey()
    .references(() => reservationDocuments.id, { onDelete: 'cascade' }),
  content: bytea('content').notNull(),
});

/** The history of a reservation: every status change and message, with who and when. */
export const reservationEvents = pgTable(
  'reservation_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reservationId: uuid('reservation_id')
      .notNull()
      .references(() => reservations.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status'),
    body: text('body'),
    data: jsonb('data').$type<Record<string, unknown>>(),
    actorId: uuid('actor_id').references(() => users.id),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('reservation_events_res_idx').on(t.reservationId)],
);

// ---------------------------------------------------------------------------
// Commissions (module 06)

/**
 * A commercial agreement set by head office: how much a facility earns on what it sells. Network-wide or for one
 * facility, on every product, a family or one catalogue item, with dates and an eligibility condition.
 */
export const commissionRules = pgTable(
  'commission_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    description: text('description'),
    /** percent or fixed. */
    kind: text('kind').notNull(),
    /** Percent: basis points (1250 = 12.5%). Fixed: cents per unit. */
    value: integer('value').notNull(),
    /** net (VAT excluded) or gross; percentages only. */
    base: text('base').notNull().default('net'),
    /** all, hearing_aids, accessories or item. */
    products: text('products').notNull().default('all'),
    itemId: uuid('item_id').references(() => items.id),
    /** A facility-specific agreement; null for the whole network. */
    locationId: uuid('location_id').references(() => locations.id),
    /** approved, delivered or delivered_paid. */
    eligibility: text('eligibility').notNull().default('delivered'),
    validFrom: date('valid_from'),
    validTo: date('valid_to'),
    /** Promotional rules add to the standard rule instead of replacing it. */
    promo: boolean('promo').notNull().default(false),
    active: boolean('active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id),
    updatedBy: uuid('updated_by').references(() => users.id),
    lockVersion: integer('lock_version').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('commission_rules_active_idx').on(t.active, t.locationId), index('commission_rules_item_idx').on(t.itemId)],
);

/** A payment run: the approved commissions of one facility, then the payment made against them. */
export const commissionPayments = pgTable(
  'commission_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** PG-2026-0001. */
    number: text('number').notNull().unique(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    /** awaiting, paid or cancelled. */
    status: text('status').notNull().default('awaiting'),
    totalCents: money('total_cents').notNull().default(0),
    paidOn: date('paid_on'),
    /** Bank transfer reference (CRO/TRN) or other payment reference. */
    reference: text('reference'),
    note: text('note'),
    createdBy: uuid('created_by').references(() => users.id),
    paidBy: uuid('paid_by').references(() => users.id),
    paidAt: ts('paid_at'),
    cancelledBy: uuid('cancelled_by').references(() => users.id),
    cancelledAt: ts('cancelled_at'),
    cancelReason: text('cancel_reason'),
    lockVersion: integer('lock_version').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('commission_payments_location_idx').on(t.locationId, t.status)],
);

/**
 * One commission (a contract × a rule) or an adjustment. Estimated and pending ones follow the rules; from
 * "accrued" on they are frozen, with the rule as it was kept in `ruleSnapshot`.
 */
export const commissions = pgTable(
  'commissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** CM-2026-000001, given when the commission accrues or the adjustment is made. */
    number: text('number').unique(),
    /** commission or adjustment. */
    kind: text('kind').notNull().default('commission'),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    reservationId: uuid('reservation_id').references(() => reservations.id),
    ruleId: uuid('rule_id').references(() => commissionRules.id),
    ruleSnapshot: jsonb('rule_snapshot').$type<Record<string, unknown>>(),
    status: text('status').notNull(),
    eligibility: text('eligibility'),
    units: integer('units').notNull().default(0),
    /** The value the percentage was taken on (after discount, net or gross). */
    baseCents: money('base_cents').notNull().default(0),
    /** Negative for a deduction. */
    amountCents: money('amount_cents').notNull(),
    contractValueCents: money('contract_value_cents'),
    /** Per-line breakdown of the calculation. */
    detail: jsonb('detail').$type<unknown[]>(),
    /** The day it became due. */
    accruedOn: date('accrued_on'),
    approvedAt: ts('approved_at'),
    approvedBy: uuid('approved_by').references(() => users.id),
    paymentId: uuid('payment_id').references(() => commissionPayments.id),
    cancelledAt: ts('cancelled_at'),
    cancelledBy: uuid('cancelled_by').references(() => users.id),
    cancelReason: text('cancel_reason'),
    /** Why an adjustment was made. */
    reason: text('reason'),
    /** The commission an adjustment or reversal refers to. */
    relatedId: uuid('related_id'),
    createdBy: uuid('created_by').references(() => users.id),
    lockVersion: integer('lock_version').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('commissions_contract_rule_unique').on(t.reservationId, t.ruleId).where(sql`${t.kind} = 'commission'`),
    index('commissions_location_idx').on(t.locationId, t.status),
    index('commissions_reservation_idx').on(t.reservationId),
    index('commissions_payment_idx').on(t.paymentId),
    index('commissions_accrued_idx').on(t.accruedOn),
  ],
);

/**
 * The assistant's conversation log (December 2026): every question asked to Oto, how it was answered and whether it
 * helped, so head office can see what it could not answer and add it to the knowledge base. Personal details typed
 * by mistake (codice fiscale, phone numbers, emails) are masked before saving.
 */
export const assistantMessages = pgTable(
  'assistant_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    locationId: uuid('location_id').references(() => locations.id),
    text: text('text').notNull(),
    /** The question folded (lower case, no accents), to group the same question asked in different ways. */
    normalized: text('normalized').notNull(),
    /** answered, clarify, suggested, unanswered, out_of_scope, smalltalk, more. */
    outcome: text('outcome').notNull(),
    entryId: text('entry_id'),
    confidence: doublePrecision('confidence'),
    via: text('via').notNull().default('text'),
    page: text('page'),
    helpful: boolean('helpful'),
    resolvedAt: ts('resolved_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('assistant_messages_outcome_idx').on(t.outcome, t.createdAt), index('assistant_messages_normalized_idx').on(t.normalized)],
);

/**
 * Screening 112 (Miko, December 2026): a check-up by areas for one patient, from Miko's own engine (112 tests in 16
 * areas). The shop picks the areas, runs the tests in order and prints the report for the doctor. Each area with at
 * least one test done costs €20 (see telemed_charges). The patient's age and sex are kept as they were on the day, so
 * the tests offered and the calculations stay the same later.
 */
export const checkups = pgTable(
  'checkups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').notNull().unique(),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    operatorId: uuid('operator_id').references(() => users.id),
    /** open, completed, cancelled. */
    status: text('status').notNull().default('open'),
    /** Run before the clinical team approved Screening 112 for patient use. */
    trial: boolean('trial').notNull(),
    /** Age, sex, months and days of life on the day (Miko's patient card). */
    person: jsonb('person').$type<{ age: number; sex: 'M' | 'F' | ''; monthsOld: number; daysOld: number }>().notNull(),
    /** The tests chosen, in Miko's order. */
    tests: jsonb('tests').$type<string[]>().notNull().default([]),
    /** Tests left out on the day. */
    skipped: jsonb('skipped').$type<string[]>().notNull().default([]),
    /** Revision of Miko's engine used. */
    engine: text('engine').notNull(),
    cancelReason: text('cancel_reason'),
    startedAt: ts('started_at').notNull().defaultNow(),
    completedAt: ts('completed_at'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('checkups_location_idx').on(t.locationId, t.startedAt), index('checkups_patient_idx').on(t.patientId)],
);

/** One test of a Screening 112 check-up: what was answered and the result worked out from it. */
export const checkupResults = pgTable(
  'checkup_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    checkupId: uuid('checkup_id')
      .notNull()
      .references(() => checkups.id),
    testId: text('test_id').notNull(),
    area: text('area').notNull(),
    /** What the screen sent: the form's answers, the questionnaire's answers or the run of a listening or symbol test. */
    input: jsonb('input').$type<Record<string, unknown>>().notNull(),
    /** Miko's result, worked out again on the server. */
    result: jsonb('result').$type<Record<string, unknown>>().notNull(),
    /** The result carries a warning for the doctor. */
    alert: boolean('alert').notNull().default(false),
    doneBy: uuid('done_by').references(() => users.id),
    doneAt: ts('done_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('checkup_results_test_uq').on(t.checkupId, t.testId)],
);

/**
 * Exams and documents attached to a check-up (Miko's app: "Esami e documenti" for the whole check-up, "Allegati del
 * test" for one test): PDF, JPG or PNG, at most 5 files and 20 pages. The original is kept; his report code turns each
 * page into an image of the report ("ALLEGATO 01 / 02 · PAG. 01 / 03").
 */
export const checkupFiles = pgTable(
  'checkup_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    checkupId: uuid('checkup_id')
      .notNull()
      .references(() => checkups.id, { onDelete: 'cascade' }),
    /** The test it belongs to, or null for the whole check-up. */
    scope: text('scope'),
    name: text('name').notNull(),
    mime: text('mime').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    /** Pages counted by his report code when it was attached. */
    pages: integer('pages').notNull(),
    sha256: text('sha256').notNull(),
    content: bytea('content').notNull(),
    addedBy: uuid('added_by').references(() => users.id),
    addedAt: ts('added_at').notNull().defaultNow(),
  },
  (t) => [index('checkup_files_checkup_idx').on(t.checkupId, t.addedAt)],
);

/**
 * Telemedicine charges (Miko, December 2026): every screening test costs €20; a live consultation with the doctor
 * afterwards +€29; or both booked together €49. Staff collect at the counter and mark it paid; head office sees the
 * totals per shop. Amounts in cents.
 */
export const telemedCharges = pgTable(
  'telemed_charges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id),
    /** hearing_test, vision_test, hearing_bundle, vision_bundle, checkup_area, consult. */
    service: text('service').notNull(),
    amountCents: integer('amount_cents').notNull(),
    screeningId: uuid('screening_id').references(() => screenings.id),
    visionId: uuid('vision_id').references(() => visionScreenings.id),
    /** The test charge a consultation was added to. */
    parentId: uuid('parent_id').references((): AnyPgColumn => telemedCharges.id),
    appointmentId: uuid('appointment_id').references((): AnyPgColumn => appointments.id),
    /** Screening 112: the check-up and the area charged (€20 per area). */
    checkupId: uuid('checkup_id').references(() => checkups.id),
    area: text('area'),
    /** due, paid, cancelled. */
    status: text('status').notNull().default('due'),
    paidAt: ts('paid_at'),
    paidMethod: text('paid_method'),
    paidBy: uuid('paid_by').references(() => users.id),
    note: text('note'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('telemed_charges_location_idx').on(t.locationId, t.createdAt),
    uniqueIndex('telemed_charges_screening_uq').on(t.screeningId),
    uniqueIndex('telemed_charges_vision_uq').on(t.visionId),
    uniqueIndex('telemed_charges_parent_uq').on(t.parentId),
    uniqueIndex('telemed_charges_checkup_area_uq').on(t.checkupId, t.area),
  ],
);

/** A shop's calendar settings: opening hours, slot length, how many people at once, and its public booking link. */
export const bookingSettings = pgTable('booking_settings', {
  locationId: uuid('location_id')
    .primaryKey()
    .references(() => locations.id),
  hours: jsonb('hours').$type<Record<string, [string, string][]>>().notNull(),
  slotMinutes: integer('slot_minutes').notNull().default(30),
  capacity: integer('capacity').notNull().default(1),
  /** The shop's own link: /prenota/<slug>. */
  publicSlug: text('public_slug').notNull().unique(),
  linkEnabled: boolean('link_enabled').notNull().default(true),
  /** Closed on Italian national holidays (Christmas, Easter Monday, 1 May…) unless the shop opens then by rota. */
  closedOnHolidays: boolean('closed_on_holidays').notNull().default(true),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** An appointment in a shop's calendar, booked by staff or by the patient through the shop's link. */
export const appointments = pgTable(
  'appointments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    service: text('service').notNull(),
    startsAt: ts('starts_at').notNull(),
    endsAt: ts('ends_at').notNull(),
    /** booked, arrived, done, no_show, cancelled. */
    status: text('status').notNull().default('booked'),
    patientId: uuid('patient_id').references(() => patients.id),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    phone: text('phone').notNull(),
    email: text('email'),
    note: text('note'),
    /** staff or link. */
    source: text('source').notNull(),
    consentAt: ts('consent_at'),
    cancelReason: text('cancel_reason'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('appointments_location_start_idx').on(t.locationId, t.startsAt), index('appointments_patient_idx').on(t.patientId)],
);
