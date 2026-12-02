import { and, eq, ne, or, sql } from 'drizzle-orm';
import { normaliseCompanyName, type Stage } from '@oto/shared';
import type { Tx } from '../../db/client.js';
import {
  agreementSignatories,
  dealConditions,
  dealParties,
  deals,
  dealSites,
  diligenceItems,
  documents,
  offerVersions,
} from '../../db/schema.js';
import { canOnDeal, type Actor } from '../../lib/access.js';
import { notFound } from '../../lib/errors.js';
import type { GateBundle } from './gates.js';

export type DealRow = typeof deals.$inferSelect;

/**
 * Loads a deal the actor may see. Records outside the actor's scope answer 404,
 * so their existence is not revealed (brief section 1).
 */
export async function loadDealFor(tx: Tx, actor: Actor, dealId: string, opts: { forUpdate?: boolean } = {}): Promise<DealRow> {
  const q = tx.select().from(deals).where(eq(deals.id, dealId)).limit(1);
  const [deal] = opts.forUpdate ? await q.for('update') : await q;
  if (!deal || !canOnDeal(actor, deal, 'deal.view')) throw notFound('Deal not found');
  return deal;
}

export async function nextDealNumber(tx: Tx, year: number): Promise<string> {
  const res = await tx.execute(sql`select nextval('deal_number_seq')::int as n`);
  const n = Number((res.rows[0] as { n: number }).n);
  return `D-${year}-${String(n).padStart(4, '0')}`;
}

export async function gateBundle(tx: Tx, deal: DealRow): Promise<GateBundle> {
  // Sequential on purpose: queries inside one transaction share a single connection.
  const parties = await tx.select({ id: dealParties.id, role: dealParties.role, email: dealParties.email, phone: dealParties.phone }).from(dealParties).where(eq(dealParties.dealId, deal.id));
  const sites = await tx.select({ id: dealSites.id }).from(dealSites).where(eq(dealSites.dealId, deal.id));
  const diligence = await tx.select({ requiredFor: diligenceItems.requiredFor, status: diligenceItems.status }).from(diligenceItems).where(eq(diligenceItems.dealId, deal.id));
  const offers = await tx
      .select({ id: offerVersions.id, kind: offerVersions.kind, status: offerVersions.status, versionNo: offerVersions.versionNo })
      .from(offerVersions)
      .where(eq(offerVersions.dealId, deal.id));
  const signatories = await tx.select().from(agreementSignatories).where(eq(agreementSignatories.dealId, deal.id));
  const signedDocs = await tx
      .select({ id: documents.id, offerVersionId: documents.offerVersionId })
      .from(documents)
      .where(and(eq(documents.dealId, deal.id), eq(documents.kind, 'signed_agreement')));
  const conditions = await tx
      .select({ id: dealConditions.id })
      .from(dealConditions)
      .where(and(eq(dealConditions.dealId, deal.id), eq(dealConditions.mandatory, true), eq(dealConditions.status, 'open')));
  const latestAgreement = offers.filter((o) => o.kind === 'final_agreement').sort((a, b) => b.versionNo - a.versionNo)[0];
  return {
    deal: { ...deal, stage: deal.stage as Stage },
    parties,
    sites,
    diligence,
    offers,
    signedAgreement: !!latestAgreement && signedDocs.some((d) => d.offerVersionId === latestAgreement.id),
    signatoryPartyIds: signatories.filter((s) => s.partyId && s.offerVersionId === latestAgreement?.id).map((s) => s.partyId!),
    otofarmaSignatories: signatories.filter((s) => s.side === 'otofarma' && s.offerVersionId === latestAgreement?.id).length,
    openMandatoryConditions: conditions.length,
  };
}

export interface DuplicateCandidate {
  id: string;
  number: string;
  name: string;
  town: string;
  reason: 'vat' | 'name_town' | 'address';
}

/** Possible duplicates: same VAT number, same normalised name in the same town, or same site address. */
export async function findDuplicates(
  tx: Tx,
  input: { name: string; town: string; vatNumber?: string | null; addresses?: { addressLine: string; city: string }[]; excludeId?: string },
): Promise<DuplicateCandidate[]> {
  const out = new Map<string, DuplicateCandidate>();
  const exclude = input.excludeId ? ne(deals.id, input.excludeId) : undefined;
  const vat = input.vatNumber?.replace(/\s+/g, '').replace(/^IT/i, '');
  if (vat) {
    const byVat = await tx
      .selectDistinct({ id: deals.id, number: deals.number, name: deals.name, town: deals.town })
      .from(deals)
      .leftJoin(dealParties, eq(dealParties.dealId, deals.id))
      .where(and(or(eq(deals.vatNumber, vat), eq(dealParties.vatNumber, vat)), exclude));
    byVat.forEach((d) => out.set(d.id, { ...d, reason: 'vat' }));
  }
  const norm = normaliseCompanyName(input.name);
  if (norm) {
    const sameTown = await tx
      .select({ id: deals.id, number: deals.number, name: deals.name, town: deals.town })
      .from(deals)
      .where(and(sql`lower(${deals.town}) = ${input.town.trim().toLowerCase()}`, exclude));
    sameTown
      .filter((d) => normaliseCompanyName(d.name) === norm)
      .forEach((d) => out.has(d.id) || out.set(d.id, { ...d, reason: 'name_town' }));
  }
  for (const a of input.addresses ?? []) {
    const line = a.addressLine.trim().toLowerCase().replace(/\s+/g, ' ');
    const rows = await tx
      .select({ id: deals.id, number: deals.number, name: deals.name, town: deals.town })
      .from(dealSites)
      .innerJoin(deals, eq(deals.id, dealSites.dealId))
      .where(
        and(
          sql`regexp_replace(lower(${dealSites.addressLine}), '\\s+', ' ', 'g') = ${line}`,
          sql`lower(${dealSites.city}) = ${a.city.trim().toLowerCase()}`,
          exclude,
        ),
      );
    rows.forEach((d) => out.has(d.id) || out.set(d.id, { ...d, reason: 'address' }));
  }
  return [...out.values()].slice(0, 10);
}

/** Touches the deal's activity clock and optimistic-lock version. */
export async function bumpDeal(tx: Tx, dealId: string, actorId: string, extra: Partial<DealRow> = {}): Promise<DealRow> {
  const [row] = await tx
    .update(deals)
    .set({ ...extra, lastActivityAt: new Date(), updatedAt: new Date(), updatedBy: actorId, lockVersion: sql`${deals.lockVersion} + 1` })
    .where(eq(deals.id, dealId))
    .returning();
  return row!;
}
