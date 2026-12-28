/**
 * Checks the web app's translations (run with `npm run i18n:check`):
 *   1. every key used in the code exists in English and Italian (plural keys may use _one/_other),
 *   2. every {{variable}} in a translation is passed where the key is used,
 *   3. English and Italian define exactly the same keys, and none is empty.
 * Dynamic keys such as t(`stage.${s}`) are expanded from the vocabularies in DYNAMIC below.
 * Exits with code 1 on any problem.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'web', 'src');

// ---------------------------------------------------------------------------
// 1. Find every t('key', { vars }) call in the web app.

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
}

/** From an opening bracket at `i`, return the text up to and including its matching bracket. */
function balanced(s, i) {
  let depth = 0;
  let quote = null;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (quote) {
      if (c === '\\') j++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c) && --depth === 0) return s.slice(i, j + 1);
  }
  return s.slice(i);
}

/** Top-level property names of an object literal "{ a: 1, b, c: f(x) }". */
function topKeys(obj) {
  const body = obj.slice(1, -1);
  const parts = [];
  let cur = '';
  let depth = 0;
  let quote = null;
  for (const c of body) {
    if (quote) {
      cur += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') quote = c;
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) depth--;
    if (c === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += c;
  }
  parts.push(cur);
  return parts.map((p) => p.trim().match(/^([A-Za-z_$][\w$]*)\s*(:|$)/)?.[1]).filter(Boolean);
}

const usage = new Map();
for (const file of walk(SRC)) {
  if (file.includes(`${path.sep}locales${path.sep}`)) continue;
  const s = fs.readFileSync(file, 'utf8');
  const re = /\b(?:i18n\.)?t\(\s*(['`])/g;
  let m;
  while ((m = re.exec(s))) {
    const call = balanced(s, s.indexOf('(', m.index));
    const km = call.match(/^\(\s*(['`])((?:(?!\1).)*)\1\s*(,\s*(\{[\s\S]*\}))?/);
    if (!km) continue;
    const key = km[2];
    const entry = usage.get(key) ?? { vars: new Set(), files: new Set() };
    entry.files.add(path.relative(SRC, file));
    if (km[4]) for (const v of topKeys(balanced(km[4], 0))) if (v !== 'defaultValue') entry.vars.add(v);
    usage.set(key, entry);
  }
}

// ---------------------------------------------------------------------------
// 2. Vocabularies for dynamic keys, read from the shared enums and the server's gate codes.

const enumsSrc = fs.readFileSync(path.join(ROOT, 'shared/src/enums.ts'), 'utf8');
const ENUMS = {};
for (const m of enumsSrc.matchAll(/export const (\w+)\s*(?::[^=]+)?=\s*\[([^\]]*)\]/g)) ENUMS[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map((x) => x[1]);
for (const m of fs.readFileSync(path.join(ROOT, 'shared/src/supplies.ts'), 'utf8').matchAll(/export const (\w+)\s*=\s*\[([^\]]*)\] as const/g)) ENUMS[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map((x) => x[1]);
for (const m of fs.readFileSync(path.join(ROOT, 'shared/src/intake.ts'), 'utf8').matchAll(/export const (\w+)\s*=\s*\[([^\]]*)\]/g)) ENUMS[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map((x) => x[1]);
// Phase 2: AUDIOTEST and teleaudiology (shared/src/audiotest.ts, shared/src/care.ts).
for (const f of ['shared/src/audiotest.ts', 'shared/src/care.ts', 'shared/src/vision.ts', 'shared/src/sales.ts', 'shared/src/commissions.ts', 'shared/src/buying.ts']) for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/export const (\w+)\s*=\s*\[([^\]]*)\]/g)) ENUMS[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map((x) => x[1]);
const gatesSrc = fs.readFileSync(path.join(ROOT, 'server/src/modules/deals/gates.ts'), 'utf8');

// Activity and notification messages: codes the server writes (msg: 'code' / kind: 'code' with params).
const serverSrc = ['server/src/modules', 'server/src/jobs', 'server/src/db/seed.ts']
  .flatMap((p) => {
    const full = path.join(ROOT, p);
    return fs.statSync(full).isDirectory() ? walk(full) : [full];
  })
  .map((f) => fs.readFileSync(f, 'utf8'))
  .join('\n');
const logCodes = [...new Set([...serverSrc.matchAll(/msg: (?:[^,{}]*\? )?'(\w+)'(?: : '(\w+)')?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean))];
// Approval decisions build their code from the status: approved / rejected, with or without a comment.
logCodes.push('approved', 'approvedWithComment', 'rejected', 'rejectedWithComment');
const notifCodes = [...new Set([...serverSrc.matchAll(/kind: '(\w+)',[^\n]*params:|kind: '(\w+)',\n(?:[^\n]*\n){0,5}?\s*params:/g)].map((m) => m[1] ?? m[2]))];
// Decision notifications pick their code from the outcome.
for (const m of serverSrc.matchAll(/kind: \w+ === '\w+' \? '(\w+)' : '(\w+)'/g)) notifCodes.push(m[1], m[2]);
// …or from how the record arrived (client form or personal invitation).
for (const m of serverSrc.matchAll(/kind: \w+ \? '(\w+)' : '(\w+)'/g)) notifCodes.push(m[1], m[2]);
// Teleaudiology desk updates pick their code from the action.
notifCodes.push('tele_scheduled', 'tele_started', 'tele_completed', 'tele_cancelled');
// Contracts office actions on a reservation pick their code from the action.
notifCodes.push('reservation_docs_required', 'reservation_approved', 'reservation_status', 'reservation_cancelled');

const DYNAMIC = {
  // Screening 112 (Miko's check-up by areas).
  'checkup.status': ['open', 'completed', 'cancelled'],
  'checkup.eye': ['Destro', 'Sinistro'],
  'checkup.filter': ['new', 'device'],
  'checkup.list': ['all', 'open', 'completed'],
  // Shops, catalogue and materials requests (shared/src/supplies.ts).
  'supply.status': ENUMS.SUPPLY_STATUSES,
  'supply.step': ['submitted', 'approved', 'in_delivery', 'delivered'],
  'supply.tab': ['todo', 'open', 'issues', 'delivered', 'all'],
  'supply.empty': ['todo', 'open', 'issues', 'delivered', 'all'],
  'supply.priority': ENUMS.SUPPLY_PRIORITIES,
  'supply.quickReason': ['outOfStock', 'tooMany', 'alreadySent', 'notForShop'],
  'supply.ev': ['approved', 'cancelled', 'comment', 'rejected'],
  'location.status': ENUMS.LOCATION_STATUSES,
  'location.statusBody': ENUMS.LOCATION_STATUSES,
  'centre.tab': ['all', 'open', 'submitted', 'delivered'],
  itemCategory: ENUMS.ITEM_CATEGORIES,
  itemKind: ENUMS.ITEM_KINDS,
  'itemKind.filter': ['all', ...ENUMS.ITEM_KINDS],
  'itemKind.hint': ENUMS.ITEM_KINDS,
  'catalogue.tab': ENUMS.ITEM_KINDS,
  'catalogue.tabBody': ENUMS.ITEM_KINDS,
  'catalogue.empty': ENUMS.ITEM_KINDS,
  'catalogue.mode': ['add', 'remove', 'set'],
  'catalogue.modeHint': ['add', 'remove', 'set'],
  'catalogue.reasonPh': ['add', 'remove', 'set'],
  movement: ['restock', 'count', 'dispatch', 'receipt', 'correction'],
  // Selling list: photos, filters and VAT (shared/src/supplies.ts).
  formFactor: ENUMS.FORM_FACTORS,
  priceBand: ['lt50', '50_500', '500_1000', '1000_3000', 'gte3000'],
  vatFilter: ['included', 'plus', 'unknown'],
  'product.views': ['grid', 'list'],
  // Personal form invitations.
  'invites.status': ['completed', 'revoked', 'expired', 'opened', 'sent', 'failed', 'waiting'],
  'invites.lang': ['it', 'en'],
  'invites.tab': ['open', 'completed', 'all'],
  'invites.empty': ['open', 'completed', 'all'],
  roleHint: ENUMS.ROLES,
  acquisitionType: ENUMS.ACQUISITION_TYPES,
  activityKind: ENUMS.ACTIVITY_KINDS,
  'appearance.accents': ['otofarma', 'blue', 'teal', 'violet', 'rose', 'amber', 'graphite'],
  'appearance.modes': ['light', 'dark', 'system'],
  'appearance.theme': ['light', 'dark', 'system'],
  'approvals.empty': ['pending', 'decided', 'submitted'],
  'approvals.tab': ['pending', 'decided', 'submitted'],
  'auth.asidePoint': ['one', 'two', 'three'],
  basis: ENUMS.OBLIGATION_BASIS,
  businessType: ENUMS.BUSINESS_TYPES,
  'centre.items': ['staff', 'hours', 'launch', 'stock'].flatMap((k) => [`${k}.title`, `${k}.body`]),
  dealModel: ENUMS.DEAL_MODELS,
  // Miko's negotiation statuses and the phases that group them (shared/src/enums.ts).
  dealStatus: ENUMS.DEAL_STATUSES,
  dealStatusShort: ENUMS.DEAL_STATUSES,
  statusPhase: ['registration', 'evaluation', 'mandate', 'financial', 'agreement', 'welcome', 'outside'],
  spaceShort: ENUMS.INTAKE_SPACE,
  'deals.view': ['board', 'list'],
  diffField: ['kind', 'title', 'validUntil', 'acquisitionType', 'percentAcquired', 'agreedPrice', 'fixedConsideration', 'payableToSellers', 'debt', 'terms', 'sites', 'obligations', 'payments', 'payFigures'],
  'diligence.filter': ['all', 'offer', 'closing'],
  'diligence.for': ENUMS.MILESTONES,
  'diligence.status': ENUMS.DILIGENCE_STATUS,
  // Phase 2: AUDIOTEST, patients and teleaudiology.
  'audiotest.band': ENUMS.HEARING_BANDS,
  'audiotest.check.headphones': ['ok', 'skipped'],
  'audiotest.check.noise': ['quiet', 'moderate', 'noisy', 'not_measured'],
  'audiotest.daily': ['conversation', 'noise', 'tv', 'quietVoices'].flatMap((k) => [`${k}.title`, `${k}.body`]),
  'audiotest.ear': ENUMS.EARS,
  'audiotest.earPattern': ['none', 'high', 'low', 'broad'],
  'audiotest.flow': ['patient', 'checks', 'test', 'result'],
  'audiotest.hero': ENUMS.SCREENING_OUTCOMES,
  'audiotest.heroBody': ENUMS.SCREENING_OUTCOMES,
  'audiotest.msg': ['passWithin', 'passCheck', 'incomplete', 'unreliable', 'repeat', 'broad', 'highFreq', 'lowFreq', 'speechNoise', 'hearNotUnderstand', 'oneEarRight', 'oneEarLeft', 'asymmetry', 'specialist'],
  'audiotest.outcome': ENUMS.SCREENING_OUTCOMES,
  'audiotest.run.intro': ['one', 'two', 'three', 'four'],
  'audiotest.run.problem': ['none', 'swapped', 'both', 'mixed'],
  'audiotest.run.where': ['left', 'both', 'right', 'none'],
  'audiotest.sound': ['birds', 'watch', 'tap', 'dog', 'piano', 'phone', 'car', 'plane'],
  'clinical.issue': ['frequencies', 'ears', 'levels', 'startLevel', 'screeningLevel', 'steps', 'maxTrials', 'catchRate', 'timing', 'config'],
  'clinical.method': ENUMS.SCREENING_METHODS,
  'desk.done': ['schedule', 'start', 'complete', 'cancel', 'edit'],
  'facility.journey': ['register', 'audiotest', 'result', 'tele', 'reservation', 'transmit', 'production', 'delivery', 'accrual', 'payout'].flatMap((k) => [`${k}.title`, `${k}.body`]),
  'facility.module': ENUMS.FACILITY_MODULES.flatMap((k) => [`${k}.title`, `${k}.body`]),
  // Phase 2, step 2: hearing-aid reservations and the contracts office (shared/src/care.ts).
  'res.status': ENUMS.RESERVATION_STATUSES,
  'res.statusHint': ENUMS.RESERVATION_STATUSES,
  'res.statusHintHq': ENUMS.RESERVATION_STATUSES,
  'res.track': ['sent', 'review', 'approved', 'production', 'shipped', 'arrived', 'delivered'],
  'res.side': ENUMS.RESERVATION_SIDES,
  'res.ear': ENUMS.RESERVATION_SIDES,
  'res.method': ENUMS.PAYMENT_METHODS,
  'res.financing': ENUMS.FINANCING_STATUSES,
  'res.payStatus': ENUMS.PAYMENT_STATUSES,
  'res.docKind': [...ENUMS.RESERVATION_DOCS, 'delivery'],
  'res.docHint': ENUMS.RESERVATION_DOCS,
  'res.quality': ['dark', 'bright', 'blurry', 'small', 'darkHint', 'brightHint', 'blurryHint', 'smallHint'],
  'res.check': ['lines_none', 'payment_invalid'],
  'res.check.payment': ['method', 'other', 'installmentsCount', 'installmentCents'],
  'res.field': ['firstName', 'lastName', 'birthDate', 'birthPlace', 'taxCode', 'addressLine', 'streetNumber', 'town', 'province', 'postcode', 'phone', 'email'],
  'res.step': ['patient', 'products', 'payment', 'documents', 'summary'],
  'assistantQ.view': ['open', 'all'],
  'agenda.holiday': ENUMS.ITALIAN_HOLIDAYS ?? ['capodanno', 'epifania', 'pasquetta', 'liberazione', 'lavoro', 'repubblica', 'ferragosto', 'santi', 'immacolata', 'natale', 'stefano'],
  auditArea: ['checkup', 'auth', 'patient', 'user', 'location', 'assignment', 'vision', 'screening', 'telemed', 'tele', 'supply', 'stock', 'site', 'shop_view', 'settings', 'seed', 'sales', 'reservation', 'party', 'offer', 'item', 'invite', 'audit', 'appointment', 'agenda', 'deal', 'commission', 'intake', 'document', 'diligence', 'approval', 'catalogue', 'protocol', 'calibration', 'assistant', 'buying', 'delivery', 'shipment', 'clinical', 'template', 'rule'],
  auditVerb: ['tests_chosen', 'result_saved', 'result_redone', 'result_removed', 'approval_revoked', 'area_charged', 'created', 'updated', 'deleted', 'revoked', 'record_viewed', 'viewed', 'completed', 'submitted', 'exported', 'cancelled', 'started', 'form_signed', 'form_downloaded', 'avatar_removed', 'abandoned', 'withdrawn', 'warehouse_changed', 'waived', 'uploaded', 'status_changed', 'stage_changed', 'signed', 'shipped', 'settings', 'revised', 'resent', 'requested', 'reopened', 'receipt_uploaded', 'receipt_printed', 'receipt_deleted', 'pdf_viewed', 'password_set', 'password_changed', 'paid', 'opened', 'new_link', 'mfa_reset', 'mfa_enabled', 'login_failed', 'login', 'logout', 'issued', 'granted', 'draft_deleted', 'downloaded', 'document_uploaded', 'document_reviewed', 'document_downloaded', 'document_deleted', 'discount', 'demo', 'delivered', 'counted', 'contract_unsigned', 'contract_signed', 'contract_printed', 'consult_added', 'charge_unpaid', 'charge_restored', 'charge_paid', 'charge_cancelled', 'bundle', 'booked', 'approved', 'rejected', 'adjusted', 'accepted', 'protocol_approved', 'protocol_created', 'protocol_activated', 'photo_changed', 'photo_removed', 'avatar_changed', 'payment_created', 'payment_cancelled', 'starter_added', 'reservation_docs', 'registration_recipients', 'duplicate_reviewed', 'items', 'held', 'lost', 'checklist_selected', 'calibration_created', 'calibration_updated', 'rule_created', 'rule_deleted', 'activity_logged', 'updated_settings'],
  'telemed.service': ['hearing_test', 'vision_test', 'hearing_bundle', 'vision_bundle', 'checkup_area', 'consult'],
  'telemed.method': ['cash', 'card', 'other'],
  'telemed.view': ['due', 'paid', 'all'],
  'agenda.service': ['hearing_test', 'vision_test', 'hearing_bundle', 'vision_bundle', 'checkup', 'consult', 'fitting'],
  'agenda.status': ['booked', 'arrived', 'done', 'no_show', 'cancelled'],
  'agenda.day': ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
  'booking.desc': ['hearing_test', 'vision_test', 'hearing_bundle', 'vision_bundle', 'checkup'],
  'res.flow': ['patient', 'products', 'payment', 'documents', 'send'],
  'res.view': ['action', 'review', 'progress', 'done', 'all'],
  'res.event': ['created', 'submitted', 'resubmitted', 'cancelled', 'docs_required', 'payment', 'details'],
  'res.availability': ENUMS.ITEM_AVAILABILITY,
  'contracts.tab': ['todo', 'docs_required', 'progress', 'ready_for_delivery', 'delivered', 'cancelled', 'all'],
  'contracts.empty': ['todo', 'other'],
  'contracts.done': ['start_review', 'request_docs', 'approve', 'advance', 'cancel', 'payment', 'details'],
  // Phase 2, step 3: the sales register and the deliveries (shared/src/sales.ts).
  'sales.stage': ENUMS.SALE_STAGES,
  'sales.ear': ['right', 'left', 'both'],
  'sales.preset': ['all', 'month', 'lastMonth', 'year', 'lastYear', 'custom'],
  'delivery.stage': ENUMS.DELIVERY_STAGES,
  'delivery.view': ['todo', 'transit', 'delayed', 'delivered', 'all'],
  'delivery.empty': ['todo', 'transit', 'delayed', 'delivered', 'all'],
  // Phase 2, step 4: commissions (shared/src/commissions.ts).
  'commission.status': ENUMS.COMMISSION_STATUSES,
  'commission.payStatus': ENUMS.COMMISSION_PAYMENT_STATUSES,
  'commission.products': ENUMS.COMMISSION_PRODUCTS,
  'commission.eligibility': ENUMS.COMMISSION_ELIGIBILITY,
  'commission.eligibilityHint': ENUMS.COMMISSION_ELIGIBILITY,
  'commission.waitingFor': ENUMS.COMMISSION_ELIGIBILITY,
  'commission.rules.kind': ENUMS.COMMISSION_KINDS,
  'commission.rules.kindHint': ENUMS.COMMISSION_KINDS,
  'commission.rules.baseHint': ENUMS.COMMISSION_BASES,
  'commission.hq.sign': ['add', 'deduct'],
  'commission.hq.signHint': ['add', 'deduct'],
  'commission.error': ['nothing_to_approve', 'nothing_to_pay', 'negative_total', 'rule_in_use', 'already_reversed', 'commission_status', 'payment_status'],
  // The simple acquisitions view (shared/src/buying.ts).
  'buy.step': [...ENUMS.BUY_STEPS, 'outside'],
  'buy.stepHint': ['registration', 'evaluation', 'mandate', 'financial', 'agreement'],
  // The ODIENS contract (web/src/pages/centre/ReservationPages.tsx ContractStep and SignatureBook).
  'res.contract.sig': ['clause7', 'conditions', 'clauses7and10', 'privacy', 'financing'],
  'res.contract.sigHint': ['clause7', 'conditions', 'clauses7and10', 'privacy', 'financing'],
  'res.contract.prescriptionValue': ['televisita', 'cliente'],
  'res.check.contract': ['prescription', 'insurance', 'signature'],
  'res.odiens': ['endo', 'retro', 'right', 'left'],
  // Patient identity and signed form (web/src/components/care/identity.tsx).
  'identity.sexValue': ['M', 'F'],
  'identity.signedBy': ['screen', 'paper'],
  'identity.req': ['sex', 'birthDate', 'birthPlace', 'taxCode', 'signature'],
  // Shop view: the shop screens explained to the Owner (web/src/components/shopview/ShopView.tsx PAGE_HINTS).
  'shopView.hint': ['home', 'audiotest', 'vista', 'checkup', 'agenda', 'incassi', 'patients', 'tele', 'reservations', 'sales', 'deliveries', 'commissions', 'requests', 'stock', 'listino'],
  'shopView.task': ['patients', 'audiotest', 'vista', 'reservations'],
  'shopView.taskBody': ['patients', 'audiotest', 'vista', 'reservations'],
  'buy.view': ['active', 'attention', 'paused', 'done', 'closed'],
  'buy.empty': ['active', 'attention', 'paused', 'done', 'closed'],
  'buy.move': ['evaluation', 'contacted', 'negotiation', 'mandate_sent', 'mandate_completed', 'financial_review', 'agreement_approved', 'complete'],
  'buy.todo': ['new', 'evaluation', 'contacted', 'negotiation', 'mandate_sent', 'mandate_completed', 'financial_review', 'agreement_approved'],
  'buy.kind': ['acquisition_completed', 'affiliation_completed'],
  'buy.kindHint': ['acquisition_completed', 'affiliation_completed'],
  'contracts.advance': ['payment_pending', 'in_production', 'ready_to_ship', 'shipped', 'ready_for_delivery', 'delivered'],
  'contracts.reason': ['blurry', 'cut', 'expired', 'wrong', 'unsigned'],
  // VISTATEST (shared/src/vision.ts).
  'vision.status': ENUMS.VISION_STATUSES,
  'vision.outcome': ENUMS.VISION_OUTCOMES,
  'vision.level': ['g', 'b', 'w'],
  'vision.levelShort': ['g', 'b', 'w'],
  'vision.duo': ENUMS.DUO_ANSWERS,
  'vision.amslerIssue': ENUMS.AMSLER_ISSUES,
  'vision.zone': ENUMS.AMSLER_ZONES,
  'vision.ref': ['acuityDiff', 'near', 'astig', 'duo', 'amsler', 'color'],
  'vision.kind': ['acuity', 'acuityDiff', 'near', 'astig', 'duo', 'amsler', 'contrast', 'color'],
  'vision.eye': ['R', 'L', 'B'],
  'vision.eyeLong': ['R', 'L'],
  'vision.eyeOther': ['R', 'L'],
  'vision.rel': ENUMS.RELIABILITY,
  'vision.advice': ENUMS.FINDING_ADVICE,
  'vision.who': ENUMS.FINDING_WHO,
  'vision.check': ENUMS.VISION_CHECKS,
  'vision.receipt.check': ENUMS.VISION_CHECKS,
  'vision.receipt.section': ENUMS.VISION_TESTS,
  'vision.method': ENUMS.VISION_TESTS,
  'vision.correction': ENUMS.VISION_CORRECTIONS,
  'vision.test': ENUMS.VISION_TESTS.flatMap((x) => [`${x}.short`, `${x}.title`, `${x}.body`]),
  'vision.run.dir': ENUMS.OPTO_DIRS,
  'vision.run.duoAnswer': ENUMS.DUO_ANSWERS,
  'vision.run.amslerQ': ['1', '2', '3'],
  'vision.colorAxis': ENUMS.COLOR_AXES,
  'tele.empty': ['open', 'done', 'all'],
  'tele.kind': ENUMS.TELE_KINDS,
  'tele.kindBody': ENUMS.TELE_KINDS,
  'tele.status': ENUMS.TELE_STATUSES,
  'tele.view': ['open', 'done', 'all'],
  docClass: ENUMS.DOC_CLASSES,
  docKind: ['diligence', 'signed_agreement', 'authority', 'other', 'offer_pdf'],
  duplicate: ENUMS.DUPLICATE_REVIEW,
  entity: ['checkup', 'deal', 'offer_version', 'diligence_item', 'document', 'party', 'deal_site', 'user', 'assignment', 'invitation', 'approval_rule', 'checklist_template', 'doc_template', 'region', 'brand', 'audit', 'patient', 'reservation', 'screening', 'vision_screening', 'tele_consult', 'appointment', 'telemed_charge', 'location', 'supply_request', 'commission', 'system', 'settings'],
  focus: ENUMS.REVIEWER_FOCUS,
  // Client form (shared/src/intake.ts).
  'form.bestTime': ENUMS.INTAKE_BEST_TIME,
  'form.done': ['p3', 'p4', 'p5'],
  'form.error': ['vat', 'taxCode', 'area', 'postcode', 'phone', 'email'],
  'form.space': ENUMS.INTAKE_SPACE,
  'form.spaceType': ENUMS.INTAKE_SPACE_TYPES,
  'form.interest': ENUMS.INTAKE_INTERESTS.flatMap((k) => [`${k}.title`, `${k}.body`]),
  'form.premises': ENUMS.INTAKE_PREMISES,
  'form.role': ENUMS.INTAKE_ROLES,
  'form.shops': ENUMS.INTAKE_SHOPS,
  'form.staff': ENUMS.INTAKE_STAFF,
  'form.step': ['company', 'location', 'space', 'contact', 'more'].flatMap((k) => [`${k}.title`, `${k}.body`, `${k}.short`]),
  'form.timing': ENUMS.INTAKE_TIMING,
  'form.years': ENUMS.INTAKE_YEARS,
  frequency: ENUMS.FREQUENCIES,
  gate: [...new Set([...gatesSrc.matchAll(/req\('([a-z_]+)'/g)].map((m) => m[1]))],
  health: ['overdue', 'stale', 'awaiting_approval', 'blocking_items', 'duplicate', 'offer_expired', 'offer_expiring'],
  obligation: ENUMS.OBLIGATION_TYPES,
  'offer.status': ENUMS.OFFER_STATUS,
  offerKind: ENUMS.OFFER_KINDS,
  partyRole: ENUMS.PARTY_ROLES,
  payFigure: ENUMS.PAY_FIGURE_KINDS,
  paymentKind: ENUMS.PAYMENT_KINDS,
  role: ENUMS.ROLES,
  scope: ENUMS.SCOPE_KINDS,
  'search.type': ['deal', 'party', 'site', 'user'],
  settings: ['regions', 'brands'],
  side: ['seller', 'otofarma'],
  stage: ENUMS.STAGES,
  treatment: ENUMS.PRICE_TREATMENT,
  treatmentShort: ENUMS.PRICE_TREATMENT,
  useRights: ENUMS.USE_RIGHTS,
  'users.scopeId': ['deal', 'location'],
  // Values arrive from the server, so their variables are not checked here.
  log: [...new Set(logCodes)],
  notif: notifCodes,
  field: ['name', 'businessType', 'dealModel', 'town', 'province', 'regionId', 'brandId', 'leadSource', 'referrer', 'vatNumber', 'rationale', 'siteVisitOn', 'nextMeetingAt', 'nextActionText', 'nextActionDue', 'nextActionOwnerId', 'ownerId'],
};
const SERVER_VALUES = new Set(['log', 'notif', 'field']);

// ---------------------------------------------------------------------------
// 3. Compare against the locale files.

const flatten = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([k, v]) => (v && typeof v === 'object' ? flatten(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]]));
const base = (k) => k.replace(/_(zero|one|two|few|many|other)$/, '');

const load = async (name) => Object.fromEntries(flatten((await import(pathToFileURL(path.join(SRC, 'locales', `${name}.ts`)).href)).default));
const locales = { en: await load('en'), it: await load('it') };
const bases = Object.fromEntries(Object.entries(locales).map(([n, l]) => [n, new Set(Object.keys(l).map(base))]));

const problems = [];
const used = new Set();

function check(key, vars) {
  used.add(key);
  const skipVars = vars === null;
  for (const [name, loc] of Object.entries(locales)) {
    if (!(key in loc) && !bases[name].has(key)) {
      problems.push(`missing in ${name}: ${key}`);
      continue;
    }
    for (const [k, text] of Object.entries(loc)) {
      if (k !== key && base(k) !== key) continue;
      for (const [, v] of String(text).matchAll(/\{\{\s*(\w+)\s*\}\}/g)) {
        if (!skipVars && !vars.has(v)) problems.push(`${name}: "${k}" uses {{${v}}} but the code does not pass it`);
      }
    }
  }
}

for (const [key, info] of usage) {
  if (!key.includes('${')) {
    check(key, info.vars);
    continue;
  }
  // lib/messages.ts builds its keys from a scope and a namespace map; expand those to every family it can reach.
  const families = { '${scope}.${code}': ['log', 'notif'], '${ns}.${v}': ['stage', 'partyRole', 'diligence.status', 'offerKind', 'offer.status', 'duplicate'],
    // The form's <Chips> component receives its namespace as a prop.
    '${prefix}.${o}': ['form.years', 'form.staff', 'form.shops', 'form.premises', 'form.role', 'form.bestTime', 'form.timing'] }[key];
  if (families) {
    for (const f of families) for (const v of DYNAMIC[f]) check(`${f}.${v}`, SERVER_VALUES.has(f) ? null : new Set());
    continue;
  }
  const prefix = key.split('${')[0].replace(/\.$/, '');
  const values = DYNAMIC[prefix];
  if (!values) {
    problems.push(`dynamic key without a vocabulary in scripts/i18n-check.mjs: ${key} (${[...info.files].join(', ')})`);
    continue;
  }
  const vars = SERVER_VALUES.has(prefix) ? null : new Set(info.vars);
  if (prefix === 'gate') vars.add('count');
  for (const v of values) check(`${prefix}.${v}`, vars);
}

const enKeys = new Set(Object.keys(locales.en));
const itKeys = new Set(Object.keys(locales.it));
for (const k of enKeys) if (!itKeys.has(k)) problems.push(`only in en: ${k}`);
for (const k of itKeys) if (!enKeys.has(k)) problems.push(`only in it: ${k}`);
for (const [name, loc] of Object.entries(locales)) for (const [k, v] of Object.entries(loc)) if (!String(v).trim()) problems.push(`empty text in ${name}: ${k}`);

const unused = [...bases.en].filter((k) => !used.has(k)).sort();
if (unused.length) console.log(`note: ${unused.length} key(s) defined but not used: ${unused.join(', ')}`);

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`translations OK: ${usage.size} key patterns used, ${enKeys.size} strings per language`);
