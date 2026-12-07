import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  DOC_CLASSES,
  DILIGENCE_STATUS,
  isValidCodiceFiscale,
  isValidPartitaIva,
  MILESTONES,
  PARTY_KINDS,
  PARTY_ROLES,
  USE_RIGHTS,
  WORKING_STATUSES,
  laterStatus,
  type DealStatus,
} from '@oto/shared';
import { actorOf, idempotencyKey, typed, type App, type AppContext } from '../../context.js';
import {
  agreementSignatories,
  dealConditions,
  dealParties,
  dealSites,
  diligenceItems,
  documentBlobs,
  documents,
  offerVersions,
} from '../../db/schema.js';
import { canOnDeal, dealVisibility, requireOnDeal } from '../../lib/access.js';
import { AppError, badRequest, blocked, notFound } from '../../lib/errors.js';
import { assertLockVersion, audit, notify, runIdempotent, sha256 } from '../../lib/platform.js';
import { unmetToSign } from './gates.js';
import { logActivity } from './routes.js';
import { bumpDeal, gateBundle, loadDealFor } from './service.js';

const uuid = z.string().uuid();
const optText = (max = 500) => z.string().trim().max(max).nullable().optional();
const isoDate = z.string().date();

const PartyInput = z.object({
  role: z.enum(PARTY_ROLES),
  kind: z.enum(PARTY_KINDS),
  name: z.string().trim().min(2).max(160),
  vatNumber: optText(20),
  taxCode: optText(20),
  email: z.string().trim().email().max(200).nullable().optional().or(z.literal('').transform(() => null)),
  phone: optText(40),
  capacity: optText(120),
  sharePercent: z.number().min(0).max(100).nullable().optional(),
  notes: optText(2000),
});

const SiteInput = z.object({
  label: z.string().trim().min(1).max(120),
  addressLine: z.string().trim().min(3).max(200),
  city: z.string().trim().min(2).max(80),
  province: optText(4),
  postcode: optText(10),
  useRights: z.enum(USE_RIGHTS).nullable().optional(),
  floorAreaM2: z.number().int().min(1).max(100000).nullable().optional(),
  availableOn: isoDate.nullable().optional(),
  accessibility: optText(1000),
  equipment: optText(2000),
  proposedWorks: optText(2000),
});

/** Allowed attachment types, checked by extension and by the file's first bytes. */
const ALLOWED: Record<string, { mime: string; magic: (b: Buffer) => boolean }> = {
  pdf: { mime: 'application/pdf', magic: (b) => b.subarray(0, 4).toString() === '%PDF' },
  png: { mime: 'image/png', magic: (b) => b[0] === 0x89 && b.subarray(1, 4).toString() === 'PNG' },
  jpg: { mime: 'image/jpeg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
  jpeg: { mime: 'image/jpeg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: (b) => b[0] === 0x50 && b[1] === 0x4b },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', magic: (b) => b[0] === 0x50 && b[1] === 0x4b },
};

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

/**
 * Basic malware screening. Detects the EICAR test signature so the rejection path is tested;
 * production should plug a real scanner (for example ClamAV) into this function.
 */
export function scanBuffer(buf: Buffer): 'clean' | 'infected' {
  return buf.includes(Buffer.from(EICAR)) ? 'infected' : 'clean';
}

export function registerDealSubRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  // --- Parties ---------------------------------------------------------------------

  const checkParty = (b: Partial<z.infer<typeof PartyInput>>) => {
    const fields: Record<string, string> = {};
    if (b.vatNumber && !isValidPartitaIva(b.vatNumber)) fields.vatNumber = 'Not a valid Partita IVA';
    if (b.taxCode && !isValidCodiceFiscale(b.taxCode)) fields.taxCode = 'Not a valid codice fiscale';
    if (Object.keys(fields).length) throw badRequest('Some fields need attention', fields);
  };
  const partyValues = (b: Partial<z.infer<typeof PartyInput>>) => ({
    ...b,
    vatNumber: b.vatNumber ? b.vatNumber.replace(/\s+/g, '').replace(/^IT/i, '') : b.vatNumber,
    taxCode: b.taxCode ? b.taxCode.replace(/\s+/g, '').toUpperCase() : b.taxCode,
    sharePercent: b.sharePercent == null ? b.sharePercent : Math.round(b.sharePercent * 100),
  });

  r.post('/api/deals/:id/parties', { schema: { params: z.object({ id: uuid }), body: PartyInput } }, async (req, reply) => {
    const actor = actorOf(req);
    checkParty(req.body);
    const row = await db.transaction(async (tx) => {
      const deal = await loadDealFor(tx, actor, req.params.id);
      requireOnDeal(actor, deal, 'deal.edit');
      const [p] = await tx.insert(dealParties).values({ ...partyValues(req.body), dealId: deal.id, createdBy: actor.userId } as typeof dealParties.$inferInsert).returning();
      await bumpDeal(tx, deal.id, actor.userId);
      await logActivity(tx, deal.id, actor, 'system', `Added ${req.body.role.replace(/_/g, ' ')}: ${req.body.name}`, { msg: 'partyAdded', params: { role: req.body.role, name: req.body.name } });
      await audit(tx, actor, { action: 'party.created', entityType: 'party', entityId: p!.id, dealId: deal.id, data: { role: req.body.role } });
      return p;
    });
    reply.code(201);
    return row;
  });

  r.patch(
    '/api/deals/:id/parties/:partyId',
    { schema: { params: z.object({ id: uuid, partyId: uuid }), body: PartyInput.partial() } },
    async (req) => {
      const actor = actorOf(req);
      checkParty(req.body);
      return db.transaction(async (tx) => {
        const deal = await loadDealFor(tx, actor, req.params.id);
        requireOnDeal(actor, deal, 'deal.edit');
        const values = partyValues(req.body);
        // A masked tax code coming back from the form is not a change.
        if (values.taxCode && values.taxCode.includes('•')) delete values.taxCode;
        const [p] = await tx
          .update(dealParties)
          .set(values as Partial<typeof dealParties.$inferInsert>)
          .where(and(eq(dealParties.id, req.params.partyId), eq(dealParties.dealId, deal.id)))
          .returning();
        if (!p) throw notFound();
        await bumpDeal(tx, deal.id, actor.userId);
        await audit(tx, actor, { action: 'party.updated', entityType: 'party', entityId: p.id, dealId: deal.id, data: { fields: Object.keys(req.body) } });
        return p;
      });
    },
  );

  r.delete('/api/deals/:id/parties/:partyId', { schema: { params: z.object({ id: uuid, partyId: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    return db.transaction(async (tx) => {
      const deal = await loadDealFor(tx, actor, req.params.id);
      requireOnDeal(actor, deal, 'deal.edit');
      const used = await tx.select({ id: agreementSignatories.id }).from(agreementSignatories).where(eq(agreementSignatories.partyId, req.params.partyId)).limit(1);
      if (used.length) throw blocked('This party signed the agreement and cannot be removed');
      const [p] = await tx.delete(dealParties).where(and(eq(dealParties.id, req.params.partyId), eq(dealParties.dealId, deal.id))).returning();
      if (!p) throw notFound();
      await bumpDeal(tx, deal.id, actor.userId);
      await logActivity(tx, deal.id, actor, 'system', `Removed ${p.role.replace(/_/g, ' ')}: ${p.name}`, { msg: 'partyRemoved', params: { role: p.role, name: p.name } });
      await audit(tx, actor, { action: 'party.deleted', entityType: 'party', entityId: p.id, dealId: deal.id });
      return { ok: true };
    });
  });

  // --- Candidate sites -----------------------------------------------------------------

  r.post('/api/deals/:id/sites', { schema: { params: z.object({ id: uuid }), body: SiteInput } }, async (req, reply) => {
    const actor = actorOf(req);
    const row = await db.transaction(async (tx) => {
      const deal = await loadDealFor(tx, actor, req.params.id);
      requireOnDeal(actor, deal, 'deal.edit');
      if (['signed', 'closed_won', 'closed_lost'].includes(deal.stage)) throw blocked('The site list is fixed once the agreement is signed');
      const [s] = await tx.insert(dealSites).values({ ...req.body, dealId: deal.id } as typeof dealSites.$inferInsert).returning();
      await bumpDeal(tx, deal.id, actor.userId);
      await logActivity(tx, deal.id, actor, 'system', `Added candidate site ${req.body.label} (${req.body.city})`, { msg: 'siteAdded', params: { label: req.body.label, city: req.body.city } });
      await audit(tx, actor, { action: 'site.created', entityType: 'deal_site', entityId: s!.id, dealId: deal.id });
      return s;
    });
    reply.code(201);
    return row;
  });

  r.patch('/api/deals/:id/sites/:siteId', { schema: { params: z.object({ id: uuid, siteId: uuid }), body: SiteInput.partial() } }, async (req) => {
    const actor = actorOf(req);
    return db.transaction(async (tx) => {
      const deal = await loadDealFor(tx, actor, req.params.id);
      requireOnDeal(actor, deal, 'deal.edit');
      const [s] = await tx
        .update(dealSites)
        .set(req.body as Partial<typeof dealSites.$inferInsert>)
        .where(and(eq(dealSites.id, req.params.siteId), eq(dealSites.dealId, deal.id)))
        .returning();
      if (!s) throw notFound();
      await bumpDeal(tx, deal.id, actor.userId);
      await audit(tx, actor, { action: 'site.updated', entityType: 'deal_site', entityId: s.id, dealId: deal.id, data: { fields: Object.keys(req.body) } });
      return s;
    });
  });

  r.delete('/api/deals/:id/sites/:siteId', { schema: { params: z.object({ id: uuid, siteId: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    return db.transaction(async (tx) => {
      const deal = await loadDealFor(tx, actor, req.params.id);
      requireOnDeal(actor, deal, 'deal.edit');
      if (['signed', 'closed_won', 'closed_lost'].includes(deal.stage)) throw blocked('The site list is fixed once the agreement is signed');
      const inOffer = await tx.execute(sql`select 1 from offer_sites where deal_site_id = ${req.params.siteId} limit 1`);
      if (inOffer.rows.length) throw blocked('This site is part of an offer version; revise the offer instead');
      const [s] = await tx.delete(dealSites).where(and(eq(dealSites.id, req.params.siteId), eq(dealSites.dealId, deal.id))).returning();
      if (!s) throw notFound();
      await bumpDeal(tx, deal.id, actor.userId);
      await logActivity(tx, deal.id, actor, 'system', `Removed candidate site ${s.label}`, { msg: 'siteRemoved', params: { label: s.label } });
      await audit(tx, actor, { action: 'site.deleted', entityType: 'deal_site', entityId: s.id, dealId: deal.id });
      return { ok: true };
    });
  });

  // --- Diligence items ----------------------------------------------------------------

  r.post(
    '/api/deals/:id/diligence',
    {
      schema: {
        params: z.object({ id: uuid }),
        body: z.object({
          title: z.string().trim().min(2).max(200),
          category: z.string().trim().min(2).max(60),
          requiredFor: z.enum(MILESTONES),
          waivable: z.boolean().default(false),
          docClass: z.enum(DOC_CLASSES).default('general'),
          siteId: uuid.nullable().optional(),
          ownerId: uuid.nullable().optional(),
          reviewerId: uuid.nullable().optional(),
          dueOn: isoDate.nullable().optional(),
        }),
      },
    },
    async (req, reply) => {
      const actor = actorOf(req);
      const row = await db.transaction(async (tx) => {
        const deal = await loadDealFor(tx, actor, req.params.id);
        requireOnDeal(actor, deal, 'diligence.manage');
        const [{ max }] = (await tx.select({ max: sql<number>`coalesce(max(${diligenceItems.sort}), 0)::int` }).from(diligenceItems).where(eq(diligenceItems.dealId, deal.id))) as [{ max: number }];
        const [i] = await tx
          .insert(diligenceItems)
          .values({ ...req.body, dealId: deal.id, ownerId: req.body.ownerId ?? deal.ownerId, sort: max + 1 } as typeof diligenceItems.$inferInsert)
          .returning();
        await bumpDeal(tx, deal.id, actor.userId);
        await logActivity(tx, deal.id, actor, 'system', `Added diligence item "${req.body.title}"`, { msg: 'itemAdded', params: { title: req.body.title } });
        await audit(tx, actor, { action: 'diligence.created', entityType: 'diligence_item', entityId: i!.id, dealId: deal.id });
        if (i!.reviewerId) await notifyReviewer(tx, i!.reviewerId, deal, i!.title, i!.id);
        return i;
      });
      reply.code(201);
      return row;
    },
  );

  async function notifyReviewer(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], reviewerId: string, deal: { id: string; name: string }, title: string, itemId: string) {
    await notify(tx, reviewerId, { kind: 'diligence_review', title: `Review "${title}"`, body: deal.name, link: `/hq/deals/${deal.id}?tab=diligence`, eventKey: `dreview:${itemId}:${reviewerId}`, params: { title } });
  }

  r.patch(
    '/api/deals/:id/diligence/:itemId',
    {
      schema: {
        params: z.object({ id: uuid, itemId: uuid }),
        body: z.object({
          lockVersion: z.number().int(),
          status: z.enum(DILIGENCE_STATUS).optional(),
          ownerId: uuid.nullable().optional(),
          reviewerId: uuid.nullable().optional(),
          dueOn: isoDate.nullable().optional(),
          decision: optText(2000),
        }),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      return db.transaction(async (tx) => {
        const deal = await loadDealFor(tx, actor, req.params.id);
        const [item] = await tx
          .select()
          .from(diligenceItems)
          .where(and(eq(diligenceItems.id, req.params.itemId), eq(diligenceItems.dealId, deal.id)))
          .for('update');
        if (!item) throw notFound();
        assertLockVersion(item.lockVersion, req.body.lockVersion);
        const { lockVersion: _lv, status, ...rest } = req.body;
        const managing = Object.keys(rest).some((k) => k !== 'decision');
        if (managing) requireOnDeal(actor, deal, 'diligence.manage');
        const set: Partial<typeof diligenceItems.$inferInsert> = { ...rest, updatedAt: new Date(), lockVersion: item.lockVersion + 1 };
        if (status && status !== item.status) {
          if (status === 'waived') throw blocked('Use "Waive" and record the reason');
          if (status === 'accepted' || status === 'rejected') {
            // Decisions belong to the named reviewer, or to an HQ approver.
            const isReviewer = item.reviewerId === actor.userId && canOnDeal(actor, deal, 'diligence.review');
            if (!isReviewer && !canOnDeal(actor, deal, 'diligence.waive')) throw blocked('Only the assigned reviewer or an HQ approver can decide this item');
            if (status === 'rejected' && !req.body.decision) throw badRequest('Say why the item was rejected', { decision: 'Required when rejecting' });
            Object.assign(set, { decidedBy: actor.userId, decidedAt: new Date() });
          } else {
            requireOnDeal(actor, deal, 'diligence.manage');
          }
          set.status = status;
        }
        const [updated] = await tx.update(diligenceItems).set(set).where(eq(diligenceItems.id, item.id)).returning();
        await bumpDeal(tx, deal.id, actor.userId);
        if (status && status !== item.status) {
          await logActivity(tx, deal.id, actor, status === 'accepted' || status === 'rejected' ? 'decision' : 'system', `Diligence "${item.title}": ${item.status} → ${status}${req.body.decision ? ` (${req.body.decision})` : ''}`, { msg: req.body.decision ? 'itemStatusNote' : 'itemStatus', params: { title: item.title, fromStatus: item.status, status, note: req.body.decision ?? '' } });
        }
        await audit(tx, actor, { action: 'diligence.updated', entityType: 'diligence_item', entityId: item.id, dealId: deal.id, data: { from: item.status, to: status, fields: Object.keys(rest) } });
        if (rest.reviewerId && rest.reviewerId !== item.reviewerId) await notifyReviewer(tx, rest.reviewerId, deal, item.title, item.id);
        return updated;
      });
    },
  );

  r.post(
    '/api/deals/:id/diligence/:itemId/waive',
    { schema: { params: z.object({ id: uuid, itemId: uuid }), body: z.object({ lockVersion: z.number().int(), reason: z.string().trim().min(5).max(2000) }) } },
    async (req) => {
      const actor = actorOf(req);
      return db.transaction(async (tx) => {
        const deal = await loadDealFor(tx, actor, req.params.id);
        requireOnDeal(actor, deal, 'diligence.waive');
        const [item] = await tx
          .select()
          .from(diligenceItems)
          .where(and(eq(diligenceItems.id, req.params.itemId), eq(diligenceItems.dealId, deal.id)))
          .for('update');
        if (!item) throw notFound();
        assertLockVersion(item.lockVersion, req.body.lockVersion);
        // The deal policy (checklist item) decides whether a waiver is allowed at all.
        if (!item.waivable) throw blocked('The deal policy does not allow this item to be waived');
        if (item.status === 'accepted' || item.status === 'waived') throw blocked('This item is already complete');
        const [updated] = await tx
          .update(diligenceItems)
          .set({ status: 'waived', waiverReason: req.body.reason, decidedBy: actor.userId, decidedAt: new Date(), updatedAt: new Date(), lockVersion: item.lockVersion + 1 })
          .where(eq(diligenceItems.id, item.id))
          .returning();
        await bumpDeal(tx, deal.id, actor.userId);
        await logActivity(tx, deal.id, actor, 'decision', `Waived "${item.title}": ${req.body.reason}`, { msg: 'itemWaived', params: { title: item.title, reason: req.body.reason } });
        await audit(tx, actor, { action: 'diligence.waived', entityType: 'diligence_item', entityId: item.id, dealId: deal.id, data: { reason: req.body.reason } });
        return updated;
      });
    },
  );

  // --- Documents: upload and permission-checked download --------------------------------

  r.post('/api/deals/:id/documents', { schema: { params: z.object({ id: uuid }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const part = await req.file();
    if (!part) throw badRequest('Choose a file to upload');
    const buffer = await part.toBuffer();
    const fieldVal = (name: string) => {
      const f = part.fields[name] as { value?: unknown } | undefined;
      return typeof f?.value === 'string' && f.value.length ? f.value : undefined;
    };
    const meta = z
      .object({
        title: z.string().trim().min(1).max(200).optional(),
        kind: z.enum(['diligence', 'signed_agreement', 'authority', 'other']).default('other'),
        docClass: z.enum(DOC_CLASSES).default('general'),
        diligenceItemId: uuid.optional(),
        offerVersionId: uuid.optional(),
      })
      .parse({
        title: fieldVal('title'),
        kind: fieldVal('kind'),
        docClass: fieldVal('docClass'),
        diligenceItemId: fieldVal('diligenceItemId'),
        offerVersionId: fieldVal('offerVersionId'),
      });

    const ext = (part.filename.split('.').pop() ?? '').toLowerCase();
    const rule = ALLOWED[ext];
    if (!rule || !rule.magic(buffer)) throw badRequest('Upload a PDF, image (PNG or JPEG), Word (.docx) or Excel (.xlsx) file');
    if (buffer.length === 0) throw badRequest('The file is empty');
    if (scanBuffer(buffer) === 'infected') throw new AppError(422, 'infected', 'This file failed the malware scan and was not stored');

    const doc = await db.transaction(async (tx) => {
      const deal = await loadDealFor(tx, actor, req.params.id);
      requireOnDeal(actor, deal, 'deal.document_upload');
      const vis = dealVisibility(actor, deal);
      let docClass = meta.docClass;
      let item: typeof diligenceItems.$inferSelect | undefined;
      if (meta.diligenceItemId) {
        [item] = await tx.select().from(diligenceItems).where(and(eq(diligenceItems.id, meta.diligenceItemId), eq(diligenceItems.dealId, deal.id)));
        if (!item) throw notFound('Diligence item not found');
        docClass = item.docClass as typeof docClass;
      }
      if (meta.kind === 'signed_agreement') {
        docClass = 'legal';
        if (!meta.offerVersionId) throw badRequest('Choose the agreement version this signed copy belongs to');
        const [v] = await tx.select().from(offerVersions).where(and(eq(offerVersions.id, meta.offerVersionId), eq(offerVersions.dealId, deal.id)));
        if (!v || v.kind !== 'final_agreement') throw badRequest('The signed copy must belong to a final agreement version');
        if (v.status !== 'approved' && v.status !== 'issued') throw blocked('Only the approved version can be signed');
      }
      if (!vis.docClasses.has(docClass)) throw blocked('You cannot add documents to this restricted section');
      // A new upload for the same diligence item becomes the next version of its file.
      let version = 1;
      let supersedesId: string | null = null;
      if (item) {
        const [prev] = await tx.select().from(documents).where(eq(documents.diligenceItemId, item.id)).orderBy(desc(documents.version)).limit(1);
        if (prev) {
          version = prev.version + 1;
          supersedesId = prev.id;
        }
      }
      const [d] = await tx
        .insert(documents)
        .values({
          dealId: deal.id,
          diligenceItemId: item?.id ?? null,
          offerVersionId: meta.offerVersionId ?? null,
          kind: meta.kind,
          title: meta.title ?? item?.title ?? part.filename,
          filename: part.filename.slice(0, 200),
          mime: rule.mime,
          sizeBytes: buffer.length,
          sha256: sha256(buffer),
          docClass,
          version,
          supersedesId,
          scanStatus: 'clean',
          uploadedBy: actor.userId,
        })
        .returning();
      await tx.insert(documentBlobs).values({ documentId: d!.id, content: buffer });
      if (item && item.status === 'requested') {
        await tx.update(diligenceItems).set({ status: 'received', updatedAt: new Date(), lockVersion: item.lockVersion + 1 }).where(eq(diligenceItems.id, item.id));
        if (item.reviewerId) await notifyReviewer(tx, item.reviewerId, deal, item.title, item.id);
      }
      await bumpDeal(tx, deal.id, actor.userId);
      await logActivity(tx, deal.id, actor, 'system', `Uploaded "${d!.title}"${version > 1 ? ` (version ${version})` : ''}`, { msg: version > 1 ? 'uploadedVersion' : 'uploaded', params: { title: d!.title, version } });
      await audit(tx, actor, { action: 'document.uploaded', entityType: 'document', entityId: d!.id, dealId: deal.id, data: { kind: meta.kind, docClass, version } });
      return d!;
    });
    reply.code(201);
    return doc;
  });

  r.get('/api/documents/:id', { schema: { params: z.object({ id: uuid }), querystring: z.object({ inline: z.coerce.boolean().optional() }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const [doc] = await db.select().from(documents).where(eq(documents.id, req.params.id));
    if (!doc || !doc.dealId) throw notFound();
    const deal = await loadDealFor(db, actor, doc.dealId);
    const vis = dealVisibility(actor, deal);
    if (!vis.docClasses.has(doc.docClass as never)) throw notFound();
    if (doc.kind === 'offer_pdf' && !vis.terms) throw notFound();
    const [blob] = await db.select().from(documentBlobs).where(eq(documentBlobs.documentId, doc.id));
    if (!blob) throw notFound();
    await db.transaction((tx) => audit(tx, actor, { action: 'document.downloaded', entityType: 'document', entityId: doc.id, dealId: deal.id }));
    const disposition = req.query.inline && (doc.mime === 'application/pdf' || doc.mime.startsWith('image/')) ? 'inline' : 'attachment';
    reply
      .header('content-type', doc.mime)
      .header('content-disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(doc.filename)}`)
      .header('cache-control', 'private, no-store')
      .header('x-content-type-options', 'nosniff');
    return reply.send(blob.content);
  });

  // --- Signing (brief section 2 "Signed"; pilot: upload of the executed agreement) ----

  r.post(
    '/api/deals/:id/sign',
    {
      schema: {
        params: z.object({ id: uuid }),
        body: z.object({
          lockVersion: z.number().int(),
          offerVersionId: uuid,
          signedOn: isoDate,
          signatories: z
            .array(
              z.object({
                partyId: uuid.nullable().optional(),
                name: z.string().trim().min(2).max(160),
                capacity: z.string().trim().min(2).max(160),
                side: z.enum(['seller', 'otofarma']),
                signedOn: isoDate,
                authorityDocumentId: uuid.nullable().optional(),
              }),
            )
            .min(1)
            .max(30),
          conditions: z
            .array(z.object({ description: z.string().trim().min(3).max(500), ownerId: uuid, dueOn: isoDate.nullable().optional(), mandatory: z.boolean().default(true) }))
            .max(50)
            .default([]),
        }),
      },
    },
    async (req, reply) => {
      const actor = actorOf(req);
      const res = await runIdempotent(db, actor, `sign:${req.params.id}`, idempotencyKey(req), async (tx) => {
        const deal = await loadDealFor(tx, actor, req.params.id, { forUpdate: true });
        requireOnDeal(actor, deal, 'deal.sign');
        assertLockVersion(deal.lockVersion, req.body.lockVersion);
        if (deal.stage !== 'final_agreement') throw blocked('Signing is recorded from the Final agreement stage');
        await tx.delete(agreementSignatories).where(and(eq(agreementSignatories.dealId, deal.id), eq(agreementSignatories.offerVersionId, req.body.offerVersionId)));
        await tx.insert(agreementSignatories).values(
          req.body.signatories.map((s) => ({ ...s, partyId: s.partyId ?? null, authorityDocumentId: s.authorityDocumentId ?? null, dealId: deal.id, offerVersionId: req.body.offerVersionId, recordedBy: actor.userId })),
        );
        const unmet = unmetToSign(await gateBundle(tx, deal), req.body.offerVersionId);
        if (unmet.length) throw blocked('The signing record is not complete yet', { unmet });
        if (req.body.conditions.length) {
          await tx.insert(dealConditions).values(req.body.conditions.map((c) => ({ ...c, dueOn: c.dueOn ?? null, dealId: deal.id })));
        }
        await tx.update(offerVersions).set({ status: 'issued', issuedAt: new Date(), issuedBy: actor.userId, updatedAt: new Date() }).where(eq(offerVersions.id, req.body.offerVersionId));
        // Signing moves Miko's status forward to "agreement approved" (never back).
        const status = (WORKING_STATUSES as readonly string[]).includes(deal.status) ? laterStatus(deal.status as DealStatus, 'agreement_approved') : deal.status;
        const updated = await bumpDeal(tx, deal.id, actor.userId, { stage: 'signed', signedOn: req.body.signedOn, ...(status !== deal.status ? { status, statusChangedAt: new Date() } : {}) });
        await logActivity(tx, deal.id, actor, 'stage_change', `Agreement signed on ${req.body.signedOn}`, { from: 'final_agreement', to: 'signed', conditions: req.body.conditions.length, msg: 'signed', params: { date: req.body.signedOn } });
        await audit(tx, actor, { action: 'deal.signed', entityType: 'deal', entityId: deal.id, dealId: deal.id, data: { offerVersionId: req.body.offerVersionId, signatories: req.body.signatories.length } });
        for (const c of req.body.conditions) {
          await notify(tx, c.ownerId, { kind: 'condition', title: `Closing condition: ${c.description}`, body: deal.name, link: `/hq/deals/${deal.id}`, eventKey: `cond:${deal.id}:${sha256(c.description).slice(0, 12)}`, params: { condition: c.description } });
        }
        return { status: 200, body: updated };
      });
      reply.code(res.status);
      return res.body;
    },
  );

  void config;
}
