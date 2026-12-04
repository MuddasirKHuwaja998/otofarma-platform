import {
  INTAKE_BEST_TIME,
  INTAKE_BUSINESS_TYPES,
  INTAKE_INTERESTS,
  INTAKE_PREMISES,
  INTAKE_ROLES,
  INTAKE_SHOPS,
  INTAKE_STAFF,
  INTAKE_TIMING,
  INTAKE_YEARS,
  PREMISES_TO_USE_RIGHTS,
  PROVINCE_REGION,
  isValidPartitaIva,
  regionForProvince,
} from '@oto/shared';
import { and, desc, eq } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import { dealParties, deals, dealSites, docTemplates, intakeLinks, intakeSubmissions, regions, users } from '../../db/schema.js';
import { requireGlobalPermission } from '../../lib/access.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { addDays, audit, notify, sha256, todayIn } from '../../lib/platform.js';
import { logActivity, usersWithDealPermission } from '../deals/routes.js';
import { findDuplicates, loadDealFor, nextDealNumber } from '../deals/service.js';
import { avatarUrls } from '../people/avatars.js';
import { completeInvite, publicInviteForm } from './invites.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined);

/** What the public form sends. Codes, not labels: the web app shows them in the visitor's language. */
export const IntakeBody = z.object({
  link: z.string().trim().max(60).optional(),
  /** A personal invitation token (from an emailed link) instead of a form link. */
  invite: z.string().trim().max(80).optional(),
  shop: z.object({
    name: text(160),
    businessType: z.enum(INTAKE_BUSINESS_TYPES),
    vatNumber: optional(16),
    yearsOpen: z.enum(INTAKE_YEARS).optional(),
    staff: z.enum(INTAKE_STAFF).optional(),
    shops: z.enum(INTAKE_SHOPS).optional(),
    floorArea: z.number().int().min(5).max(20000).optional(),
    premises: z.enum(INTAKE_PREMISES).optional(),
  }),
  location: z.object({
    address: text(200),
    postcode: z
      .string()
      .trim()
      .regex(/^\d{5}$/)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    town: text(80),
    province: z
      .string()
      .trim()
      .toUpperCase()
      .refine((p) => p in PROVINCE_REGION, 'Unknown province'),
  }),
  contact: z.object({
    firstName: text(80),
    lastName: text(80),
    role: z.enum(INTAKE_ROLES),
    phone: z
      .string()
      .trim()
      .min(6)
      .max(30)
      .refine((p) => /^[+\d][\d\s./-]{5,}$/.test(p) && (p.match(/\d/g)?.length ?? 0) >= 6, 'Invalid phone'),
    email: z.string().trim().toLowerCase().email().max(160),
    bestTime: z.enum(INTAKE_BEST_TIME).optional(),
  }),
  interest: z.object({
    options: z.array(z.enum(INTAKE_INTERESTS)).min(1).max(4),
    timing: z.enum(INTAKE_TIMING),
    message: optional(2000),
  }),
  consent: z.literal(true),
  privacyVersion: z.number().int().min(1),
  // Spam guards: a field people never see, and the time spent on the form.
  website: z.string().max(200).optional(),
  elapsedMs: z.number().int().min(0),
  locale: z.enum(['it', 'en']).default('it'),
});
export type IntakeInput = z.infer<typeof IntakeBody>;

const MIN_FILL_MS = 4000;

export async function currentPrivacy(db: Tx) {
  const [p] = await db.select().from(docTemplates).where(and(eq(docTemplates.kind, 'privacy_form'), eq(docTemplates.active, true)));
  return p ? { body: p.body, version: p.version } : null;
}

/** The link a visitor used: a named one, or the general form when none is given. */
async function resolveLink(db: Tx, slug: string | undefined) {
  const cond = slug ? eq(intakeLinks.slug, slug.toLowerCase()) : eq(intakeLinks.isDefault, true);
  const [link] = await db.select().from(intakeLinks).where(and(cond, eq(intakeLinks.active, true)));
  return link ?? null;
}

/** Short, readable address part from a label: "Miko Rossi" → "miko-rossi". */
export function slugify(label: string): string {
  return (
    label
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'modulo'
  );
}

/** Creates the general form link once (used by the demo data and the first start of a real installation). */
export async function ensureDefaultIntakeLink(db: Tx) {
  const [existing] = await db.select().from(intakeLinks).where(eq(intakeLinks.isDefault, true));
  if (!existing) await db.insert(intakeLinks).values({ slug: 'otofarma', label: 'Otofarma', isDefault: true });
}

/** Records a submission as a new prospect deal. Exported so tests and the demo data can use it. */
export interface IntakeOrigin {
  /** Who owns the new deal (the person who sent a personal invitation); otherwise the link's owner. */
  ownerId?: string | null;
  leadSource?: string;
  referrer?: string | null;
  /** Wording for the deal history and the notification. */
  via?: 'form' | 'invite';
}

export async function createDealFromIntake(
  tx: Tx,
  input: IntakeInput,
  link: typeof intakeLinks.$inferSelect | null,
  meta: { ip?: string; userAgent?: string; timeZone: string },
  origin: IntakeOrigin = {},
) {
  const regionName = regionForProvince(input.location.province);
  const [region] = regionName ? await tx.select({ id: regions.id }).from(regions).where(eq(regions.name, regionName)) : [];
  const vat = input.shop.vatNumber?.replace(/\s+/g, '').replace(/^IT/i, '');
  const contactName = `${input.contact.firstName} ${input.contact.lastName}`;
  const site = { addressLine: input.location.address, city: input.location.town };
  const duplicates = await findDuplicates(tx, { name: input.shop.name, town: input.location.town, vatNumber: vat ?? null, addresses: [site] });
  const number = await nextDealNumber(tx, new Date().getFullYear());
  const ownerId = origin.ownerId !== undefined ? origin.ownerId : (link?.ownerId ?? null);
  const viaInvite = origin.via === 'invite';

  const [deal] = await tx
    .insert(deals)
    .values({
      number,
      name: input.shop.name,
      businessType: input.shop.businessType,
      town: input.location.town,
      province: input.location.province,
      regionId: region?.id ?? null,
      vatNumber: vat ?? null,
      leadSource: origin.leadSource ?? 'Modulo clienti',
      referrer: origin.referrer !== undefined ? origin.referrer : link && !link.isDefault ? link.label : null,
      ownerId,
      nextActionText: viaInvite ? `Preparare l'offerta per ${contactName} (modulo compilato)` : `Ricontattare ${contactName} (richiesta dal modulo clienti)`,
      nextActionDue: new Date(`${addDays(todayIn(meta.timeZone), 1)}T09:00:00Z`),
      nextActionOwnerId: ownerId,
      duplicateReview: duplicates.length ? 'pending' : 'none',
      duplicateOfId: duplicates[0]?.id ?? null,
      createdBy: ownerId,
      updatedBy: ownerId,
    })
    .returning();
  const d = deal!;

  await tx.insert(dealParties).values({
    dealId: d.id,
    role: 'owner_contact',
    kind: 'person',
    name: contactName,
    capacity: input.contact.role === 'owner' ? 'Titolare' : input.contact.role === 'partner' ? 'Socio' : input.contact.role === 'manager' ? 'Responsabile' : null,
    phone: input.contact.phone,
    email: input.contact.email,
    createdBy: ownerId,
  });
  await tx.insert(dealSites).values({
    dealId: d.id,
    label: input.shop.name,
    addressLine: input.location.address,
    city: input.location.town,
    province: input.location.province,
    postcode: input.location.postcode ?? null,
    useRights: input.shop.premises ? PREMISES_TO_USE_RIGHTS[input.shop.premises] : null,
    floorAreaM2: input.shop.floorArea ?? null,
  });

  const { website: _w, elapsedMs: _e, consent: _c, invite: _i, ...payload } = input;
  await tx.insert(intakeSubmissions).values({
    linkId: link?.id ?? null,
    dealId: d.id,
    payload,
    consentAt: new Date(),
    privacyVersion: input.privacyVersion,
    ipHash: meta.ip ? sha256(meta.ip).slice(0, 32) : null,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
  });

  await logActivity(
    tx,
    d.id,
    null,
    'system',
    viaInvite ? `Form completed from a personal invitation (${contactName})` : `Request received from the client form (${contactName})`,
    { msg: viaInvite ? 'inviteCompleted' : 'intakeReceived', params: { name: contactName } },
  );
  if (duplicates.length) {
    await logActivity(tx, d.id, null, 'system', `Possible duplicate of ${duplicates.map((x) => x.number).join(', ')}`, { duplicates, msg: 'possibleDuplicate', params: { numbers: duplicates.map((x) => x.number).join(', ') } });
  }

  // The link's owner hears about it; for the general form, everyone who can take on new deals there.
  const recipients = ownerId ? [ownerId] : await usersWithDealPermission(tx, d, 'deal.create');
  for (const uid of recipients) {
    await notify(tx, uid, {
      kind: viaInvite ? 'invite_completed' : 'intake',
      title: viaInvite ? `${contactName} filled in the form: ${d.name}` : `New request from the client form: ${d.name}`,
      body: `${contactName} · ${d.town}`,
      link: `/hq/deals/${d.id}`,
      eventKey: `intake:${d.id}`,
      params: { deal: d.name, name: contactName, town: d.town },
    });
  }
  await audit(tx, null, { action: 'intake.submitted', entityType: 'deal', entityId: d.id, dealId: d.id, summary: `${d.number} ${d.name}`, ip: meta.ip ?? null, data: { link: link?.slug ?? null, via: origin.via ?? 'form', duplicates: duplicates.length } });
  return { deal: d, duplicates };
}

export function registerIntakeRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  // --- Public: what the form page needs to show ------------------------------------------------
  r.get('/api/public/form', { schema: { querystring: z.object({ link: z.string().max(60).optional(), invite: z.string().max(80).optional() }) } }, async (req) => {
    if (req.query.invite) return publicInviteForm(db, req.query.invite);
    const link = await resolveLink(db, req.query.link);
    if (!link) throw notFound('This form link is not active');
    const privacy = await currentPrivacy(db);
    if (!privacy) throw notFound('The form is not available');
    let contact: { name: string; avatarUrl: string | null } | null = null;
    if (link.ownerId) {
      const [owner] = await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, link.ownerId), eq(users.status, 'active')));
      if (owner) contact = { name: owner.name, avatarUrl: (await avatarUrls(db, [owner.id])).get(owner.id) ?? null };
    }
    return { link: link.isDefault ? null : link.slug, contact, privacy };
  });

  // --- Public: receive a submission --------------------------------------------------------------
  r.post(
    '/api/public/form',
    // A shop owner sends one form; a few retries are fine, a flood is not.
    { schema: { body: IntakeBody }, config: { rateLimit: { max: config.NODE_ENV === 'test' ? 1000 : 8, timeWindow: '1 hour' } } },
    async (req, reply) => {
      const b = req.body;
      // Bots fill the hidden field or send in a blink: accept quietly, store nothing.
      if (b.website || b.elapsedMs < MIN_FILL_MS) return reply.code(201).send({ ok: true });
      if (b.shop.vatNumber && !isValidPartitaIva(b.shop.vatNumber)) throw badRequest('Check the VAT number', { 'shop.vatNumber': 'invalid' });
      const privacy = await currentPrivacy(db);
      if (!privacy) throw notFound('The form is not available');
      if (b.privacyVersion !== privacy.version) throw conflict('The privacy notice has been updated. Please reload the page.');
      const meta = { ip: req.ip, userAgent: req.headers['user-agent'], timeZone: config.TIME_ZONE };
      if (b.invite) {
        await db.transaction((tx) => completeInvite(tx, b.invite!, b, meta));
        return reply.code(201).send({ ok: true });
      }
      const link = await resolveLink(db, b.link);
      if (!link) throw notFound('This form link is not active');
      await db.transaction((tx) => createDealFromIntake(tx, b, link, meta));
      return reply.code(201).send({ ok: true });
    },
  );

  // --- Administration: form links ---------------------------------------------------------------
  const linkUrl = (slug: string, isDefault: boolean) => `${config.APP_URL.replace(/\/$/, '')}/modulo${isDefault ? '' : `/${slug}`}`;

  r.get('/api/admin/intake-links', async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'settings.manage');
    const rows = await db
      .select({ link: intakeLinks, ownerName: users.name })
      .from(intakeLinks)
      .leftJoin(users, eq(users.id, intakeLinks.ownerId))
      .orderBy(desc(intakeLinks.isDefault), intakeLinks.label);
    const counts = await db.select({ linkId: intakeSubmissions.linkId }).from(intakeSubmissions);
    return Promise.all(
      rows.map(async ({ link, ownerName }) => {
        const url = linkUrl(link.slug, link.isDefault);
        return {
          ...link,
          ownerName,
          url,
          submissions: counts.filter((c) => c.linkId === link.id).length,
          qr: await QRCode.toDataURL(url, { margin: 1, width: 320, color: { dark: '#0b3d1f', light: '#ffffff' } }),
        };
      }),
    );
  });

  r.post(
    '/api/admin/intake-links',
    { schema: { body: z.object({ label: z.string().trim().min(2).max(80), ownerId: z.string().uuid().nullable().optional(), slug: z.string().trim().max(40).optional() }) } },
    async (req, reply) => {
      const actor = actorOf(req);
      requireGlobalPermission(actor, 'settings.manage');
      const base = slugify(req.body.slug || req.body.label);
      const row = await db.transaction(async (tx) => {
        let slug = base;
        for (let i = 2; (await tx.select({ id: intakeLinks.id }).from(intakeLinks).where(eq(intakeLinks.slug, slug))).length; i++) slug = `${base}-${i}`;
        if (req.body.ownerId) {
          const [u] = await tx.select({ id: users.id }).from(users).where(eq(users.id, req.body.ownerId));
          if (!u) throw badRequest('Choose a person', { ownerId: 'unknown' });
        }
        const [l] = await tx.insert(intakeLinks).values({ slug, label: req.body.label, ownerId: req.body.ownerId ?? null, createdBy: actor.userId }).returning();
        await audit(tx, actor, { action: 'intake_link.created', entityType: 'intake_link', entityId: l!.id, summary: l!.label });
        return l!;
      });
      return reply.code(201).send(row);
    },
  );

  r.patch(
    '/api/admin/intake-links/:id',
    { schema: { params: z.object({ id: z.string().uuid() }), body: z.object({ active: z.boolean().optional(), label: z.string().trim().min(2).max(80).optional(), ownerId: z.string().uuid().nullable().optional() }) } },
    async (req) => {
      const actor = actorOf(req);
      requireGlobalPermission(actor, 'settings.manage');
      return db.transaction(async (tx) => {
        const [l] = await tx.select().from(intakeLinks).where(eq(intakeLinks.id, req.params.id));
        if (!l) throw notFound();
        if (l.isDefault && req.body.ownerId) throw badRequest('The general form is not tied to one person');
        const [u] = await tx.update(intakeLinks).set(req.body).where(eq(intakeLinks.id, l.id)).returning();
        await audit(tx, actor, { action: 'intake_link.updated', entityType: 'intake_link', entityId: l.id, data: req.body });
        return u;
      });
    },
  );

  // Signed-in people see their own personal form link (to send to the shops they meet).
  r.get('/api/me/intake-link', async (req) => {
    const actor = actorOf(req);
    const [l] = await db.select().from(intakeLinks).where(and(eq(intakeLinks.ownerId, actor.userId), eq(intakeLinks.active, true)));
    if (!l) return { link: null };
    const url = linkUrl(l.slug, false);
    return { link: { label: l.label, url, qr: await QRCode.toDataURL(url, { margin: 1, width: 320, color: { dark: '#0b3d1f', light: '#ffffff' } }) } };
  });

  // The client's answers on the deal page.
  r.get('/api/deals/:id/intake', { schema: { params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const deal = await loadDealFor(db, actorOf(req), req.params.id);
    const [s] = await db.select().from(intakeSubmissions).where(eq(intakeSubmissions.dealId, deal.id)).orderBy(desc(intakeSubmissions.createdAt)).limit(1);
    return { submission: s ? { payload: s.payload, createdAt: s.createdAt, privacyVersion: s.privacyVersion } : null };
  });
}

