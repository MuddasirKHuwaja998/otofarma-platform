import {
  HQ_ROLES,
  INTAKE_BEST_TIME,
  INTAKE_BUSINESS_TYPES,
  INTAKE_INTERESTS,
  INTAKE_PREMISES,
  INTAKE_ROLES,
  INTAKE_SHOPS,
  INTAKE_SPACE,
  INTAKE_SPACE_TYPES,
  INTAKE_STAFF,
  INTAKE_TIMING,
  INTAKE_YEARS,
  PREMISES_TO_USE_RIGHTS,
  PROVINCE_REGION,
  isValidCodiceFiscale,
  isValidPartitaIva,
  regionForProvince,
} from '@oto/shared';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import { assignments, dealParties, deals, dealSites, docTemplates, intakeLinks, intakeSubmissions, regions, users } from '../../db/schema.js';
import { requireGlobalPermission } from '../../lib/access.js';
import { badRequest, notFound } from '../../lib/errors.js';
import type { Mailer } from '../../lib/mailer.js';
import { addDays, audit, notify, sha256, todayIn } from '../../lib/platform.js';
import { logActivity, usersWithDealPermission } from '../deals/routes.js';
import { findDuplicates, loadDealFor, nextDealNumber } from '../deals/service.js';
import { avatarUrls } from '../people/avatars.js';
import { registrationTeamEmail, registrationThanksEmail } from './emails.js';
import { completeInvite, publicInviteForm } from './invites.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined);

/** Optional, but checked when filled in: an email address. */
const optEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(160)
  .optional()
  .transform((v) => v || undefined)
  .refine((v) => !v || z.email().safeParse(v).success, 'Invalid email');
/** Optional, but checked when filled in: a phone number with at least six digits. */
const optPhone = z
  .string()
  .trim()
  .max(30)
  .optional()
  .transform((v) => v || undefined)
  .refine((v) => !v || (/^[+\d][\d\s./-]{5,}$/.test(v) && (v.match(/\d/g)?.length ?? 0) >= 6), 'Invalid phone');
const optArea = z.number().int().min(1).max(100_000).optional();

/**
 * What the public registration form sends (Otofarma Holding brief, sections 4–7). Every field is optional: a
 * business may send the form with any part left empty. Codes, not labels: the web app shows them in the
 * visitor's language. Fields marked "older form" are still accepted from pages opened before an update.
 */
export const IntakeBody = z.object({
  link: z.string().trim().max(60).optional(),
  /** A personal invitation token (from an emailed link) instead of a form link. */
  invite: z.string().trim().max(80).optional(),
  /** Section A: the company. */
  shop: z
    .object({
      name: optional(160),
      businessType: z.enum(INTAKE_BUSINESS_TYPES).optional(),
      /** Shown when the type is "other healthcare" or "other commercial". */
      businessTypeOther: optional(120),
      ownerFirstName: optional(80),
      ownerLastName: optional(80),
      vatNumber: optional(16),
      taxCode: optional(16).transform((v) => v?.toUpperCase()),
      email: optEmail,
      phone: optPhone,
      yearsOpen: z.enum(INTAKE_YEARS).optional(),
      staff: z.enum(INTAKE_STAFF).optional(),
      shops: z.enum(INTAKE_SHOPS).optional(),
      premises: z.enum(INTAKE_PREMISES).optional(),
      floorArea: z.number().int().min(5).max(20000).optional(), // older form
    })
    .prefault({}),
  location: z
    .object({
      address: optional(200),
      postcode: z
        .string()
        .trim()
        .regex(/^\d{5}$/)
        .optional()
        .or(z.literal('').transform(() => undefined)),
      town: optional(80),
      province: z
        .string()
        .trim()
        .toUpperCase()
        .optional()
        .transform((v) => v || undefined)
        .refine((p) => !p || p in PROVINCE_REGION, 'Unknown province'),
    })
    .prefault({}),
  /** Section B: space the business could give to Otofarma Holding. */
  space: z
    .object({
      availability: z.enum(INTAKE_SPACE).optional(),
      type: z.enum(INTAKE_SPACE_TYPES).optional(),
      typeOther: optional(200),
      areaM2: optArea,
      premisesAreaM2: optArea,
    })
    .prefault({}),
  /** Section C: the person to talk to during the negotiation. */
  contact: z
    .object({
      firstName: optional(80),
      lastName: optional(80),
      phone: optPhone,
      email: optEmail,
      role: z.enum(INTAKE_ROLES).optional(), // older form
      bestTime: z.enum(INTAKE_BEST_TIME).optional(),
    })
    .prefault({}),
  /** Optional questions at the end. */
  interest: z
    .object({
      options: z.array(z.enum(INTAKE_INTERESTS)).max(4).default([]),
      timing: z.enum(INTAKE_TIMING).optional(),
      message: optional(2000),
    })
    .prefault({}),
  /** The privacy notice is shown before sending; a consent tick is not asked for at the moment. */
  consent: z.boolean().optional(),
  privacyVersion: z.number().int().min(1).optional(),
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

const personName = (first?: string, last?: string) => [first, last].filter(Boolean).join(' ') || undefined;

/** Everything needed to send the emails once the registration is saved (emails go out after the transaction). */
export interface RegistrationMail {
  submissionId: string;
  dealId: string;
  reference: string;
  name: string;
  locale: string;
  via: 'form' | 'invite';
  input: IntakeInput;
  /** Who gets the thank-you email: the contact person, otherwise the company address. */
  thanksTo: { email: string; name?: string } | null;
  /** Replies to the thank-you email reach the person who owns the registration, when there is one. */
  replyTo: { email: string; name: string } | null;
  /** People who asked to be told about every registration (Settings → Client form). */
  team: { id: string; name: string; email: string }[];
}

export async function createDealFromIntake(
  tx: Tx,
  input: IntakeInput,
  link: typeof intakeLinks.$inferSelect | null,
  meta: { ip?: string; userAgent?: string; timeZone: string },
  origin: IntakeOrigin = {},
) {
  const { shop, location, space, contact } = input;
  const province = location.province ?? null;
  const regionName = province ? regionForProvince(province) : null;
  const [region] = regionName ? await tx.select({ id: regions.id }).from(regions).where(eq(regions.name, regionName)) : [];
  const vat = shop.vatNumber?.replace(/\s+/g, '').replace(/^IT/i, '') || undefined;
  const contactName = personName(contact.firstName, contact.lastName);
  const ownerName = personName(shop.ownerFirstName, shop.ownerLastName);
  const town = location.town ?? '';
  const site = location.address || location.town ? { addressLine: location.address ?? '', city: town } : null;
  const duplicates = await findDuplicates(tx, { name: shop.name ?? '', town, vatNumber: vat ?? null, addresses: site?.addressLine && site.city ? [site] : [] });
  const number = await nextDealNumber(tx, new Date().getFullYear());
  // Every field is optional: the deal takes the best name there is, down to its own reference.
  const name = shop.name ?? ownerName ?? contactName ?? `Registrazione ${number}`;
  const who = contactName ?? ownerName ?? name;
  const ownerId = origin.ownerId !== undefined ? origin.ownerId : (link?.ownerId ?? null);
  const viaInvite = origin.via === 'invite';

  const [deal] = await tx
    .insert(deals)
    .values({
      number,
      name,
      businessType: shop.businessType ?? null,
      town,
      province,
      regionId: region?.id ?? null,
      vatNumber: vat ?? null,
      spaceAvailability: space.availability ?? null,
      spaceType: space.availability === 'dedicated' ? (space.type ?? null) : null,
      spaceAreaM2: space.availability === 'entire' ? (space.premisesAreaM2 ?? null) : space.availability === 'dedicated' ? (space.areaM2 ?? null) : null,
      leadSource: origin.leadSource ?? 'Modulo clienti',
      referrer: origin.referrer !== undefined ? origin.referrer : link && !link.isDefault ? link.label : null,
      ownerId,
      nextActionText: viaInvite ? `Preparare l'offerta per ${who} (modulo compilato)` : `Valutare la registrazione di ${name} e assegnare il referente`,
      nextActionDue: new Date(`${addDays(todayIn(meta.timeZone), 1)}T09:00:00Z`),
      nextActionOwnerId: ownerId,
      duplicateReview: duplicates.length ? 'pending' : 'none',
      duplicateOfId: duplicates[0]?.id ?? null,
      createdBy: ownerId,
      updatedBy: ownerId,
    })
    .returning();
  const d = deal!;

  // The company, its owner and the person for the negotiation, as parties of the deal.
  const parties: (typeof dealParties.$inferInsert)[] = [];
  if (shop.name || vat || shop.taxCode || shop.email || shop.phone) {
    parties.push({ dealId: d.id, role: 'selling_entity', kind: 'company', name: shop.name ?? name, vatNumber: vat ?? null, taxCode: shop.taxCode ?? null, email: shop.email ?? null, phone: shop.phone ?? null, createdBy: ownerId });
  }
  const sameAsOwner = !!ownerName && !!contactName && ownerName.toLowerCase() === contactName.toLowerCase();
  if (ownerName && !sameAsOwner) parties.push({ dealId: d.id, role: 'decision_maker', kind: 'person', name: ownerName, capacity: 'Titolare', createdBy: ownerId });
  if (contactName || contact.email || contact.phone) {
    const capacity = sameAsOwner || contact.role === 'owner' ? 'Titolare' : contact.role === 'partner' ? 'Socio' : contact.role === 'manager' ? 'Responsabile' : 'Referente per la trattativa';
    parties.push({ dealId: d.id, role: 'owner_contact', kind: 'person', name: contactName ?? who, capacity, phone: contact.phone ?? null, email: contact.email ?? null, createdBy: ownerId });
  }
  if (parties.length) await tx.insert(dealParties).values(parties);
  if (site) {
    await tx.insert(dealSites).values({
      dealId: d.id,
      label: name,
      addressLine: site.addressLine,
      city: site.city,
      province,
      postcode: location.postcode ?? null,
      useRights: shop.premises ? PREMISES_TO_USE_RIGHTS[shop.premises] : null,
      floorAreaM2: (space.availability === 'entire' ? space.premisesAreaM2 : undefined) ?? shop.floorArea ?? null,
    });
  }

  const { website: _w, elapsedMs: _e, consent: _c, invite: _i, ...payload } = input;
  const [submission] = await tx
    .insert(intakeSubmissions)
    .values({
      linkId: link?.id ?? null,
      dealId: d.id,
      payload,
      consentAt: input.consent ? new Date() : null,
      privacyVersion: input.privacyVersion ?? null,
      ipHash: meta.ip ? sha256(meta.ip).slice(0, 32) : null,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
    })
    .returning({ id: intakeSubmissions.id });

  await logActivity(
    tx,
    d.id,
    null,
    'system',
    viaInvite ? `Form completed from a personal invitation (${who})` : `Registration received from the client form (${who})`,
    { msg: viaInvite ? 'inviteCompleted' : 'intakeReceived', params: { name: who } },
  );
  if (duplicates.length) {
    await logActivity(tx, d.id, null, 'system', `Possible duplicate of ${duplicates.map((x) => x.number).join(', ')}`, { duplicates, msg: 'possibleDuplicate', params: { numbers: duplicates.map((x) => x.number).join(', ') } });
  }

  // Who hears about it: the person the registration belongs to, plus everyone who asked to be told about every
  // registration. When there is nobody, everyone who can take on new deals there.
  const team = await tx
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(and(eq(users.notifyRegistrations, true), eq(users.status, 'active')));
  const base = ownerId ? [ownerId] : team.length ? [] : await usersWithDealPermission(tx, d, 'deal.create');
  for (const uid of new Set([...base, ...team.map((u) => u.id)])) {
    await notify(tx, uid, {
      kind: viaInvite ? 'invite_completed' : 'intake',
      title: viaInvite ? `${who} filled in the form: ${d.name}` : `New registration: ${d.name}`,
      body: [who, d.town].filter(Boolean).join(' · '),
      link: `/hq/deals/${d.id}`,
      eventKey: `intake:${d.id}`,
      params: { deal: d.name, name: who, town: d.town },
    });
  }
  await audit(tx, null, { action: 'intake.submitted', entityType: 'deal', entityId: d.id, dealId: d.id, summary: `${d.number} ${d.name}`, ip: meta.ip ?? null, data: { link: link?.slug ?? null, via: origin.via ?? 'form', duplicates: duplicates.length } });

  const [owner] = ownerId ? await tx.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, ownerId)) : [];
  const thanksEmail = contact.email ?? shop.email;
  const mail: RegistrationMail = {
    submissionId: submission!.id,
    dealId: d.id,
    reference: d.number,
    name: d.name,
    locale: input.locale,
    via: viaInvite ? 'invite' : 'form',
    input,
    thanksTo: thanksEmail ? { email: thanksEmail, name: contact.email ? contactName : (ownerName ?? contactName) } : null,
    replyTo: owner ? { email: owner.email, name: owner.name } : null,
    team,
  };
  return { deal: d, duplicates, mail };
}

/**
 * After a registration is saved: the thank-you email to the business (when it left an address) and a short email
 * to the people who follow every registration. A failure is recorded and never undoes the registration.
 */
export async function sendRegistrationEmails(db: Tx, mailer: Mailer, appUrl: string, m: RegistrationMail) {
  const base = appUrl.replace(/\/$/, '');
  const { shop, contact } = m.input;
  const greet = contact.email ? { first: contact.firstName, last: contact.lastName } : { first: shop.ownerFirstName ?? contact.firstName, last: shop.ownerLastName ?? contact.lastName };
  let confirmation: { status: string; to: string | null } = { status: 'no_address', to: null };
  try {
    if (m.thanksTo) {
      const mail = registrationThanksEmail({ locale: m.locale, firstName: greet.first, lastName: greet.last, company: shop.name, reference: m.reference, appUrl: base });
      const res = await mailer.send({ to: m.thanksTo, ...mail, fromName: 'Otofarma Holding', replyTo: m.replyTo ?? undefined, tag: 'registration-thanks' });
      confirmation = { status: res.status, to: m.thanksTo.email };
      await db
        .update(intakeSubmissions)
        .set({ confirmationEmailTo: m.thanksTo.email, confirmationEmailStatus: res.status, confirmationEmailError: res.status === 'failed' ? res.error : null })
        .where(eq(intakeSubmissions.id, m.submissionId));
    } else {
      await db.update(intakeSubmissions).set({ confirmationEmailStatus: 'no_address' }).where(eq(intakeSubmissions.id, m.submissionId));
    }
    for (const person of m.team) {
      const mail = registrationTeamEmail({
        recipientName: person.name,
        reference: m.reference,
        name: m.name,
        businessType: shop.businessType,
        businessTypeOther: shop.businessTypeOther,
        town: m.input.location.town,
        province: m.input.location.province,
        contactName: personName(contact.firstName, contact.lastName) ?? personName(shop.ownerFirstName, shop.ownerLastName),
        phone: contact.phone ?? shop.phone,
        email: contact.email ?? shop.email,
        space: m.input.space,
        via: m.via,
        url: `${base}/hq/deals/${m.dealId}`,
        appUrl: base,
      });
      await mailer.send({ to: { email: person.email, name: person.name }, ...mail, fromName: 'Otofarma Holding', tag: 'registration-team' });
    }
  } catch (err) {
    // The registration is safe; only an email could not go out.
    console.error('Registration emails', err);
  }
  return confirmation;
}

export function registerIntakeRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  // --- Public: what the form page needs to show ------------------------------------------------
  r.get('/api/public/form', { schema: { querystring: z.object({ link: z.string().max(60).optional(), invite: z.string().max(80).optional() }) } }, async (req) => {
    if (req.query.invite) return publicInviteForm(db, req.query.invite);
    const link = await resolveLink(db, req.query.link);
    if (!link) throw notFound('This form link is not active');
    // Shown before sending when head office has written one (Settings → Client form).
    const privacy = await currentPrivacy(db);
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
      if (b.shop.taxCode && !isValidCodiceFiscale(b.shop.taxCode) && !isValidPartitaIva(b.shop.taxCode)) throw badRequest('Check the tax code', { 'shop.taxCode': 'invalid' });
      const meta = { ip: req.ip, userAgent: req.headers['user-agent'], timeZone: config.TIME_ZONE };
      let result: Awaited<ReturnType<typeof createDealFromIntake>>;
      if (b.invite) {
        result = await db.transaction((tx) => completeInvite(tx, b.invite!, b, meta));
      } else {
        const link = await resolveLink(db, b.link);
        if (!link) throw notFound('This form link is not active');
        result = await db.transaction((tx) => createDealFromIntake(tx, b, link, meta));
      }
      const confirmation = await sendRegistrationEmails(db, ctx.mailer, config.APP_URL, result.mail);
      return reply.code(201).send({ ok: true, reference: result.deal.number, submittedAt: result.deal.createdAt, confirmationEmail: confirmation });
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

  // --- Administration: who is told about every registration ------------------------------------------
  // Head-office people (anyone with a current head-office role); the ones switched on get a notification and an email.
  async function registrationRecipients() {
    const rows = await db
      .selectDistinct({ id: users.id, name: users.name, email: users.email, on: users.notifyRegistrations })
      .from(users)
      .innerJoin(assignments, eq(assignments.userId, users.id))
      .where(
        and(
          eq(users.status, 'active'),
          inArray(assignments.role, [...HQ_ROLES]),
          isNull(assignments.revokedAt),
          or(isNull(assignments.validTo), sql`${assignments.validTo} >= current_date`),
        ),
      )
      .orderBy(users.name);
    const avatars = await avatarUrls(db, rows.map((r) => r.id));
    return { people: rows.map((r) => ({ ...r, avatarUrl: avatars.get(r.id) ?? null })) };
  }
  r.get('/api/admin/registration-recipients', async (req) => {
    requireGlobalPermission(actorOf(req), 'settings.manage');
    return registrationRecipients();
  });
  r.put('/api/admin/registration-recipients', { schema: { body: z.object({ userIds: z.array(z.string().uuid()).max(200) }) } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'settings.manage');
    const ids = [...new Set(req.body.userIds)];
    await db.transaction(async (tx) => {
      await tx.update(users).set({ notifyRegistrations: false }).where(eq(users.notifyRegistrations, true));
      if (ids.length) await tx.update(users).set({ notifyRegistrations: true }).where(inArray(users.id, ids));
      await audit(tx, actor, { action: 'settings.registration_recipients', entityType: 'settings', summary: `${ids.length} people`, data: { userIds: ids } });
    });
    return registrationRecipients();
  });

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
    return {
      submission: s
        ? {
            payload: s.payload,
            createdAt: s.createdAt,
            reference: deal.number,
            privacyVersion: s.privacyVersion,
            consentAt: s.consentAt,
            confirmationEmail: { status: s.confirmationEmailStatus, to: s.confirmationEmailTo, error: s.confirmationEmailError },
          }
        : null,
    };
  });
}

