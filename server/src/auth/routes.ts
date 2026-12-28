import bcrypt from 'bcryptjs';
import type { FastifyReply } from 'fastify';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { generate as generateTotp, generateSecret, generateURI, verify as verifyTotp } from 'otplib';
import QRCode from 'qrcode';
import { z } from 'zod';
import { CENTRE_ROLES, HQ_ROLES, PERMISSIONS, PRIVILEGED_ROLES, ROLES, roleHas, type Permission } from '@oto/shared';
import { actorOf, typed, type App, type AppContext } from '../context.js';
import { assignments, invitations, locations, sessions, users } from '../db/schema.js';
import { isOwner, type Actor } from '../lib/access.js';
import { badRequest, unauthorized } from '../lib/errors.js';
import { audit, sha256 } from '../lib/platform.js';
import { avatarUrls } from '../modules/people/avatars.js';
import { holdsOwner, retireRolesIncludedInOwner } from '../modules/admin/owner.js';
import { createSession, destroySession, SESSION_COOKIE } from './session.js';

export const DEMO_PASSWORD = 'Otofarma2026!';

export const PASSWORD_RULE = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(200)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Use letters and at least one number');

export function needsMfaEnrolment(actor: Actor, demo: boolean): boolean {
  if (demo || actor.mfaEnabled) return false;
  return actor.assignments.some((a) => PRIVILEGED_ROLES.includes(a.role));
}

type ShopViewInfo = { id: string; code: string; name: string; town: string };

export function sessionPayload(actor: Actor, demo: boolean, avatarUrl: string | null = null, mfaOn = true, shopView: ShopViewInfo | null = null) {
  const permissions = PERMISSIONS.filter((p: Permission) => actor.assignments.some((a) => roleHas(a.role, p)));
  // The shop-view pass is not a role: the person stays "Owner" everywhere it is shown.
  const stored = actor.assignments.filter((a) => !a.shopView);
  const roles = [...new Set(stored.map((a) => a.role))];
  return {
    user: { id: actor.userId, name: actor.name, email: actor.email, locale: actor.locale, avatarUrl },
    roles,
    assignments: stored,
    permissions,
    panels: {
      hq: roles.some((r) => HQ_ROLES.includes(r)),
      centre: actor.assignments.some((a) => CENTRE_ROLES.includes(a.role)),
    },
    owner: isOwner(actor),
    shopView,
    // With two-step sign-in switched off, nobody is asked for a code, whatever they set up before.
    mfa: mfaOn
      ? { offered: true, enabled: actor.mfaEnabled, verified: actor.mfaVerified, enrolmentRequired: needsMfaEnrolment(actor, demo) }
      : { offered: false, enabled: false, verified: true, enrolmentRequired: false },
    demo,
  };
}

export function registerAuthRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;
  const secureCookie = config.NODE_ENV === 'production';

  const setCookie = (reply: FastifyReply, token: string) => {
    reply.setCookie(SESSION_COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookie,
      maxAge: config.SESSION_DAYS * 24 * 3600,
    });
  };

  r.get('/api/auth/session', async (req) => {
    if (!req.actor) {
      let demoAccounts: { email: string; name: string; role: string; roles: string[]; avatarUrl: string | null }[] = [];
      if (config.DEMO_MODE) {
        const rows = await db
          .select({ id: users.id, email: users.email, name: users.name, role: assignments.role })
          .from(users)
          .innerJoin(assignments, eq(assignments.userId, users.id))
          .where(and(eq(users.status, 'active'), isNull(assignments.revokedAt), sql`${users.email} like '%@demo.otofarma.test'`))
          .orderBy(users.name);
        const photos = await avatarUrls(db, [...new Set(rows.map((r) => r.id))]);
        const byPerson = new Map<string, (typeof demoAccounts)[number]>();
        for (const row of rows) {
          const e = byPerson.get(row.id) ?? { email: row.email, name: row.name, role: row.role, roles: [], avatarUrl: photos.get(row.id) ?? null };
          if (!e.roles.includes(row.role)) e.roles.push(row.role);
          byPerson.set(row.id, e);
        }
        // Roles in the order of the matrix, so the card shows the most senior first.
        demoAccounts = [...byPerson.values()].map((a) => {
          const roles = ROLES.filter((r) => a.roles.includes(r));
          return { ...a, roles, role: roles[0] ?? a.role };
        });
        demoAccounts.sort((a, b) => Number(!!b.avatarUrl) - Number(!!a.avatarUrl) || a.name.localeCompare(b.name));
      }
      return { user: null, demo: config.DEMO_MODE, demoAccounts, demoPassword: config.DEMO_MODE ? DEMO_PASSWORD : null };
    }
    const actor = req.actor;
    const [photo, [shop]] = await Promise.all([
      avatarUrls(db, [actor.userId]),
      actor.shopViewLocationId
        ? db.select({ id: locations.id, code: locations.code, name: locations.name, town: locations.town }).from(locations).where(eq(locations.id, actor.shopViewLocationId))
        : Promise.resolve([]),
    ]);
    return sessionPayload(actor, config.DEMO_MODE, photo.get(actor.userId) ?? null, config.MFA_REQUIRED, shop ?? null);
  });

  r.post(
    '/api/auth/login',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: { body: z.object({ email: z.string().trim().email().max(200), password: z.string().min(1).max(200) }) },
    },
    async (req, reply) => {
      const email = req.body.email.toLowerCase();
      const [user] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
      // Compare even when the user is missing, so timing does not reveal which emails exist.
      const hash = user?.passwordHash ?? '$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv';
      const ok = await bcrypt.compare(req.body.password, hash);
      if (!user || !ok || user.status !== 'active' || !user.passwordHash) {
        await db.transaction((tx) =>
          audit(tx, null, {
            action: 'auth.login_failed',
            entityType: 'user',
            entityId: user?.id ?? null,
            ip: req.ip,
            data: { email },
          }),
        );
        throw unauthorized('Email or password is not correct');
      }
      const token = await createSession(db, user.id, {
        mfaVerified: !config.MFA_REQUIRED || !user.mfaEnabled,
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        days: config.SESSION_DAYS,
      });
      await db.transaction(async (tx) => {
        await tx.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
        await audit(tx, null, { action: 'auth.login', entityType: 'user', entityId: user.id, actorId: user.id, ip: req.ip });
      });
      setCookie(reply, token);
      return { ok: true, mfaRequired: config.MFA_REQUIRED && user.mfaEnabled };
    },
  );

  r.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await destroySession(db, token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  // --- Multifactor authentication (TOTP) -----------------------------------

  r.post('/api/auth/mfa/setup', async (req) => {
    const actor = actorOf(req);
    if (actor.mfaEnabled) throw badRequest('Two-step sign-in is already on');
    const secret = generateSecret();
    await db.update(users).set({ mfaSecret: secret, updatedAt: new Date() }).where(eq(users.id, actor.userId));
    const uri = generateURI({ issuer: 'Otofarma Platform', label: actor.email, secret });
    const qr = await QRCode.toDataURL(uri, { margin: 1, width: 220 });
    return { secret, uri, qr };
  });

  r.post(
    '/api/auth/mfa/confirm',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, schema: { body: z.object({ code: z.string().regex(/^\d{6}$/) }) } },
    async (req) => {
      const actor = actorOf(req);
      const [user] = await db.select().from(users).where(eq(users.id, actor.userId));
      if (!user?.mfaSecret) throw badRequest('Start the set-up first');
      const result = await verifyTotp({ secret: user.mfaSecret, token: req.body.code, epochTolerance: 30 });
      if (!result.valid) throw badRequest('That code is not valid', { code: 'That code is not valid' });
      await db.transaction(async (tx) => {
        await tx.update(users).set({ mfaEnabled: true, updatedAt: new Date() }).where(eq(users.id, actor.userId));
        await tx.update(sessions).set({ mfaVerified: true }).where(eq(sessions.id, actor.sessionId));
        await audit(tx, actor, { action: 'auth.mfa_enabled', entityType: 'user', entityId: actor.userId });
      });
      return { ok: true };
    },
  );

  r.post(
    '/api/auth/mfa/verify',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, schema: { body: z.object({ code: z.string().regex(/^\d{6}$/) }) } },
    async (req) => {
      const actor = actorOf(req);
      const [user] = await db.select().from(users).where(eq(users.id, actor.userId));
      if (!user?.mfaEnabled || !user.mfaSecret) throw badRequest('Two-step sign-in is not on for this account');
      const result = await verifyTotp({ secret: user.mfaSecret, token: req.body.code, epochTolerance: 30 });
      if (!result.valid) throw badRequest('That code is not valid', { code: 'That code is not valid' });
      await db.update(sessions).set({ mfaVerified: true }).where(eq(sessions.id, actor.sessionId));
      return { ok: true };
    },
  );

  // --- Invitations ---------------------------------------------------------

  r.get('/api/auth/invite/:token', { schema: { params: z.object({ token: z.string().min(10).max(200) }) } }, async (req) => {
    const [inv] = await db
      .select()
      .from(invitations)
      .where(
        and(
          eq(invitations.tokenHash, sha256(req.params.token)),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
          gt(invitations.expiresAt, new Date()),
        ),
      );
    if (!inv) throw badRequest('This invitation is not valid or has expired');
    return { email: inv.email, name: inv.name, role: inv.role };
  });

  r.post(
    '/api/auth/accept-invite',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: { body: z.object({ token: z.string().min(10).max(200), password: PASSWORD_RULE }) },
    },
    async (req, reply) => {
      const tokenHash = sha256(req.body.token);
      const userId = await db.transaction(async (tx) => {
        const [inv] = await tx
          .select()
          .from(invitations)
          .where(
            and(
              eq(invitations.tokenHash, tokenHash),
              isNull(invitations.acceptedAt),
              isNull(invitations.revokedAt),
              gt(invitations.expiresAt, new Date()),
            ),
          )
          .for('update');
        if (!inv) throw badRequest('This invitation is not valid or has expired');
        const passwordHash = await bcrypt.hash(req.body.password, 12);
        let [user] = await tx.select().from(users).where(sql`lower(${users.email}) = ${inv.email.toLowerCase()}`);
        if (user) {
          await tx.update(users).set({ passwordHash, status: 'active', updatedAt: new Date() }).where(eq(users.id, user.id));
        } else {
          [user] = await tx.insert(users).values({ email: inv.email, name: inv.name, passwordHash }).returning();
        }
        const uid = user!.id;
        // The very first person in a new installation runs it, and a "full access" invitation means the same: Owner,
        // which covers every head-office module, including the ones added later.
        const [{ n: others }] = (await tx.select({ n: sql<number>`count(*)::int` }).from(users).where(sql`${users.id} <> ${uid}`)) as [{ n: number }];
        // Owner covers everything, so it is then the only role they get (one clear role, nothing to add later).
        const asOwner = (others === 0 && inv.role === 'hq_admin') || inv.preset === 'full' || inv.role === 'owner';
        if (asOwner) {
          if (!(await holdsOwner(tx, uid))) await tx.insert(assignments).values({ userId: uid, role: 'owner', scopeKind: 'all', createdBy: inv.invitedBy });
          await retireRolesIncludedInOwner(tx, uid, null);
        } else await tx.insert(assignments).values({
          userId: uid,
          role: inv.role,
          scopeKind: inv.scopeKind,
          scopeId: inv.scopeId,
          reviewerFocus: inv.reviewerFocus,
          validTo: inv.validTo,
          createdBy: inv.invitedBy,
        });
        await tx.update(invitations).set({ acceptedAt: new Date(), userId: uid }).where(eq(invitations.id, inv.id));
        await audit(tx, null, { action: 'invitation.accepted', entityType: 'user', entityId: uid, actorId: uid, ip: req.ip, data: { invitationId: inv.id } });
        return uid;
      });
      const token = await createSession(db, userId, {
        mfaVerified: true,
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        days: config.SESSION_DAYS,
      });
      setCookie(reply, token);
      return { ok: true };
    },
  );

  // --- My account ------------------------------------------------------------

  r.patch(
    '/api/me/preferences',
    {
      schema: {
        body: z.object({
          locale: z.enum(['en', 'it']).optional(),
          theme: z.enum(['light', 'dark', 'system']).optional(),
          accent: z.string().max(30).optional(),
          font: z.string().max(30).optional(),
          density: z.enum(['comfortable', 'compact']).optional(),
          motion: z.enum(['full', 'reduced']).optional(),
          /** The opening chime. */
          sound: z.enum(['on', 'off']).optional(),
        }),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      const [user] = await db.select({ preferences: users.preferences }).from(users).where(eq(users.id, actor.userId));
      const { locale, ...prefs } = req.body;
      const next = { ...(user?.preferences ?? {}), ...prefs };
      await db
        .update(users)
        .set({ preferences: next, ...(locale ? { locale } : {}), updatedAt: new Date() })
        .where(eq(users.id, actor.userId));
      return { preferences: next, locale: locale ?? actor.locale };
    },
  );

  r.get('/api/me/preferences', async (req) => {
    const actor = actorOf(req);
    const [user] = await db.select({ preferences: users.preferences, locale: users.locale }).from(users).where(eq(users.id, actor.userId));
    return { preferences: user?.preferences ?? {}, locale: user?.locale ?? 'en' };
  });

  r.post(
    '/api/me/password',
    { schema: { body: z.object({ current: z.string().min(1).max(200), next: PASSWORD_RULE }) } },
    async (req) => {
      const actor = actorOf(req);
      const [user] = await db.select().from(users).where(eq(users.id, actor.userId));
      if (!user?.passwordHash || !(await bcrypt.compare(req.body.current, user.passwordHash))) {
        throw badRequest('Current password is not correct', { current: 'Current password is not correct' });
      }
      const passwordHash = await bcrypt.hash(req.body.next, 12);
      await db.transaction(async (tx) => {
        await tx.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, actor.userId));
        // Sign out other sessions after a password change.
        await tx.delete(sessions).where(and(eq(sessions.userId, actor.userId), sql`${sessions.id} <> ${actor.sessionId}`));
        await audit(tx, actor, { action: 'auth.password_changed', entityType: 'user', entityId: actor.userId });
      });
      return { ok: true };
    },
  );

  /** Test helper used only by automated tests and demo tooling: a valid current TOTP code. */
  if (config.NODE_ENV === 'test') {
    r.post('/api/test/totp', { schema: { body: z.object({ secret: z.string() }) } }, async (req) => ({
      code: await generateTotp({ secret: req.body.secret }),
    }));
  }
}
