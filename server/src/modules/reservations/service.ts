import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  CONDITIONAL_DOCS,
  DEFAULT_REQUIRED_DOCS,
  docsRequiredFor,
  DELIVERY_DOC,
  RESERVATION_DOCS,
  RESERVATION_NEXT,
  deliveryStage,
  grossCents,
  isDeliveryDelayed,
  isValidCodiceFiscale,
  requiredContractSignatures,
  type ReservationDoc,
  type ReservationStatus,
} from '@oto/shared';
import type { Tx } from '../../db/client.js';
import { appSettings, items, locations, patients, reservationDocuments, reservationEvents, reservationLines, reservationSignatures, reservations, screenings } from '../../db/schema.js';
import { canOnLocation, type Actor } from '../../lib/access.js';
import { badRequest } from '../../lib/errors.js';
import { todayIn } from '../../lib/platform.js';
import { userNames } from '../care/common.js';
import { itemImageUrls } from '../supplies/service.js';

export type Reservation = typeof reservations.$inferSelect;
export type Line = typeof reservationLines.$inferSelect;
export type Doc = typeof reservationDocuments.$inferSelect;
type PatientRow = typeof patients.$inferSelect;

export const contractNumber = (n: number, year: string) => `CT-${year}-${String(n).padStart(5, '0')}`;

const REQUIRED_DOCS_KEY = 'reservations.requiredDocs';

export async function requiredDocs(tx: Tx): Promise<ReservationDoc[]> {
  const [row] = await tx.select().from(appSettings).where(eq(appSettings.key, REQUIRED_DOCS_KEY));
  const list = Array.isArray(row?.value) ? (row!.value as string[]) : DEFAULT_REQUIRED_DOCS;
  return RESERVATION_DOCS.filter((d) => list.includes(d) && d !== 'other' && !CONDITIONAL_DOCS.includes(d));
}

export async function setRequiredDocs(tx: Tx, list: ReservationDoc[], userId: string) {
  const value = RESERVATION_DOCS.filter((d) => list.includes(d) && d !== 'other' && !CONDITIONAL_DOCS.includes(d));
  await tx
    .insert(appSettings)
    .values({ key: REQUIRED_DOCS_KEY, value, updatedBy: userId })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: userId, updatedAt: new Date() } });
  return value;
}

const DELIVERY_KEY = 'reservations.delivery';

/** Whether the facility must upload the signed delivery receipt before confirming a delivery (on unless head office turns it off). */
export async function deliveryReceiptRequired(tx: Tx): Promise<boolean> {
  const [row] = await tx.select().from(appSettings).where(eq(appSettings.key, DELIVERY_KEY));
  const v = row?.value as { receiptRequired?: unknown } | undefined;
  return typeof v?.receiptRequired === 'boolean' ? v.receiptRequired : true;
}

export async function setDeliveryReceiptRequired(tx: Tx, receiptRequired: boolean, userId: string) {
  const value = { receiptRequired };
  await tx
    .insert(appSettings)
    .values({ key: DELIVERY_KEY, value, updatedBy: userId })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: userId, updatedAt: new Date() } });
  return receiptRequired;
}

/** Statuses in which head office keeps the delivery details (serial numbers, carrier, expected date). */
export const DELIVERY_DETAIL_STATUSES: readonly ReservationStatus[] = ['approved', 'payment_pending', 'in_production', 'ready_to_ship', 'shipped', 'ready_for_delivery', 'delivered'];
/** Statuses in which the delivery receipt can be printed. */
export const RECEIPT_STATUSES: readonly ReservationStatus[] = ['shipped', 'ready_for_delivery', 'delivered'];

/** Patient details a contract needs (email is optional). */
export const CONTRACT_PATIENT_FIELDS = ['firstName', 'lastName', 'birthDate', 'birthPlace', 'taxCode', 'addressLine', 'streetNumber', 'town', 'province', 'postcode', 'phone'] as const;

export interface Check {
  code: string;
  field?: string;
}

/** What is still missing before the reservation can be sent (empty when it can be submitted). */
export function reservationChecks(r: Reservation, p: PatientRow, lines: Line[], docs: Doc[], required: ReservationDoc[]): Check[] {
  const out: Check[] = [];
  for (const f of CONTRACT_PATIENT_FIELDS) {
    const v = p[f];
    if (v === null || v === undefined || String(v).trim() === '') out.push({ code: 'patient', field: f });
  }
  if (p.taxCode && !isValidCodiceFiscale(p.taxCode)) out.push({ code: 'patient_invalid', field: 'taxCode' });
  if (p.postcode && !/^\d{5}$/.test(p.postcode)) out.push({ code: 'patient_invalid', field: 'postcode' });
  if (!lines.some((l) => l.kind === 'hearing_aid')) out.push({ code: 'lines_none' });
  if (!r.paymentMethod) out.push({ code: 'payment', field: 'method' });
  if (r.paymentMethod === 'other' && !r.paymentOther?.trim()) out.push({ code: 'payment', field: 'other' });
  if (r.paymentMethod === 'installments') {
    if (!r.installmentsCount) out.push({ code: 'payment', field: 'installmentsCount' });
    if (!r.installmentCents) out.push({ code: 'payment', field: 'installmentCents' });
  }
  if (r.depositReceivedCents > r.totalCents) out.push({ code: 'payment_invalid', field: 'deposit' });
  // The ODIENS form: where the prescription comes from, and insurance yes or no, are ticked on every contract.
  if (!r.prescriptionSource) out.push({ code: 'contract', field: 'prescription' });
  if (r.insurance === null || r.insurance === undefined) out.push({ code: 'contract', field: 'insurance' });
  const contractDocs = docs.filter((d) => d.kind !== DELIVERY_DOC);
  // Signed on the screen, the generated contract carries the signatures and the privacy consent: nothing to upload.
  const eSigned = r.contractSignMethod === 'screen' && !!r.contractSignedAt;
  const paperContract = contractDocs.some((d) => d.kind === 'contract' && d.reviewStatus !== 'rejected');
  if (!eSigned && !paperContract && required.includes('contract')) out.push({ code: 'contract', field: 'signature' });
  for (const kind of required) {
    if (kind === 'contract' && !eSigned && !paperContract) continue; // asked for once, as the signature above
    if (eSigned && (kind === 'contract' || kind === 'consent')) continue;
    if (!contractDocs.some((d) => d.kind === kind && d.reviewStatus !== 'rejected')) out.push({ code: 'doc', field: kind });
  }
  for (const d of contractDocs) if (d.reviewStatus === 'rejected') out.push({ code: 'doc_rejected', field: d.kind });
  return out;
}

/** Fingerprint of the contract the patient signs: products, prices, payment, the form's choices and the patient. */
export function contractHash(r: Reservation, lines: Line[], p: PatientRow | null | undefined): string {
  const v = JSON.stringify({
    lines: [...lines].sort((a, b) => a.sort - b.sort).map((l) => [l.code, l.kind, l.side, l.quantity, l.unitCents]),
    totals: [r.subtotalCents, r.discountCents, r.totalCents],
    pay: [r.paymentMethod, r.paymentOther, r.financingProvider, r.installmentsCount, r.installmentCents, r.initialDepositCents, r.depositReceivedCents],
    form: [r.prescriptionSource, r.insurance, r.aslPractice, r.asl, r.audioprosthetist],
    patient: p ? [p.lastName, p.firstName, p.taxCode, p.birthDate, p.birthPlace, p.addressLine, p.streetNumber, p.town, p.province, p.postcode, p.phone, p.email] : null,
  });
  return createHash('sha256').update(v).digest('hex');
}

/** After a change, a contract signed on the screen whose content differs is no longer signed (the patient signs again). */
export async function refreshContractSignature(tx: Tx, id: string): Promise<boolean> {
  const [r] = await tx.select().from(reservations).where(eq(reservations.id, id));
  if (!r || r.contractSignMethod !== 'screen' || !r.contractSignedAt) return false;
  const [lines, [p]] = await Promise.all([tx.select().from(reservationLines).where(eq(reservationLines.reservationId, id)), tx.select().from(patients).where(eq(patients.id, r.patientId))]);
  if (contractHash(r, lines, p) === r.contractHash) return false;
  await tx.update(reservations).set({ contractSignedAt: null, contractSignMethod: null }).where(eq(reservations.id, id));
  return true;
}

/** The signatures of the contract as it stands (latest of each line, for the current content). */
export async function currentContractSignatures(tx: Tx, r: Reservation) {
  if (r.contractSignMethod !== 'screen' || !r.contractSignedAt || !r.contractHash) return [];
  const rows = await tx.select().from(reservationSignatures).where(and(eq(reservationSignatures.reservationId, r.id), eq(reservationSignatures.contractHash, r.contractHash))).orderBy(desc(reservationSignatures.signedAt));
  const seen = new Set<string>();
  return rows.filter((x) => (seen.has(x.kind) ? false : (seen.add(x.kind), true)));
}

export function patientSnapshot(p: PatientRow) {
  return {
    code: p.code,
    firstName: p.firstName,
    lastName: p.lastName,
    birthDate: p.birthDate,
    birthPlace: p.birthPlace,
    taxCode: p.taxCode,
    addressLine: p.addressLine,
    streetNumber: p.streetNumber,
    town: p.town,
    province: p.province,
    postcode: p.postcode,
    phone: p.phone,
    email: p.email,
  };
}

export interface LineInput {
  itemId: string;
  kind: 'hearing_aid' | 'accessory';
  side?: 'right' | 'left' | 'both' | null;
  quantity: number;
}

/**
 * Turns the chosen products into lines with the official price from the catalogue. A product that was
 * already on the reservation keeps the price it had, even if the price list changed since.
 */
export async function priceLines(tx: Tx, input: LineInput[], existing: Line[]) {
  const ids = [...new Set(input.map((l) => l.itemId))];
  const rows = ids.length ? await tx.select().from(items).where(inArray(items.id, ids)) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const sides = new Set<string>();
  return input.map((l, i) => {
    const prev = existing.find((e) => e.itemId === l.itemId && e.kind === l.kind);
    const it = byId.get(l.itemId);
    if (!prev) {
      if (!it || !it.active || it.kind !== 'product') throw badRequest('This product is not on the price list', { lines: 'unknown_item' });
      if (it.availability === 'unavailable') throw badRequest(`${it.name} cannot be reserved at the moment`, { lines: 'unavailable' });
      if (it.salePriceCents === null) throw badRequest(`${it.name} has no official price yet`, { lines: 'no_price' });
      // Add-ons such as Sistema 3S sit in the hearing-aid list but are added as extras, so only the ear lines are strict.
      if (l.kind === 'hearing_aid' && it.category !== 'hearing_aids') throw badRequest(`${it.name} is not a hearing aid`, { lines: 'wrong_kind' });
    }
    if (l.kind === 'hearing_aid') {
      if (!l.side) throw badRequest('Choose the ear', { lines: 'side' });
      const clash = l.side === 'both' ? sides.size > 0 : sides.has(l.side) || sides.has('both');
      if (clash) throw badRequest('One hearing aid per ear', { lines: 'side_twice' });
      sides.add(l.side);
    }
    const src = prev ?? {
      code: it!.code,
      name: it!.name,
      brand: it!.brand,
      model: it!.model,
      technologyLevel: it!.technologyLevel,
      listPriceCents: it!.salePriceCents!,
      vatIncluded: it!.vatIncluded,
      vatRate: it!.vatRate,
      unitCents: grossCents(it!.salePriceCents!, it!.vatIncluded, it!.vatRate),
    };
    return {
      itemId: l.itemId,
      kind: l.kind,
      side: l.kind === 'hearing_aid' ? l.side! : null,
      quantity: l.kind === 'hearing_aid' ? 1 : l.quantity,
      code: src.code,
      name: src.name,
      brand: src.brand,
      model: src.model,
      technologyLevel: src.technologyLevel,
      listPriceCents: src.listPriceCents,
      vatIncluded: src.vatIncluded,
      vatRate: src.vatRate,
      unitCents: src.unitCents,
      sort: i,
    };
  });
}

export const subtotalOf = (lines: { unitCents: number; quantity: number }[]) => lines.reduce((s, l) => s + l.unitCents * l.quantity, 0);

export function canReview(actor: Actor, loc: { id: string; regionId: string | null }) {
  return canOnLocation(actor, loc, 'reservation.review');
}

/** The full reservation as the facility and head office see it. */
export async function reservationView(tx: Tx, r: Reservation, actor: Actor, opts: { hq: boolean; timeZone: string }) {
  const [[p], [loc], lines, allDocs, events, required, sc, receiptRequired] = await Promise.all([
    tx.select().from(patients).where(eq(patients.id, r.patientId)),
    tx.select({ id: locations.id, code: locations.code, name: locations.name, town: locations.town, province: locations.province, phone: locations.phone, email: locations.email, regionId: locations.regionId }).from(locations).where(eq(locations.id, r.locationId)),
    tx.select().from(reservationLines).where(eq(reservationLines.reservationId, r.id)).orderBy(asc(reservationLines.sort)),
    tx.select().from(reservationDocuments).where(eq(reservationDocuments.reservationId, r.id)).orderBy(asc(reservationDocuments.kind), asc(reservationDocuments.page)),
    tx.select().from(reservationEvents).where(eq(reservationEvents.reservationId, r.id)).orderBy(asc(reservationEvents.createdAt)),
    requiredDocs(tx),
    r.screeningId ? tx.select({ id: screenings.id, number: screenings.number, outcome: screenings.outcome, completedAt: screenings.completedAt }).from(screenings).where(eq(screenings.id, r.screeningId)) : Promise.resolve([]),
    deliveryReceiptRequired(tx),
  ]);
  const docs = allDocs.filter((d) => d.kind !== DELIVERY_DOC);
  const receiptDocs = allDocs.filter((d) => d.kind === DELIVERY_DOC);
  const itemIds = [...new Set(lines.map((l) => l.itemId).filter((x): x is string => !!x))];
  const images = itemIds.length ? await itemImageUrls(tx, await tx.select({ id: items.id, imagePath: items.imagePath }).from(items).where(inArray(items.id, itemIds))) : new Map<string, string>();
  const names = await userNames(tx, [r.createdBy, r.submittedBy, r.discountBy, r.approvedBy, r.deliveryConfirmedBy, ...allDocs.flatMap((d) => [d.uploadedBy, d.reviewedBy]), ...events.map((e) => e.actorId)]);
  const editable = r.status === 'draft' || r.status === 'docs_required';
  const need = docsRequiredFor(required, r.prescriptionSource);
  const checks = p ? reservationChecks(r, p, lines, docs, need) : [];
  const facility = loc ? canOnLocation(actor, loc, 'reservation.manage') : false;
  const review = loc ? canReview(actor, loc) : false;
  const s = r.status as ReservationStatus;
  const docView = (d: Doc) => ({
    id: d.id,
    kind: d.kind,
    page: d.page,
    filename: d.filename,
    mime: d.mime,
    sizeBytes: d.sizeBytes,
    width: d.width,
    height: d.height,
    qualityFlags: d.qualityFlags ?? [],
    reviewStatus: d.reviewStatus,
    reviewNote: d.reviewNote,
    reviewedByName: names.get(d.reviewedBy ?? '') ?? null,
    reviewedAt: d.reviewedAt,
    uploadedByName: names.get(d.uploadedBy ?? '') ?? null,
    createdAt: d.createdAt,
    url: `/api/reservation-documents/${d.id}`,
  });
  return {
    id: r.id,
    number: r.number,
    status: r.status,
    statusChangedAt: r.statusChangedAt,
    createdAt: r.createdAt,
    submittedAt: r.submittedAt,
    firstSubmittedAt: r.firstSubmittedAt,
    approvedAt: r.approvedAt,
    deliveredAt: r.deliveredAt,
    lockVersion: r.lockVersion,
    subtotalCents: r.subtotalCents,
    discountCents: r.discountCents,
    discountReason: r.discountReason,
    discountByName: names.get(r.discountBy ?? '') ?? null,
    totalCents: r.totalCents,
    payment: {
      method: r.paymentMethod,
      other: r.paymentOther,
      financingProvider: r.financingProvider,
      installmentsCount: r.installmentsCount,
      installmentCents: r.installmentCents,
      initialDepositCents: r.initialDepositCents,
      financingStatus: r.financingStatus,
      depositReceivedCents: r.depositReceivedCents,
      balanceCents: Math.max(0, r.totalCents - r.depositReceivedCents),
      status: r.paymentStatus,
      notes: r.paymentNotes,
    },
    requirements: r.requirements,
    notes: r.notes,
    contract: {
      prescriptionSource: r.prescriptionSource,
      insurance: r.insurance,
      aslPractice: r.aslPractice,
      asl: r.asl,
      audioprosthetist: r.audioprosthetist,
      signedAt: r.contractSignedAt,
      signMethod: r.contractSignMethod,
      requiredSignatures: requiredContractSignatures(r.paymentMethod),
      pdfUrl: opts.hq ? `/api/hq/reservations/${r.id}/contract.pdf` : `/api/centre/reservations/${r.id}/contract.pdf`,
    },
    requestMessage: r.requestMessage,
    shipping: { carrier: r.shippingCarrier, tracking: r.shippingTracking, expectedDeliveryOn: r.expectedDeliveryOn, shippedAt: r.shippedAt },
    delivery: {
      stage: deliveryStage(s),
      productionStartedAt: r.productionStartedAt,
      deliveredOn: r.deliveredOn,
      confirmedByName: names.get(r.deliveryConfirmedBy ?? '') ?? null,
      delayed: isDeliveryDelayed(s, r.expectedDeliveryOn, todayIn(opts.timeZone)),
      receiptRequired,
      documents: opts.hq && !review ? [] : receiptDocs.map(docView),
    },
    cancelReason: r.cancelReason,
    createdByName: names.get(r.createdBy ?? '') ?? null,
    submittedByName: names.get(r.submittedBy ?? '') ?? null,
    approvedByName: names.get(r.approvedBy ?? '') ?? null,
    patient: p
      ? {
          id: p.id,
          code: p.code,
          firstName: p.firstName,
          lastName: p.lastName,
          phone: p.phone,
          age: p.age,
          birthDate: p.birthDate,
          birthPlace: p.birthPlace,
          taxCode: p.taxCode,
          email: p.email,
          addressLine: p.addressLine,
          streetNumber: p.streetNumber,
          town: p.town,
          province: p.province,
          postcode: p.postcode,
          lockVersion: p.lockVersion,
        }
      : null,
    patientSnapshot: r.patientSnapshot,
    location: loc ? { id: loc.id, code: loc.code, name: loc.name, town: loc.town, province: loc.province, phone: loc.phone, email: loc.email } : null,
    screening: sc[0] ?? null,
    lines: lines.map((l) => ({
      id: l.id,
      itemId: l.itemId,
      kind: l.kind,
      side: l.side,
      quantity: l.quantity,
      code: l.code,
      name: l.name,
      brand: l.brand,
      model: l.model,
      technologyLevel: l.technologyLevel,
      listPriceCents: l.listPriceCents,
      vatIncluded: l.vatIncluded,
      vatRate: l.vatRate,
      unitCents: l.unitCents,
      serialRight: l.serialRight,
      serialLeft: l.serialLeft,
      imageUrl: (l.itemId && images.get(l.itemId)) || null,
    })),
    // Finance opens a contract read-only: the identity documents stay with the shop and the contracts office.
    documents: opts.hq && !review ? [] : docs.map(docView),
    events: events.map((e) => ({ id: e.id, kind: e.kind, fromStatus: e.fromStatus, toStatus: e.toStatus, body: e.body, data: e.data, actorName: names.get(e.actorId ?? '') ?? null, createdAt: e.createdAt })),
    requiredDocs: need,
    checks,
    can: {
      edit: editable && facility && !opts.hq,
      discount: editable && facility && !opts.hq && canOnLocation(actor, loc!, 'reservation.discount'),
      submit: editable && facility && !opts.hq,
      cancel: facility && !opts.hq && (s === 'draft' || s === 'submitted' || s === 'docs_required'),
      deleteDraft: facility && !opts.hq && s === 'draft' && !r.number,
      confirmDelivery: facility && !opts.hq && s === 'ready_for_delivery',
      deliveryDocs: facility && !opts.hq && (s === 'ready_for_delivery' || s === 'delivered'),
      deleteDeliveryDocs: facility && !opts.hq && s === 'ready_for_delivery',
      receipt: (facility || review) && RECEIPT_STATUSES.includes(s),
      deliveryDetails: review && opts.hq && DELIVERY_DETAIL_STATUSES.includes(s),
      review: review && opts.hq && (s === 'submitted' || s === 'under_review'),
      advance: review && opts.hq ? (RESERVATION_NEXT[s] ?? []) : [],
      hqCancel: review && opts.hq && ['submitted', 'under_review', 'docs_required', 'approved', 'payment_pending', 'in_production', 'ready_to_ship'].includes(s),
      payment: review && opts.hq && !['draft', 'cancelled'].includes(s),
    },
  };
}

export async function addEvent(tx: Tx, reservationId: string, actorId: string | null, kind: string, v: { from?: string | null; to?: string | null; body?: string | null; data?: Record<string, unknown> } = {}) {
  await tx.insert(reservationEvents).values({ reservationId, actorId, kind, fromStatus: v.from ?? null, toStatus: v.to ?? null, body: v.body ?? null, data: v.data ?? null });
}

export async function loadReservation(tx: Tx, id: string, locationId?: string) {
  const conds = [eq(reservations.id, id)];
  if (locationId) conds.push(eq(reservations.locationId, locationId));
  const [r] = await tx.select().from(reservations).where(and(...conds));
  return r;
}
