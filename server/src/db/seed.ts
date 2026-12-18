import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { sql } from 'drizzle-orm';
import { agreedPriceCents, statusForStage, type DealModel, type Stage } from '@oto/shared';
import { DEMO_PASSWORD } from '../auth/routes.js';
import { addDays, todayIn } from '../lib/platform.js';
import { IntakeBody, createDealFromIntake, ensureDefaultIntakeLink } from '../modules/intake/routes.js';
import { saveAvatar } from '../modules/people/avatars.js';
import { seedFacilityDemo } from './seed-care.js';
import type { Db, Tx } from './client.js';
import {
  agreementSignatories,
  approvalRules,
  approvals,
  assignments,
  auditEvents,
  brands,
  checklistTemplateItems,
  checklistTemplates,
  dealActivities,
  dealConditions,
  dealParties,
  deals,
  dealSites,
  diligenceItems,
  docTemplates,
  offerObligations,
  offerPayments,
  offerSites,
  offerVersions,
  regions,
  users, intakeLinks } from './schema.js';

/** Demo photos live in server/assets/seed, next to src/ and dist/ alike. */
const SEED_ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'seed');

/**
 * Fictional demo data (brief section 11: "fictional people, sites and transactions").
 * Every name, address and number here is invented. Demo emails use the reserved .test domain.
 */

type ItemDef = [title: string, category: string, requiredFor: 'offer' | 'closing', docClass: string, waivable: boolean, perSite?: boolean];

export const CHECKLISTS: Record<DealModel, { name: string; items: ItemDef[] }> = {
  share_purchase: {
    name: 'Share purchase — standard',
    items: [
      ['Company registry extract (visura camerale)', 'Corporate', 'offer', 'legal', false],
      ['Articles of association and shareholder register', 'Corporate', 'offer', 'legal', false],
      ['Last three financial statements', 'Financial', 'offer', 'finance', false],
      ['Debt schedule and bank position', 'Financial', 'offer', 'finance', false],
      ['Employee list and payroll terms', 'People', 'offer', 'payroll', false],
      ['Lease or ownership evidence', 'Premises', 'offer', 'legal', false, true],
      ['Tax and social security compliance (DURC)', 'Financial', 'closing', 'finance', true],
      ['Floor plan', 'Premises', 'closing', 'general', true, true],
      ['Premises compliance and permits', 'Premises', 'closing', 'legal', false, true],
      ['Equipment inventory', 'Operations', 'closing', 'general', true, true],
      ['ASL and insurance accreditation status', 'Operations', 'closing', 'legal', true],
      ['Authorised signatory evidence', 'Corporate', 'closing', 'identity', false],
      ['Share transfer deed (draft)', 'Corporate', 'closing', 'legal', false],
    ],
  },
  asset_purchase: {
    name: 'Asset purchase — standard',
    items: [
      ['Company registry extract (visura camerale)', 'Corporate', 'offer', 'legal', false],
      ['Asset list with values', 'Financial', 'offer', 'finance', false],
      ['Lien and encumbrance search on assets', 'Financial', 'offer', 'finance', false],
      ['Lease or ownership evidence', 'Premises', 'offer', 'legal', false, true],
      ['Equipment inventory', 'Operations', 'offer', 'general', false, true],
      ['Floor plan', 'Premises', 'closing', 'general', true, true],
      ['Handover plan (stock, records, staff)', 'Operations', 'closing', 'general', false],
      ['Employee transfer terms', 'People', 'closing', 'payroll', true],
      ['Authorised signatory evidence', 'Corporate', 'closing', 'identity', false],
    ],
  },
  franchise: {
    name: 'Franchise — standard',
    items: [
      ['Company registry extract (visura camerale)', 'Corporate', 'offer', 'legal', false],
      ['Last financial statement', 'Financial', 'offer', 'finance', true],
      ['Operating rights and licences', 'Corporate', 'offer', 'legal', false],
      ['Premises rights', 'Premises', 'offer', 'legal', false, true],
      ['Floor plan', 'Premises', 'closing', 'general', false, true],
      ['Proposed works and fit-out', 'Premises', 'closing', 'general', true, true],
      ['Authorised signatory evidence', 'Corporate', 'closing', 'identity', false],
    ],
  },
  hosted: {
    name: 'Hosted service point — standard',
    items: [
      ['Host company registry extract', 'Corporate', 'offer', 'legal', false],
      ['Hosting agreement draft and premises rights', 'Premises', 'offer', 'legal', false, true],
      ['Floor plan of the hosted space', 'Premises', 'closing', 'general', false, true],
      ['Accessibility and opening hours', 'Operations', 'closing', 'general', true, true],
      ['Authorised signatory evidence', 'Corporate', 'closing', 'identity', false],
    ],
  },
};

export const DOC_TEMPLATES = {
  offer: {
    name: 'Standard offer',
    body: `Dear {{counterparty}},

Otofarma S.p.A. is pleased to submit this offer for {{deal_name}} ({{deal_number}}), version {{version}}, dated {{date}}.

# Scope
The offer covers the following locations: {{sites}}.

# Price
The agreed price is {{agreed_price}}, structured as set out in the tables below. Components marked "included" are part of the agreed price.

# Validity
This offer remains valid until {{valid_until}} and is subject to satisfactory completion of due diligence and to the signature of a final agreement.

Kind regards,
Otofarma S.p.A. — Business Development`,
  },
  loi: {
    name: 'Non-binding letter of intent',
    body: `Dear {{counterparty}},

This letter sets out the principal terms on which Otofarma S.p.A. intends to proceed with {{deal_name}} ({{deal_number}}). It is not binding, except for the confidentiality and exclusivity provisions agreed separately.

# Locations
{{sites}}

# Indicative price
{{agreed_price}}, subject to due diligence.

# Timetable
The parties intend to sign a final agreement by {{valid_until}}.

Otofarma S.p.A.`,
  },
  privacy_form: {
    name: 'Informativa privacy — modulo clienti',
    body: `Informativa sul trattamento dei dati personali ai sensi dell'art. 13 del Regolamento (UE) 2016/679 (GDPR).

# Titolare del trattamento
Otofarma S.p.A., Viale Antonio Gramsci 17/B, 80122 Napoli (NA), P.IVA 08431301210.

# Quali dati trattiamo
I dati che ci comunichi con questo modulo: nome, cognome, ruolo, telefono ed email; i dati della tua attività (denominazione, partita IVA, indirizzo e le informazioni che scegli di indicare) e il messaggio facoltativo.

# Perché li trattiamo
Per ricontattarti e valutare insieme, su tua richiesta, una possibile collaborazione con Otofarma (cessione dell'attività, franchising o apertura di un punto Otofarma). La base giuridica è l'esecuzione di misure precontrattuali adottate su tua richiesta (art. 6, par. 1, lett. b GDPR). Non usiamo questi dati per finalità di marketing e non li cediamo a terzi.

# Per quanto tempo
Per il tempo necessario a valutare la collaborazione e comunque non oltre 24 mesi dall'ultimo contatto, salvo che ne nasca un rapporto contrattuale.

# Chi può vederli
Il personale Otofarma autorizzato e i fornitori che gestiscono per nostro conto i sistemi informatici, nominati responsabili del trattamento.

# I tuoi diritti
Puoi chiedere l'accesso ai tuoi dati, la rettifica, la cancellazione o la limitazione del trattamento, opporti al trattamento e proporre reclamo al Garante per la protezione dei dati personali (www.garanteprivacy.it). Per esercitare i tuoi diritti puoi scrivere a Otofarma S.p.A. presso la sede legale o rivolgerti al referente che ti contatterà.`,
  },
  final_agreement: {
    name: 'Final agreement — cover terms',
    body: `This document records the commercial terms agreed between Otofarma S.p.A. and {{counterparty}} for {{deal_name}} ({{deal_number}}), version {{version}}, for signature.

# Locations covered
{{sites}}

# Consideration
{{agreed_price}}, payable as set out in the payment schedule.

The full legal agreement is attached and prevails in case of conflict.`,
  },
};

export async function seedReferenceData(tx: Tx, approverIds: { standard: string; executive: string } | null) {
  for (const [model, def] of Object.entries(CHECKLISTS)) {
    const [tpl] = await tx.insert(checklistTemplates).values({ name: def.name, dealModel: model }).returning();
    await tx.insert(checklistTemplateItems).values(
      def.items.map(([title, category, requiredFor, docClass, waivable, perSite], i) => ({ templateId: tpl!.id, title, category, requiredFor, docClass, waivable, perSite: !!perSite, sort: i })),
    );
  }
  for (const [kind, t] of Object.entries(DOC_TEMPLATES)) {
    await tx.insert(docTemplates).values({ kind, name: t.name, body: t.body });
  }
  if (approverIds) {
    await tx.insert(approvalRules).values([
      { name: 'Standard mandate up to €250,000', minAmountCents: 0, maxAmountCents: 25_000_000, approverId: approverIds.standard, mandate: 'Board delegation of 12 March 2026, up to €250,000 per transaction' },
      { name: 'Executive mandate above €250,000', minAmountCents: 25_000_000, maxAmountCents: null, approverId: approverIds.executive, mandate: 'Chief Executive mandate, transactions above €250,000' },
    ]);
  }
}

export async function seedDemo(db: Db, timeZone: string) {
  const today = todayIn(timeZone);
  const day = (n: number) => addDays(today, n);
  const at = (n: number, hour = 10) => new Date(`${day(n)}T${String(hour).padStart(2, '0')}:00:00Z`);
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);

  await db.transaction(async (tx) => {
    // --- Reference data
    const regionRows = await tx
      .insert(regions)
      .values([
        { code: 'CAM', name: 'Campania' },
        { code: 'LAZ', name: 'Lazio' },
        { code: 'PUG', name: 'Puglia' },
        { code: 'SIC', name: 'Sicilia' },
        { code: 'LOM', name: 'Lombardia' },
        { code: 'EMR', name: 'Emilia-Romagna' },
      ])
      .returning();
    const R = Object.fromEntries(regionRows.map((r) => [r.code, r.id])) as Record<string, string>;
    const brandRows = await tx
      .insert(brands)
      .values([
        { code: 'OTO', name: 'Otofarma' },
        { code: 'ODI', name: 'Odiens' },
      ])
      .returning();
    const B = Object.fromEntries(brandRows.map((b) => [b.code, b.id])) as Record<string, string>;

    // --- People (one per role and fictional, plus Miko, who reviews the pilot with an overall view)
    const people = [
      // Miko runs the platform: Owner, which covers every head-office module now and later.
      ['miko', 'Miko', [['owner', 'all', null, null]]],
      ['admin', 'Chiara Esposito', [['hq_admin', 'all', null, null]]],
      ['marco', 'Marco Romano', [['deal_manager', 'all', null, null]]],
      ['sara', 'Sara Greco', [['deal_manager', 'region', 'CAM', null]]],
      ['giulia', 'Giulia Ferrara', [['hq_approver', 'all', null, null]]],
      ['alessandro', 'Alessandro Conti', [['hq_approver', 'all', null, null]]],
      ['luca', 'Luca Moretti', [['hq_reviewer', 'all', null, 'finance']]],
      ['elena', 'Elena Ricci', [['hq_reviewer', 'all', null, 'legal']]],
      ['davide', 'Davide Bruno', [['network_ops', 'all', null, null]]],
      ['paolo', 'Paolo Gallo', [['warehouse', 'all', null, null]]],
    ] as const;
    const U = {} as Record<(typeof people)[number][0], string>;
    for (const [key, name, roles] of people) {
      const [u] = await tx
        .insert(users)
        .values({ email: `${key}@demo.otofarma.test`, name, passwordHash: hash, locale: 'en' })
        .returning();
      U[key] = u!.id;
      for (const [role, scopeKind, regionCode, focus] of roles) {
        await tx.insert(assignments).values({ userId: u!.id, role, scopeKind, scopeId: regionCode ? R[regionCode]! : null, reviewerFocus: focus, validFrom: day(-120) });
      }
    }
    // Profile photos shipped with the demo (server/assets/seed/<key>.jpg).
    for (const key of Object.keys(U) as (keyof typeof U)[]) {
      const file = path.join(SEED_ASSETS, `${key}.jpg`);
      if (fs.existsSync(file)) await saveAvatar(tx, U[key], fs.readFileSync(file));
    }

    await seedReferenceData(tx, { standard: U.giulia!, executive: U.alessandro! });
    const templates = await tx.select().from(checklistTemplates);
    const T = Object.fromEntries(templates.map((t) => [t.dealModel, t.id])) as Record<string, string>;
    const templateItems = await tx.select().from(checklistTemplateItems);

    let seq = 0;
    const deal = async (v: Partial<typeof deals.$inferInsert> & { name: string; businessType: string; town: string }) => {
      seq++;
      await tx.execute(sql`select nextval('deal_number_seq')`);
      const [d] = await tx
        .insert(deals)
        .values({
          number: `D-${today.slice(0, 4)}-${String(seq).padStart(4, '0')}`,
          createdBy: U.marco,
          updatedBy: U.marco,
          // Miko's status follows the demo deal's stage, as it would for a real deal.
          status: statusForStage((v.stage ?? 'prospect') as Stage, v.dealModel),
          priorStatus: v.priorStage ? statusForStage(v.priorStage as Stage, v.dealModel) : null,
          ...v,
        })
        .returning();
      return d!;
    };
    const party = (dealId: string, v: Omit<typeof dealParties.$inferInsert, 'dealId'>) => tx.insert(dealParties).values({ ...v, dealId }).returning().then((r) => r[0]!);
    const site = (dealId: string, v: Omit<typeof dealSites.$inferInsert, 'dealId'>) => tx.insert(dealSites).values({ ...v, dealId }).returning().then((r) => r[0]!);
    const act = (dealId: string, kind: string, body: string, daysAgo: number, actor: string, data?: Record<string, unknown>) =>
      tx.insert(dealActivities).values({ dealId, kind, body, actorId: actor, occurredAt: at(-daysAgo, 9 + (daysAgo % 7)), data: data ?? null });
    const items = async (dealId: string, model: DealModel, sites: { id: string; label: string }[], owner: string, statuses: (t: string, i: number) => string) => {
      const tpl = templateItems.filter((i) => i.templateId === T[model]).sort((a, b) => a.sort - b.sort);
      const rows: (typeof diligenceItems.$inferInsert)[] = [];
      let n = 0;
      for (const it of tpl) {
        const targets = it.perSite ? sites : [null];
        for (const s of targets) {
          const title = s ? `${it.title} — ${s.label}` : it.title;
          const reviewer = it.docClass === 'finance' || it.docClass === 'payroll' ? U.luca : it.docClass === 'general' ? null : U.elena;
          rows.push({
            dealId,
            siteId: s?.id ?? null,
            title,
            category: it.category,
            requiredFor: it.requiredFor,
            waivable: it.waivable,
            docClass: it.docClass,
            status: statuses(it.requiredFor, n),
            ownerId: owner,
            reviewerId: reviewer ?? null,
            dueOn: day(it.requiredFor === 'offer' ? 7 + n : 30 + n),
            sort: n++,
            decidedBy: statuses(it.requiredFor, n - 1) === 'accepted' ? reviewer ?? U.giulia : null,
            decidedAt: statuses(it.requiredFor, n - 1) === 'accepted' ? at(-5) : null,
          });
        }
      }
      await tx.insert(diligenceItems).values(rows);
    };
    const version = async (
      dealId: string,
      v: { versionNo: number; kind: string; status: string; title: string; validUntil: string; fixed: number; payable?: number; debt?: number; debtTreatment?: 'included' | 'additional'; acquisitionType: string; pct?: number; terms?: string; change?: string; basedOn?: string | null; approver?: string; submittedBy?: string; issuedTo?: string[] },
      siteIds: string[],
      obligations: Omit<typeof offerObligations.$inferInsert, 'offerVersionId'>[] = [],
      payments: Omit<typeof offerPayments.$inferInsert, 'offerVersionId'>[] = [],
    ) => {
      const price = agreedPriceCents({ fixedConsiderationCents: v.fixed, payableToSellersCents: v.payable ?? 0, payableTreatment: 'included', debtAssumedCents: v.debt ?? 0, debtTreatment: v.debtTreatment ?? 'included' });
      const decided = ['approved', 'issued', 'rejected', 'superseded'].includes(v.status);
      const submitted = v.status !== 'draft';
      const [row] = await tx
        .insert(offerVersions)
        .values({
          dealId,
          versionNo: v.versionNo,
          kind: v.kind,
          status: v.status,
          title: v.title,
          validUntil: v.validUntil,
          acquisitionType: v.acquisitionType,
          percentAcquiredBp: v.pct ? v.pct * 100 : null,
          fixedConsiderationCents: v.fixed,
          payableToSellersCents: v.payable ?? 0,
          debtAssumedCents: v.debt ?? 0,
          debtTreatment: v.debtTreatment ?? 'included',
          agreedPriceCents: price,
          terms: v.terms ?? null,
          changeSummary: v.change ?? null,
          basedOnId: v.basedOn ?? null,
          createdBy: v.submittedBy ?? U.marco,
          submittedBy: submitted ? (v.submittedBy ?? U.marco) : null,
          submittedAt: submitted ? at(-6) : null,
          designatedApproverId: submitted ? (v.approver ?? U.giulia) : null,
          mandate: submitted ? (price >= 25_000_000 ? 'Chief Executive mandate, transactions above €250,000' : 'Board delegation of 12 March 2026, up to €250,000 per transaction') : null,
          decidedBy: decided ? (v.approver ?? U.giulia) : null,
          decidedAt: decided ? at(-4) : null,
          issuedBy: v.status === 'issued' ? (v.submittedBy ?? U.marco) : null,
          issuedAt: v.status === 'issued' ? at(-3) : null,
          issuedTo: v.issuedTo ?? null,
        })
        .returning();
      await tx.insert(offerSites).values(siteIds.map((s) => ({ offerVersionId: row!.id, dealSiteId: s })));
      if (obligations.length) await tx.insert(offerObligations).values(obligations.map((o, i) => ({ ...o, offerVersionId: row!.id, sort: i })));
      if (payments.length) await tx.insert(offerPayments).values(payments.map((p, i) => ({ ...p, offerVersionId: row!.id, sort: i })));
      if (submitted) {
        await tx.insert(approvals).values({
          subjectType: 'offer_version',
          subjectId: row!.id,
          dealId,
          requestedBy: v.submittedBy ?? U.marco,
          approverId: v.approver ?? U.giulia,
          amountCents: price,
          status: v.status === 'submitted' ? 'pending' : v.status === 'rejected' ? 'rejected' : v.status === 'superseded' ? 'cancelled' : 'approved',
          decidedAt: v.status === 'submitted' ? null : at(-4),
          createdAt: at(-6),
        });
      }
      return row!;
    };

    // 1. Prospect — hearing care centre, needs owner email or phone? (has phone), site added.
    const d1 = await deal({ name: 'Centro Acustico Vesuvio', businessType: 'hearing_care', town: 'Torre del Greco', province: 'NA', regionId: R.CAM, brandId: B.OTO, leadSource: 'Pharmacy referral', ownerId: U.sara, nextActionText: 'Call the owner to book a site visit', nextActionDue: at(2), nextActionOwnerId: U.sara, lastActivityAt: at(-1), createdBy: U.sara });
    await party(d1.id, { role: 'owner_contact', kind: 'person', name: 'Antonio Ruggiero', phone: '+39 081 555 0142', createdBy: U.sara });
    await site(d1.id, { label: 'Corso Vittorio', addressLine: 'Corso Vittorio Emanuele 118', city: 'Torre del Greco', province: 'NA', postcode: '80059', useRights: 'leased', floorAreaM2: 64 });
    await act(d1.id, 'call', 'First call with Antonio Ruggiero. Open to a sale within 12 months.', 1, U.sara);

    // 2. (created below) Prospect with a possible duplicate of deal 3 (same VAT), waiting for HQ review.
    const d9vat = '01234567897';
    // 3. Offer stage — two-site share purchase; v1 issued, v2 submitted with a higher price (approval inbox + diff).
    const d3 = await deal({ name: 'Udito Partenope S.r.l.', businessType: 'hearing_care', dealModel: 'share_purchase', stage: 'offer', town: 'Napoli', province: 'NA', regionId: R.CAM, brandId: B.OTO, leadSource: 'Direct approach', vatNumber: '01234567897', ownerId: U.marco, rationale: 'Two profitable branches in Napoli and Caserta with strong ASL volumes; fills a gap between existing affiliated pharmacies.', siteVisitOn: day(-40), nextMeetingAt: at(5, 15), nextActionText: 'Agree revised price with the sellers', nextActionDue: at(1), nextActionOwnerId: U.marco, checklistTemplateId: T.share_purchase, lastActivityAt: at(0) });
    await party(d3.id, { role: 'owner_contact', kind: 'person', name: 'Rosa Marino', email: 'rosa.marino@example.test', phone: '+39 081 555 0190', createdBy: U.marco });
    await party(d3.id, { role: 'decision_maker', kind: 'person', name: 'Rosa Marino', capacity: 'Majority shareholder', createdBy: U.marco });
    await party(d3.id, { role: 'selling_entity', kind: 'company', name: 'Udito Partenope S.r.l.', vatNumber: '01234567897', createdBy: U.marco });
    await party(d3.id, { role: 'shareholder', kind: 'person', name: 'Rosa Marino', sharePercent: 7000, createdBy: U.marco });
    await party(d3.id, { role: 'shareholder', kind: 'person', name: 'Gennaro Marino', sharePercent: 3000, createdBy: U.marco });
    await party(d3.id, { role: 'authorised_signatory', kind: 'person', name: 'Rosa Marino', capacity: 'Sole director', createdBy: U.marco });
    const s3a = await site(d3.id, { label: 'Napoli Vomero', addressLine: 'Via Scarlatti 74', city: 'Napoli', province: 'NA', postcode: '80127', useRights: 'leased', floorAreaM2: 85, availableOn: day(60), accessibility: 'Step-free entrance', equipment: 'Soundproof booth, audiometer, otoscope', proposedWorks: 'Rebranding and new reception desk' });
    const s3b = await site(d3.id, { label: 'Caserta Centro', addressLine: 'Corso Trieste 21', city: 'Caserta', province: 'CE', postcode: '81100', useRights: 'owned', floorAreaM2: 70, availableOn: day(90), accessibility: 'One step at entrance; ramp available', equipment: 'Audiometer, otoscope' });
    await items(d3.id, 'share_purchase', [s3a, s3b], U.marco, (req) => (req === 'offer' ? 'accepted' : 'requested'));
    const obl3 = [{ type: 'rent', payer: 'Otofarma', payee: 'Immobiliare Vomero S.r.l.', basis: 'fixed', amountCents: 210_000, frequency: 'monthly', startOn: day(90), endOn: day(90 + 6 * 365) }, { type: 'management_pay', payer: 'Otofarma', payee: 'Rosa Marino', basis: 'fixed', amountCents: 4_800_000, frequency: 'yearly', startOn: day(90), endOn: day(90 + 2 * 365) }];
    const v3a = await version(
      d3.id,
      { versionNo: 1, kind: 'offer', status: 'issued', title: 'Offer for 100% of Udito Partenope S.r.l.', validUntil: day(20), fixed: 18_000_000, debt: 1_000_000, debtTreatment: 'included', acquisitionType: 'share', pct: 100, terms: 'Subject to satisfactory due diligence and ASL accreditation transfer.', issuedTo: ['Rosa Marino', 'Studio Legale Esposito'] },
      [s3a.id, s3b.id],
      obl3,
      [{ kind: 'deposit', amountCents: 1_800_000, dueOn: day(30), milestone: 'Signing' }, { kind: 'balance', amountCents: 16_200_000, dueOn: day(90), milestone: 'Closing' }],
    );
    await version(
      d3.id,
      { versionNo: 2, kind: 'offer', status: 'submitted', title: 'Offer for 100% of Udito Partenope S.r.l.', validUntil: day(25), fixed: 19_500_000, debt: 1_000_000, debtTreatment: 'included', acquisitionType: 'share', pct: 100, terms: 'Subject to satisfactory due diligence and ASL accreditation transfer.', change: 'Sellers asked for €15,000 more; deposit raised to 15%.', basedOn: v3a.id },
      [s3a.id, s3b.id],
      obl3,
      [{ kind: 'deposit', amountCents: 2_925_000, dueOn: day(30), milestone: 'Signing' }, { kind: 'balance', amountCents: 16_575_000, dueOn: day(90), milestone: 'Closing' }],
    );
    for (const [k, b, n] of [
      ['meeting', 'Site visit to both branches with Rosa Marino.', 40],
      ['decision', 'HQ agreed to proceed to due diligence.', 33],
      ['email', 'Issued offer version 1 to the sellers and their lawyer.', 3],
      ['call', 'Sellers ask for €15,000 more and a larger deposit.', 1],
    ] as const)
      await act(d3.id, k, b, n, U.marco);

    const d2 = await deal({ name: 'Udito Partenope', businessType: 'hearing_care', town: 'Napoli', province: 'NA', regionId: R.CAM, brandId: B.OTO, referrer: 'Area manager Campania', vatNumber: d9vat, ownerId: U.sara, duplicateReview: 'pending', duplicateOfId: d3.id, nextActionText: 'Wait for HQ duplicate review', nextActionDue: at(3), nextActionOwnerId: U.sara, createdBy: U.sara, lastActivityAt: at(0) });
    await party(d2.id, { role: 'owner_contact', kind: 'person', name: 'Rosa Marino', phone: '+39 081 555 0190', createdBy: U.sara });
    await act(d2.id, 'system', `Possible duplicate of ${d3.number}`, 0, U.sara, { msg: 'possibleDuplicate', params: { numbers: d3.number } });

    // 4. Qualified — pharmacy service point, hosted model; checklist not yet chosen.
    const d4 = await deal({ name: 'Farmacia San Marco — servizio udito', businessType: 'pharmacy_point', dealModel: 'hosted', stage: 'qualified', town: 'Roma', province: 'RM', regionId: R.LAZ, brandId: B.OTO, leadSource: 'Affiliated pharmacy network', ownerId: U.marco, rationale: 'Busy pharmacy in Prati with space for a hearing corner; low investment hosted model.', siteVisitOn: day(-6), nextMeetingAt: at(8, 11), nextActionText: 'Select the diligence checklist and send the document list', nextActionDue: at(4), nextActionOwnerId: U.marco, lastActivityAt: at(-2) });
    await party(d4.id, { role: 'owner_contact', kind: 'person', name: 'Dott.ssa Laura Vitale', email: 'l.vitale@example.test', createdBy: U.marco });
    await party(d4.id, { role: 'decision_maker', kind: 'person', name: 'Dott.ssa Laura Vitale', capacity: 'Owner pharmacist', createdBy: U.marco });
    await site(d4.id, { label: 'Prati', addressLine: 'Via Cola di Rienzo 212', city: 'Roma', province: 'RM', postcode: '00192', useRights: 'hosted', floorAreaM2: 12 });
    await act(d4.id, 'meeting', 'Visited the pharmacy; 12 m² available next to the counter.', 6, U.marco);

    // 5. Due diligence — asset purchase; one item rejected, overdue next action and no recent activity (stale).
    const d5 = await deal({ name: 'Acustica Adriatica', businessType: 'hearing_care', dealModel: 'asset_purchase', stage: 'due_diligence', town: 'Bari', province: 'BA', regionId: R.PUG, brandId: B.OTO, leadSource: 'Industry contact', ownerId: U.marco, rationale: 'Retiring owner; strong customer list and equipment in good condition.', siteVisitOn: day(-35), nextMeetingAt: at(-2, 10), nextActionText: 'Chase the lien search from the notary', nextActionDue: at(-1), nextActionOwnerId: U.marco, checklistTemplateId: T.asset_purchase, lastActivityAt: at(-20) });
    await party(d5.id, { role: 'owner_contact', kind: 'person', name: 'Vito Lorusso', phone: '+39 080 555 0177', email: 'vito.lorusso@example.test', createdBy: U.marco });
    await party(d5.id, { role: 'decision_maker', kind: 'person', name: 'Vito Lorusso', capacity: 'Owner', createdBy: U.marco });
    await party(d5.id, { role: 'selling_entity', kind: 'company', name: 'Acustica Adriatica di Vito Lorusso', vatNumber: '12345678903', createdBy: U.marco });
    const s5 = await site(d5.id, { label: 'Bari Murat', addressLine: 'Via Sparano da Bari 90', city: 'Bari', province: 'BA', postcode: '70121', useRights: 'leased', floorAreaM2: 58 });
    await items(d5.id, 'asset_purchase', [s5], U.marco, (req, i) => (req === 'closing' ? 'requested' : i === 0 ? 'accepted' : i === 1 ? 'under_review' : i === 2 ? 'rejected' : 'received'));
    await tx.execute(sql`update diligence_items set decision = 'Search covers only 2024; ask the notary for the full period.' where deal_id = ${d5.id} and status = 'rejected'`);
    await act(d5.id, 'email', 'Sent the document request list to Vito Lorusso.', 30, U.marco);

    // 6. Final agreement — above €250,000, approved by the executive; ready for signing.
    const d6 = await deal({ name: 'Audiocentro Lombardo S.r.l.', businessType: 'hearing_care', dealModel: 'share_purchase', stage: 'final_agreement', town: 'Milano', province: 'MI', regionId: R.LOM, brandId: B.OTO, leadSource: 'Broker', ownerId: U.marco, rationale: 'Entry into Milan with an established centre and two audiologists.', siteVisitOn: day(-70), nextMeetingAt: at(6, 16), nextActionText: 'Collect signatures at the notary', nextActionDue: at(6), nextActionOwnerId: U.marco, checklistTemplateId: T.share_purchase, lastActivityAt: at(-1) });
    await party(d6.id, { role: 'owner_contact', kind: 'person', name: 'Federica Colombo', email: 'f.colombo@example.test', createdBy: U.marco });
    await party(d6.id, { role: 'decision_maker', kind: 'person', name: 'Federica Colombo', capacity: 'CEO', createdBy: U.marco });
    await party(d6.id, { role: 'selling_entity', kind: 'company', name: 'Audiocentro Lombardo S.r.l.', vatNumber: '11111111115', createdBy: U.marco });
    await party(d6.id, { role: 'authorised_signatory', kind: 'person', name: 'Federica Colombo', capacity: 'Managing director', createdBy: U.marco });
    const s6 = await site(d6.id, { label: 'Milano Città Studi', addressLine: 'Viale Romagna 33', city: 'Milano', province: 'MI', postcode: '20133', useRights: 'leased', floorAreaM2: 110 });
    await items(d6.id, 'share_purchase', [s6], U.marco, (req) => (req === 'offer' ? 'accepted' : 'received'));
    const v6a = await version(d6.id, { versionNo: 1, kind: 'offer', status: 'issued', title: 'Offer for 100% of Audiocentro Lombardo', validUntil: day(-20), fixed: 30_000_000, acquisitionType: 'share', pct: 100, approver: U.alessandro, issuedTo: ['Federica Colombo'] }, [s6.id]);
    await version(d6.id, { versionNo: 2, kind: 'final_agreement', status: 'approved', title: 'Share purchase agreement — Audiocentro Lombardo', validUntil: day(15), fixed: 32_000_000, debt: 2_500_000, debtTreatment: 'included', acquisitionType: 'share', pct: 100, approver: U.alessandro, change: 'Final price after diligence adjustments.', basedOn: v6a.id }, [s6.id], [{ type: 'rent', payer: 'Otofarma', payee: 'Fondo Immobiliare Romagna', basis: 'fixed', amountCents: 380_000, frequency: 'monthly', startOn: day(45) }], [{ kind: 'balance', amountCents: 32_000_000, dueOn: day(45), milestone: 'Closing' }]);

    // 7. Signed — franchise optician; closing conditions open (closing is milestone 2).
    const d7 = await deal({ name: 'Ottica del Corso', businessType: 'optical', dealModel: 'franchise', stage: 'signed', town: 'Catania', province: 'CT', regionId: R.SIC, brandId: B.ODI, leadSource: 'Odiens network', ownerId: U.marco, rationale: 'Optician joining Odiens with hearing corner.', siteVisitOn: day(-50), nextMeetingAt: at(10, 10), nextActionText: 'Confirm the fit-out completion date', nextActionDue: at(5), nextActionOwnerId: U.marco, checklistTemplateId: T.franchise, signedOn: day(-3), lastActivityAt: at(-3) });
    await party(d7.id, { role: 'owner_contact', kind: 'person', name: 'Salvatore Messina', phone: '+39 095 555 0123', createdBy: U.marco });
    await party(d7.id, { role: 'decision_maker', kind: 'person', name: 'Salvatore Messina', capacity: 'Owner', createdBy: U.marco });
    const p7 = await party(d7.id, { role: 'authorised_signatory', kind: 'person', name: 'Salvatore Messina', capacity: 'Owner', createdBy: U.marco });
    const s7 = await site(d7.id, { label: 'Catania Corso Italia', addressLine: 'Corso Italia 145', city: 'Catania', province: 'CT', postcode: '95127', useRights: 'owned', floorAreaM2: 95 });
    await items(d7.id, 'franchise', [s7], U.marco, (req) => (req === 'offer' ? 'accepted' : 'received'));
    const v7a = await version(d7.id, { versionNo: 1, kind: 'loi', status: 'issued', title: 'Letter of intent — Odiens franchise', validUntil: day(-30), fixed: 0, acquisitionType: 'none', issuedTo: ['Salvatore Messina'] }, [s7.id]);
    const v7 = await version(d7.id, { versionNo: 2, kind: 'final_agreement', status: 'issued', title: 'Odiens franchise agreement — Catania', validUntil: day(10), fixed: 0, acquisitionType: 'none', basedOn: v7a.id }, [s7.id], [{ type: 'franchise_fee', payer: 'Ottica del Corso', payee: 'Otofarma', basis: 'percent_of_revenue', percentBp: 500, frequency: 'monthly', startOn: day(30) }, { type: 'equipment_loan', payer: 'Otofarma', payee: 'Ottica del Corso', basis: 'fixed', amountCents: 0, frequency: 'one_off', startOn: day(20) }]);
    await tx.insert(agreementSignatories).values([
      { dealId: d7.id, offerVersionId: v7.id, partyId: p7.id, name: 'Salvatore Messina', capacity: 'Owner', side: 'seller', signedOn: day(-3), recordedBy: U.marco },
      { dealId: d7.id, offerVersionId: v7.id, name: 'Alessandro Conti', capacity: 'Chief Executive, Otofarma S.p.A.', side: 'otofarma', signedOn: day(-3), recordedBy: U.marco },
    ]);
    await tx.insert(dealConditions).values([
      { dealId: d7.id, description: 'Fit-out of the hearing corner completed', ownerId: U.davide, dueOn: day(20), mandatory: true },
      { dealId: d7.id, description: 'Audiologist schedule agreed', ownerId: U.marco, dueOn: day(15), mandatory: false },
    ]);

    // 8. On hold.
    const d8 = await deal({ name: 'Centro Udito Salerno', businessType: 'hearing_care', dealModel: 'asset_purchase', stage: 'on_hold', priorStage: 'qualified', town: 'Salerno', province: 'SA', regionId: R.CAM, brandId: B.OTO, leadSource: 'Pharmacy referral', ownerId: U.sara, holdReason: 'Owner reconsidering timing after a family event.', holdReviewOwnerId: U.sara, holdReviewOn: day(7), nextActionText: 'Call back after the review date', nextActionDue: at(7), nextActionOwnerId: U.sara, lastActivityAt: at(-9), createdBy: U.sara });
    await party(d8.id, { role: 'owner_contact', kind: 'person', name: 'Giuseppe Amato', phone: '+39 089 555 0166', createdBy: U.sara });
    await site(d8.id, { label: 'Salerno Lungomare', addressLine: 'Via Roma 52', city: 'Salerno', province: 'SA' });
    await act(d8.id, 'stage_change', 'Put on hold: Owner reconsidering timing after a family event.', 9, U.sara, { msg: 'held', params: { reason: 'Owner reconsidering timing after a family event.' } });

    // 9. Closed lost.
    const d9 = await deal({ name: 'Hearing Point Bari', businessType: 'hearing_care', stage: 'closed_lost', priorStage: 'offer', town: 'Bari', province: 'BA', regionId: R.PUG, brandId: B.OTO, leadSource: 'Inbound', ownerId: U.marco, lostReason: 'Seller accepted a competitor offer.', lostDecidedOn: day(-12), closedAt: at(-12), nextActionText: '—', nextActionDue: at(-12), lastActivityAt: at(-12) });
    await party(d9.id, { role: 'owner_contact', kind: 'person', name: 'Nicola De Santis', phone: '+39 080 555 0101', createdBy: U.marco });

    // 10. Offer stage — franchise optician; approved LOI expiring in 3 days, not yet issued.
    const d10 = await deal({ name: 'Ottica Rinascimento', businessType: 'optical', dealModel: 'franchise', stage: 'offer', town: 'Bologna', province: 'BO', regionId: R.EMR, brandId: B.ODI, leadSource: 'Odiens network', ownerId: U.marco, rationale: 'Two-generation optician in the centre of Bologna; strong presbyopia customer base.', siteVisitOn: day(-18), nextMeetingAt: at(3, 12), nextActionText: 'Issue the approved letter of intent', nextActionDue: at(0, 17), nextActionOwnerId: U.marco, checklistTemplateId: T.franchise, lastActivityAt: at(-2) });
    await party(d10.id, { role: 'owner_contact', kind: 'person', name: 'Matteo Fontana', email: 'm.fontana@example.test', createdBy: U.marco });
    await party(d10.id, { role: 'decision_maker', kind: 'person', name: 'Matteo Fontana', capacity: 'Owner', createdBy: U.marco });
    await party(d10.id, { role: 'selling_entity', kind: 'company', name: 'Ottica Rinascimento S.n.c.', vatNumber: '02345678904', createdBy: U.marco });
    const s10 = await site(d10.id, { label: 'Bologna Indipendenza', addressLine: 'Via dell’Indipendenza 40', city: 'Bologna', province: 'BO', postcode: '40121', useRights: 'leased', floorAreaM2: 80 });
    await items(d10.id, 'franchise', [s10], U.marco, (req) => (req === 'offer' ? 'accepted' : 'requested'));
    await version(d10.id, { versionNo: 1, kind: 'loi', status: 'approved', title: 'Letter of intent — Odiens franchise Bologna', validUntil: day(3), fixed: 0, acquisitionType: 'none' }, [s10.id], [{ type: 'franchise_fee', payer: 'Ottica Rinascimento', payee: 'Otofarma', basis: 'percent_of_revenue', percentBp: 500, frequency: 'monthly', startOn: day(45) }]);

    void d4;

    // 11. A shop that signed up through Miko's personal client-form link.
    await ensureDefaultIntakeLink(tx);
    const [mikoLink] = await tx.insert(intakeLinks).values({ slug: 'miko', label: 'Miko', ownerId: U.miko, createdBy: U.admin }).returning();
    await createDealFromIntake(
      tx,
      IntakeBody.parse({
        link: 'miko',
        shop: { name: 'Centro Acustico Flegreo', businessType: 'hearing_care', ownerFirstName: 'Laura', ownerLastName: 'Russo', yearsOpen: '5to10', staff: '2to5', shops: '1', premises: 'rented' },
        location: { address: 'Via Napoli 112', postcode: '80078', town: 'Pozzuoli', province: 'NA' },
        space: { availability: 'dedicated', type: 'booth', areaM2: 12 },
        contact: { firstName: 'Laura', lastName: 'Russo', phone: '+39 081 555 0190', email: 'laura.russo@example.test', bestTime: 'morning' },
        interest: { options: ['franchise', 'info'], timing: 'within6m', message: 'Vorrei capire come funziona il franchising Otofarma per un centro già avviato.' },
        privacyVersion: 1,
        elapsedMs: 90_000,
        locale: 'it',
      }),
      mikoLink!,
      { timeZone },
    );

    // 12. Phase 2: an affiliated facility with patients, AUDIOTEST results and teleaudiology.
    await seedFacilityDemo(tx, { passwordHash: hash, regionId: R.CAM!, miko: U.miko!, tz: timeZone, day, at });

    await tx.insert(auditEvents).values({ action: 'seed.demo', entityType: 'system', summary: 'Fictional demo data loaded' });
  });
}
