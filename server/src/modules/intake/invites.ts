import { randomBytes } from 'node:crypto';
import { locationCode } from '@oto/shared';
import { and, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import type { Db, Tx } from '../../db/client.js';
import { deals, intakeInvites, locations, users } from '../../db/schema.js';
import { hasGlobalPermission, hasPermission, requireGlobalPermission, requirePermission, type Actor } from '../../lib/access.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { escapeHtml, type Mailer, type MailResult } from '../../lib/mailer.js';
import { audit, notify } from '../../lib/platform.js';
import { avatarUrls } from '../people/avatars.js';
import { nextSeq, regionIdForProvince } from '../supplies/service.js';
import { createDealFromIntake, currentPrivacy, type IntakeInput } from './routes.js';

/** How long a personal link stays open. Sending it again starts the period over. */
export const INVITE_DAYS = 30;
/** A link can be emailed again a few times, not without limit. */
const MAX_SENDS = 8;

type InviteRow = typeof intakeInvites.$inferSelect;
export type InviteStatus = 'completed' | 'revoked' | 'expired' | 'opened' | 'sent' | 'failed' | 'waiting';

export function inviteStatus(i: Pick<InviteRow, 'completedAt' | 'revokedAt' | 'expiresAt' | 'openedAt' | 'emailStatus'>, now = new Date()): InviteStatus {
  if (i.completedAt) return 'completed';
  if (i.revokedAt) return 'revoked';
  if (i.expiresAt < now) return 'expired';
  if (i.openedAt) return 'opened';
  if (i.emailStatus === 'sent') return 'sent';
  if (i.emailStatus === 'failed') return 'failed';
  // Created without an email (not configured yet, or "I'll send it myself"): waiting for the person to open it.
  return 'waiting';
}

const newToken = () => randomBytes(18).toString('base64url');
const addDaysTo = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);
export const inviteUrl = (appUrl: string, token: string) => `${appUrl.replace(/\/$/, '')}/modulo/invito/${token}`;

// --- Email ---------------------------------------------------------------------------------------

function formatDate(d: Date, locale: string, timeZone: string) {
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'it-IT', { day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(d);
}

/** The invitation email, in Italian (formal "Lei", as for a first business contact) or English. */
export function inviteEmail(input: {
  locale: string;
  firstName: string;
  lastName: string;
  company: string | null;
  message: string | null;
  url: string;
  expiresAt: Date;
  senderName: string;
  timeZone: string;
}) {
  const en = input.locale === 'en';
  const full = `${input.firstName} ${input.lastName}`.trim();
  const until = formatDate(input.expiresAt, input.locale, input.timeZone);
  const subject = en ? `${input.firstName}, here is your Otofarma form` : `${input.firstName}, ecco il Suo modulo Otofarma`;
  const intro =
    input.message?.trim() ||
    (en
      ? `As agreed, here is the form to tell us about ${input.company ? input.company : 'your business'}, so we can prepare a proposal made for you.`
      : `come d'accordo, Le invio il modulo per conoscere meglio ${input.company ? input.company : 'la Sua attività'} e prepararLe una proposta su misura.`);
  const lines = {
    greeting: en ? `Dear ${full},` : `Gentile ${full},`,
    effort: en ? 'It takes about 3 minutes, and your contact details are already filled in.' : 'Bastano circa 3 minuti e i Suoi dati di contatto sono già inseriti.',
    button: en ? 'Fill in the form' : 'Compila il modulo',
    personal: en ? `This link is personal and stays open until ${until}.` : `Il link è personale ed è valido fino al ${until}.`,
    reply: en ? 'If you have any question, just reply to this email.' : 'Per qualsiasi domanda può rispondere direttamente a questa email.',
    regards: en ? 'Kind regards,' : 'Cordiali saluti,',
    fallback: en ? 'If the button does not work, copy this address into your browser:' : 'Se il pulsante non funziona, copi questo indirizzo nel browser:',
    footer: en ? 'Otofarma S.p.A. · hearing solutions' : 'Otofarma S.p.A. · soluzioni per l’udito',
  };
  const e = escapeHtml;
  const paragraphs = intro
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#27302b">${e(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  const html = `<!doctype html>
<html lang="${en ? 'en' : 'it'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(subject)}</title></head>
<body style="margin:0;padding:0;background:#f2f5f3">
<div style="display:none;max-height:0;overflow:hidden">${e(lines.effort)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f2f5f3;padding:28px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<tr><td style="background:#0f3b24;padding:22px 32px">
<span style="font-size:22px;font-weight:800;letter-spacing:-0.5px;color:#ffffff">+otofarma</span>
<span style="display:block;margin-top:2px;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#a9d5b8">${en ? 'hearing solutions' : 'soluzioni per l’udito'}</span>
</td></tr>
<tr><td style="padding:32px 32px 8px">
<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#27302b">${e(lines.greeting)}</p>
${paragraphs}
<p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#27302b">${e(lines.effort)}</p>
<table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="border-radius:12px;background:#1d7a45">
<a href="${e(input.url)}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:12px">${e(lines.button)} &rarr;</a>
</td></tr></table>
<p style="margin:22px 0 0;font-size:13px;line-height:1.5;color:#5d6862">${e(lines.personal)} ${e(lines.reply)}</p>
<p style="margin:22px 0 4px;font-size:15px;line-height:1.6;color:#27302b">${e(lines.regards)}<br><strong>${e(input.senderName)}</strong><br>Otofarma S.p.A.</p>
</td></tr>
<tr><td style="padding:18px 32px 26px">
<p style="margin:0;font-size:12px;line-height:1.5;color:#7a857f">${e(lines.fallback)}<br><a href="${e(input.url)}" style="color:#1d7a45;word-break:break-all">${e(input.url)}</a></p>
</td></tr>
<tr><td style="background:#f6f8f7;padding:14px 32px;font-size:11px;color:#8a948e">${e(lines.footer)}</td></tr>
</table>
</td></tr></table>
</body></html>`;
  const text = [lines.greeting, '', intro, '', lines.effort, '', `${lines.button}: ${input.url}`, '', `${lines.personal} ${lines.reply}`, '', lines.regards, input.senderName, 'Otofarma S.p.A.'].join('\n');
  return { subject, html, text };
}

async function sendInviteEmail(tx: Tx | Db, mailer: Mailer, invite: InviteRow, cfg: { appUrl: string; timeZone: string }): Promise<MailResult> {
  const [sender] = invite.createdBy ? await tx.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, invite.createdBy)) : [];
  const mail = inviteEmail({
    locale: invite.locale,
    firstName: invite.firstName,
    lastName: invite.lastName,
    company: invite.company,
    message: invite.message,
    url: inviteUrl(cfg.appUrl, invite.token),
    expiresAt: invite.expiresAt,
    senderName: sender?.name ?? 'Otofarma',
    timeZone: cfg.timeZone,
  });
  return mailer.send({
    to: { email: invite.email, name: `${invite.firstName} ${invite.lastName}` },
    replyTo: sender ? { email: sender.email, name: sender.name } : undefined,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    tag: 'invito-modulo',
  });
}

/** Store the result of a send on the invitation. */
function emailPatch(result: MailResult, now: Date) {
  if (result.status === 'sent') return { emailStatus: 'sent', emailError: null, emailSentAt: now, sendCount: sql`${intakeInvites.sendCount} + 1` };
  if (result.status === 'failed') return { emailStatus: 'failed', emailError: result.error.slice(0, 300) };
  return { emailStatus: 'not_sent', emailError: null };
}

// --- Public side (used by the client form) -------------------------------------------------------

/** What the form page needs for a personal link. Opening it is recorded, so head office sees it was seen. */
export async function publicInviteForm(db: Db, token: string) {
  const [inv] = await db.select().from(intakeInvites).where(eq(intakeInvites.token, token));
  if (!inv || inv.revokedAt) throw notFound('This form link is not active');
  const privacy = await currentPrivacy(db);
  if (!privacy) throw notFound('The form is not available');
  const status = inviteStatus(inv);
  if (!inv.openedAt && status !== 'expired' && status !== 'completed') {
    await db.update(intakeInvites).set({ openedAt: new Date(), updatedAt: new Date() }).where(eq(intakeInvites.id, inv.id));
  }
  let contact: { name: string; avatarUrl: string | null } | null = null;
  const contactId = inv.ownerId ?? inv.createdBy;
  if (contactId) {
    const [u] = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, contactId));
    if (u) contact = { name: u.name, avatarUrl: (await avatarUrls(db, [u.id])).get(u.id) ?? null };
  }
  return {
    link: null,
    contact,
    privacy,
    invite: {
      token: inv.token,
      state: status === 'completed' ? 'completed' : status === 'expired' ? 'expired' : 'open',
      firstName: inv.firstName,
      lastName: inv.lastName,
      email: inv.email,
      phone: inv.phone,
      company: inv.company,
      locale: inv.locale,
    },
  };
}

/** A submission through a personal link: becomes a deal owned by the person who invited, and closes the link. */
export async function completeInvite(tx: Tx, token: string, input: IntakeInput, meta: { ip?: string; userAgent?: string; timeZone: string }) {
  const [inv] = await tx.select().from(intakeInvites).where(eq(intakeInvites.token, token)).for('update');
  if (!inv || inv.revokedAt) throw notFound('This form link is not active');
  if (inv.completedAt) throw new AppError(409, 'already_completed', 'This form has already been sent. Thank you!');
  if (inv.expiresAt < new Date()) throw new AppError(410, 'expired', 'This link has expired. Ask your Otofarma contact for a new one.');
  const [sender] = inv.createdBy ? await tx.select({ name: users.name }).from(users).where(eq(users.id, inv.createdBy)) : [];
  const { deal } = await createDealFromIntake(tx, input, null, meta, {
    ownerId: inv.ownerId ?? inv.createdBy,
    leadSource: 'Invito modulo',
    referrer: sender?.name ?? null,
    via: 'invite',
  });
  const now = new Date();
  // Sent from Negozi: the shop's own answers also add it to the shops, "in onboarding", linked to the deal.
  const shop = inv.target === 'shop' ? await shopFromInvite(tx, inv, input, deal.id, sender?.name ?? null) : null;
  await tx
    .update(intakeInvites)
    .set({ completedAt: now, openedAt: inv.openedAt ?? now, dealId: deal.id, locationId: shop?.id ?? null, updatedAt: now })
    .where(eq(intakeInvites.id, inv.id));
  // The person who sent the link hears about it too, when they are not the deal owner.
  if (inv.createdBy && inv.createdBy !== (inv.ownerId ?? inv.createdBy)) {
    await notify(tx, inv.createdBy, {
      kind: 'invite_completed',
      title: `${inv.firstName} ${inv.lastName} filled in the form: ${deal.name}`,
      link: `/hq/deals/${deal.id}`,
      eventKey: `invite_done:${inv.id}`,
      params: { deal: deal.name, name: `${inv.firstName} ${inv.lastName}`, town: deal.town },
    });
  }
  await audit(tx, null, { action: 'invite.completed', entityType: 'intake_invite', entityId: inv.id, dealId: deal.id, summary: `${inv.firstName} ${inv.lastName}` });
  return deal;
}

/**
 * The shop a "new shop" invitation adds when it is completed. When a shop with the same name already
 * exists in that town, it is linked instead of added twice: the person filling in the form never sees an error.
 */
async function shopFromInvite(tx: Tx, inv: InviteRow, input: IntakeInput, dealId: string, senderName: string | null) {
  const [existing] = await tx
    .select({ id: locations.id, code: locations.code, dealId: locations.dealId })
    .from(locations)
    .where(and(sql`lower(${locations.name}) = lower(${input.shop.name})`, sql`lower(${locations.town}) = lower(${input.location.town})`))
    .limit(1);
  if (existing) {
    if (!existing.dealId) await tx.update(locations).set({ dealId, updatedAt: new Date() }).where(eq(locations.id, existing.id));
    return { id: existing.id, code: existing.code, created: false };
  }
  const code = locationCode(await nextSeq(tx, 'location_code_seq'));
  const contactName = `${input.contact.firstName} ${input.contact.lastName}`;
  const [loc] = await tx
    .insert(locations)
    .values({
      code,
      name: input.shop.name,
      type: input.shop.businessType,
      status: 'onboarding',
      addressLine: input.location.address,
      town: input.location.town,
      postcode: input.location.postcode ?? null,
      province: input.location.province,
      regionId: await regionIdForProvince(tx, input.location.province),
      phone: input.contact.phone,
      email: input.contact.email,
      managerName: contactName,
      notes: senderName ? `Dati inseriti dal negozio con il modulo inviato da ${senderName}.` : 'Dati inseriti dal negozio con il modulo.',
      dealId,
      createdBy: inv.createdBy,
      statusChangedAt: new Date(),
    })
    .returning({ id: locations.id, code: locations.code });
  await audit(tx, null, { action: 'location.created', entityType: 'location', entityId: loc!.id, actorId: inv.createdBy ?? undefined, dealId, summary: `${code} ${input.shop.name}`, data: { via: 'invite' } });
  return { id: loc!.id, code, created: true };
}

// --- Head office -----------------------------------------------------------------------------------

const NameText = z.string().trim().min(1, 'Required').max(80);
const InviteBody = z.object({
  firstName: NameText,
  lastName: NameText,
  email: z.string().trim().toLowerCase().email('Enter a valid email').max(160),
  phone: z
    .string()
    .trim()
    .max(30)
    .optional()
    .transform((v) => v || null)
    .refine((p) => p === null || (/^[+\d][\d\s./-]{5,}$/.test(p) && (p.match(/\d/g)?.length ?? 0) >= 6), 'Enter a valid phone number'),
  company: z
    .string()
    .trim()
    .max(160)
    .optional()
    .transform((v) => v || null),
  message: z
    .string()
    .trim()
    .max(1500)
    .optional()
    .transform((v) => v || null),
  locale: z.enum(['it', 'en']).default('it'),
  ownerId: z.string().uuid().nullable().optional(),
  /** False when head office prefers to send the link itself (WhatsApp, their own email). */
  sendEmail: z.boolean().default(true),
  /** Send even though an open invitation to this email exists. */
  force: z.boolean().default(false),
  /** 'shop' when sent from Negozi: the completed form also adds the shop. */
  target: z.enum(['deal', 'shop']).default('deal'),
});

/** Everyone who can create deals may invite; the list shows one's own invitations, or all for national roles. */
function canSeeAll(actor: Actor) {
  return hasGlobalPermission(actor, 'deal.view');
}

async function loadInviteFor(db: Db | Tx, actor: Actor, id: string) {
  const [inv] = await db.select().from(intakeInvites).where(eq(intakeInvites.id, id));
  if (!inv) throw notFound();
  if (!canSeeAll(actor) && inv.createdBy !== actor.userId && inv.ownerId !== actor.userId) throw notFound();
  return inv;
}

export function registerInviteRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config, mailer } = ctx;
  const cfg = { appUrl: config.APP_URL, timeZone: config.TIME_ZONE };

  async function present(rows: InviteRow[]) {
    const userIds = [...new Set(rows.flatMap((i) => [i.ownerId, i.createdBy]).filter((x): x is string => !!x))];
    const dealIds = rows.map((i) => i.dealId).filter((x): x is string => !!x);
    const people = userIds.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, userIds)) : [];
    const dealRows = dealIds.length ? await db.select({ id: deals.id, number: deals.number, name: deals.name }).from(deals).where(inArray(deals.id, dealIds)) : [];
    const shopIds = rows.map((i) => i.locationId).filter((x): x is string => !!x);
    const shopRows = shopIds.length
      ? await db.select({ id: locations.id, code: locations.code, name: locations.name, status: locations.status }).from(locations).where(inArray(locations.id, shopIds))
      : [];
    const names = new Map(people.map((p) => [p.id, p.name]));
    const dealMap = new Map(dealRows.map((d) => [d.id, d]));
    const shopMap = new Map(shopRows.map((l) => [l.id, l]));
    const now = new Date();
    return rows.map(({ token, ...i }) => ({
      ...i,
      status: inviteStatus(i, now),
      url: inviteUrl(cfg.appUrl, token),
      ownerName: i.ownerId ? (names.get(i.ownerId) ?? null) : null,
      createdByName: i.createdBy ? (names.get(i.createdBy) ?? null) : null,
      deal: i.dealId ? (dealMap.get(i.dealId) ?? null) : null,
      shop: i.locationId ? (shopMap.get(i.locationId) ?? null) : null,
    }));
  }

  /** Whether emails can go out, so the screens can say so before anyone tries. */
  r.get('/api/mail/status', async (req) => {
    const actor = actorOf(req);
    if (!hasPermission(actor, 'deal.create') && !hasPermission(actor, 'settings.manage')) throw forbidden();
    return { configured: mailer.configured, from: mailer.from?.email ?? null, fromName: mailer.from?.name ?? null };
  });

  /** Settings → Email: send a test message to oneself, to check the Brevo setup end to end. */
  r.post('/api/admin/mail/test', async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'settings.manage');
    if (!mailer.configured) throw badRequest('Email is not set up yet');
    const result = await mailer.send({
      to: { email: actor.email, name: actor.name },
      subject: 'Prova email · Piattaforma Otofarma',
      html: `<p style="font-family:Arial,sans-serif;font-size:15px">Ciao ${escapeHtml(actor.name)},</p><p style="font-family:Arial,sans-serif;font-size:15px">l’invio delle email dalla piattaforma Otofarma funziona. ✅</p>`,
      text: `Ciao ${actor.name},\n\nl’invio delle email dalla piattaforma Otofarma funziona.`,
      tag: 'prova',
    });
    if (result.status === 'failed') throw badRequest(result.error);
    return { ok: true, to: actor.email };
  });

  r.get(
    '/api/intake-invites',
    {
      schema: {
        querystring: z.object({
          q: z.string().trim().max(100).optional(),
          status: z.enum(['open', 'completed', 'closed', 'all']).default('all'),
          target: z.enum(['deal', 'shop']).optional(),
        }),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      if (!hasPermission(actor, 'deal.create') && !canSeeAll(actor)) throw forbidden();
      const conds = [];
      if (!canSeeAll(actor)) conds.push(or(eq(intakeInvites.createdBy, actor.userId), eq(intakeInvites.ownerId, actor.userId))!);
      if (req.query.target) conds.push(eq(intakeInvites.target, req.query.target));
      if (req.query.q) {
        const like = `%${req.query.q}%`;
        conds.push(or(ilike(intakeInvites.firstName, like), ilike(intakeInvites.lastName, like), ilike(intakeInvites.email, like), ilike(intakeInvites.company, like))!);
      }
      const rows = await db
        .select()
        .from(intakeInvites)
        .where(conds.length ? and(...conds) : undefined)
        .orderBy(desc(intakeInvites.createdAt))
        .limit(300);
      const all = await present(rows);
      const open = all.filter((i) => !['completed', 'revoked', 'expired'].includes(i.status));
      const filtered =
        req.query.status === 'open' ? open : req.query.status === 'completed' ? all.filter((i) => i.status === 'completed') : req.query.status === 'closed' ? all.filter((i) => i.status === 'revoked' || i.status === 'expired') : all;
      return {
        invites: filtered,
        counts: { open: open.length, completed: all.filter((i) => i.status === 'completed').length, all: all.length },
        mail: { configured: mailer.configured, from: mailer.from?.email ?? null },
      };
    },
  );

  r.post('/api/intake-invites', { schema: { body: InviteBody } }, async (req, reply) => {
    const actor = actorOf(req);
    requirePermission(actor, 'deal.create');
    const b = req.body;
    if (b.target === 'shop') requirePermission(actor, 'location.manage');
    const ownerId = b.ownerId ?? actor.userId;
    if (ownerId !== actor.userId) {
      if (!hasPermission(actor, 'deal.assign_owner')) throw forbidden('You can only send invitations in your own name');
      const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, ownerId), eq(users.status, 'active')));
      if (!u) throw badRequest('Choose a person', { ownerId: 'unknown' });
    }
    if (!b.force) {
      const now = new Date();
      const [open] = await db
        .select({ id: intakeInvites.id, createdAt: intakeInvites.createdAt })
        .from(intakeInvites)
        .where(and(sql`lower(${intakeInvites.email}) = ${b.email}`, isNull(intakeInvites.completedAt), isNull(intakeInvites.revokedAt), sql`${intakeInvites.expiresAt} > ${now}`));
      if (open) throw conflict('An invitation to this email is still open', { existingId: open.id, reason: 'open_invite' });
    }
    const now = new Date();
    const [created] = await db
      .insert(intakeInvites)
      .values({
        token: newToken(),
        firstName: b.firstName,
        lastName: b.lastName,
        email: b.email,
        phone: b.phone,
        company: b.company,
        message: b.message,
        locale: b.locale,
        ownerId,
        createdBy: actor.userId,
        target: b.target,
        expiresAt: addDaysTo(now, INVITE_DAYS),
      })
      .returning();
    let inv = created!;
    let mail: MailResult = { status: 'not_configured' };
    if (b.sendEmail) {
      mail = await sendInviteEmail(db, mailer, inv, cfg);
      const [updated] = await db.update(intakeInvites).set({ ...emailPatch(mail, now), updatedAt: now }).where(eq(intakeInvites.id, inv.id)).returning();
      inv = updated!;
    }
    await audit(db, actor, { action: 'invite.created', entityType: 'intake_invite', entityId: inv.id, summary: `${inv.firstName} ${inv.lastName}`, data: { email: mail.status, target: inv.target } });
    const [view] = await present([inv]);
    return reply.code(201).send({ invite: view, mail: { status: mail.status, error: mail.status === 'failed' ? mail.error : null, configured: mailer.configured } });
  });

  /** Email the link again (a reminder, or after fixing the email setup). The link stays the same; it is open for another 30 days. */
  r.post('/api/intake-invites/:id/resend', { schema: { params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const actor = actorOf(req);
    requirePermission(actor, 'deal.create');
    const inv = await loadInviteFor(db, actor, req.params.id);
    if (inv.completedAt) throw badRequest('This form has already been filled in');
    if (inv.revokedAt) throw badRequest('This invitation was cancelled');
    if (!mailer.configured) throw badRequest('Email is not set up yet: copy the link and send it yourself');
    if (inv.sendCount >= MAX_SENDS) throw badRequest('This link has been emailed many times already: copy it and send it another way');
    const now = new Date();
    const extended = { ...inv, expiresAt: addDaysTo(now, INVITE_DAYS) };
    const mail = await sendInviteEmail(db, mailer, extended, cfg);
    const [row] = await db
      .update(intakeInvites)
      .set({ ...emailPatch(mail, now), ...(mail.status === 'sent' ? { expiresAt: extended.expiresAt } : {}), updatedAt: now })
      .where(eq(intakeInvites.id, inv.id))
      .returning();
    await audit(db, actor, { action: 'invite.resent', entityType: 'intake_invite', entityId: inv.id, data: { email: mail.status } });
    const [view] = await present([row!]);
    return { invite: view, mail: { status: mail.status, error: mail.status === 'failed' ? mail.error : null, configured: mailer.configured } };
  });

  /** Keep a link usable for another 30 days without emailing it (head office sends it by WhatsApp). */
  r.post('/api/intake-invites/:id/extend', { schema: { params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const actor = actorOf(req);
    requirePermission(actor, 'deal.create');
    const inv = await loadInviteFor(db, actor, req.params.id);
    if (inv.completedAt || inv.revokedAt) throw badRequest('This invitation is closed');
    const now = new Date();
    const [row] = await db.update(intakeInvites).set({ expiresAt: addDaysTo(now, INVITE_DAYS), updatedAt: now }).where(eq(intakeInvites.id, inv.id)).returning();
    const [view] = await present([row!]);
    return { invite: view };
  });

  r.post('/api/intake-invites/:id/revoke', { schema: { params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const actor = actorOf(req);
    requirePermission(actor, 'deal.create');
    const inv = await loadInviteFor(db, actor, req.params.id);
    if (inv.completedAt) throw badRequest('This form has already been filled in');
    const now = new Date();
    const [row] = await db.update(intakeInvites).set({ revokedAt: inv.revokedAt ?? now, updatedAt: now }).where(eq(intakeInvites.id, inv.id)).returning();
    await audit(db, actor, { action: 'invite.revoked', entityType: 'intake_invite', entityId: inv.id, summary: `${inv.firstName} ${inv.lastName}` });
    const [view] = await present([row!]);
    return { invite: view };
  });
}
