import { and, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CENTRE_ROLES, DEAL_MODELS, DOC_CLASSES, MILESTONES, OFFER_KINDS, REVIEWER_FOCUS, ROLES, SCOPE_KINDS, roleHas, type Role, tidyName } from '@oto/shared';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import {
  approvalRules,
  assignments,
  auditEvents,
  brands,
  checklistTemplateItems,
  checklistTemplates,
  docTemplates,
  invitations,
  regions,
  sessions,
  users,
} from '../../db/schema.js';
import { requireGlobalPermission } from '../../lib/access.js';
import { PASSWORD_RULE } from '../../auth/routes.js';
import bcrypt from 'bcryptjs';
import { badRequest, notFound } from '../../lib/errors.js';
import { audit, newToken, sha256 } from '../../lib/platform.js';
import { avatarUrls } from '../people/avatars.js';
import { holdsOwner, retireRolesIncludedInOwner } from './owner.js';

/** A staff member's name, tidied as it is saved ("muddsir_khuwaja" → "Muddsir Khuwaja", "ANNA FERRARO" → "Anna Ferraro"). */
const PersonName = z.string().trim().min(2).max(120).transform((v) => tidyName(v) || v);

const uuid = z.string().uuid();

export const AssignmentInput = z
  .object({
    role: z.enum(ROLES),
    scopeKind: z.enum(SCOPE_KINDS),
    scopeId: uuid.nullable().optional(),
    reviewerFocus: z.enum(REVIEWER_FOCUS).nullable().optional(),
    validFrom: z.string().date().optional(),
    validTo: z.string().date().nullable().optional(),
  })
  .superRefine((v, c) => {
    if (v.scopeKind !== 'all' && !v.scopeId) c.addIssue({ code: 'custom', path: ['scopeId'], message: 'Choose what this access covers' });
    if ((v.role === 'hq_admin' || v.role === 'owner') && v.scopeKind !== 'all') c.addIssue({ code: 'custom', path: ['scopeKind'], message: 'Owners and administrators cover the whole network' });
    if (v.role === 'hq_reviewer' && !v.reviewerFocus) c.addIssue({ code: 'custom', path: ['reviewerFocus'], message: 'Choose finance or legal' });
    if (CENTRE_ROLES.includes(v.role) && v.scopeKind !== 'location')
      c.addIssue({ code: 'custom', path: ['scopeKind'], message: 'Centre roles are given per location' });
    if (v.validFrom && v.validTo && v.validTo < v.validFrom) c.addIssue({ code: 'custom', path: ['validTo'], message: 'End date is before start date' });
  });

/** Everything at head office, network-wide, including modules added later: the Owner role alone. */
export const FULL_ACCESS_ROLES = ['owner'] as const;

const AccessChoice = z.object({ preset: z.literal('full').optional(), assignment: AssignmentInput.optional() }).refine((v) => v.preset === 'full' || !!v.assignment, {
  message: 'Choose the access',
  path: ['role'],
});

/** Accepts the access either nested (`assignment`) or as flat fields (`role`, `scopeKind`…) for older clients. */
function withAccess<T extends z.ZodTypeAny>(base: T) {
  return z.preprocess((v) => {
    if (v && typeof v === 'object' && 'role' in v && !('assignment' in v)) {
      const { role, scopeKind, scopeId, reviewerFocus, validFrom, validTo, ...rest } = v as Record<string, unknown>;
      return { ...rest, assignment: { role, scopeKind, scopeId, reviewerFocus, validFrom, validTo } };
    }
    return v;
  }, base.and(AccessChoice));
}

export function registerAdminRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  // --- Users and access --------------------------------------------------------

  r.get('/api/admin/users', async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'users.manage');
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        status: users.status,
        mfaEnabled: users.mfaEnabled,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(users.name);
    const all = await db.select().from(assignments).orderBy(desc(assignments.createdAt));
    const photos = await avatarUrls(db);
    return rows.map((u) => ({ ...u, avatarUrl: photos.get(u.id) ?? null, assignments: all.filter((a) => a.userId === u.id) }));
  });

  /** Create an account directly with a password the administrator hands over (no invitation link needed). */
  r.post(
    '/api/admin/users',
    {
      schema: {
        body: withAccess(z.object({ name: PersonName, email: z.string().trim().email().max(200), password: PASSWORD_RULE })),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      requireGlobalPermission(actor, 'users.manage');
      const b = req.body;
      const email = b.email.toLowerCase();
      const passwordHash = await bcrypt.hash(b.password, 12);
      return db.transaction(async (tx) => {
        const [existing] = await tx.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${email}`);
        if (existing) throw badRequest('Someone already has an account with this email', { email: 'Someone already has an account with this email' });
        const [u] = await tx.insert(users).values({ email, name: b.name, passwordHash, locale: 'it' }).returning({ id: users.id, name: users.name, email: users.email });
        const grants =
          b.preset === 'full'
            ? FULL_ACCESS_ROLES.map((role) => ({ role, scopeKind: 'all', scopeId: null, reviewerFocus: null, validTo: null as string | null }))
            : [
                {
                  role: b.assignment!.role,
                  scopeKind: b.assignment!.scopeKind,
                  scopeId: b.assignment!.scopeKind === 'all' ? null : (b.assignment!.scopeId ?? null),
                  reviewerFocus: b.assignment!.role === 'hq_reviewer' ? (b.assignment!.reviewerFocus ?? null) : null,
                  validTo: b.assignment!.validTo ?? null,
                },
              ];
        for (const g of grants) await tx.insert(assignments).values({ userId: u!.id, ...g, createdBy: actor.userId });
        // Any invitation still open for this email is no longer needed.
        await tx.update(invitations).set({ revokedAt: new Date() }).where(and(sql`lower(${invitations.email}) = ${email}`, isNull(invitations.acceptedAt), isNull(invitations.revokedAt)));
        await audit(tx, actor, { action: 'user.created', entityType: 'user', entityId: u!.id, data: { preset: b.preset ?? null, roles: grants.map((g) => g.role) } });
        return { ...u!, signInUrl: `${config.APP_URL.replace(/\/$/, '')}/signin` };
      });
    },
  );

  /** Set a new password for someone who forgot theirs. They are signed out everywhere else. */
  r.post(
    '/api/admin/users/:id/password',
    { schema: { params: z.object({ id: uuid }), body: z.object({ password: PASSWORD_RULE }) } },
    async (req) => {
      const actor = actorOf(req);
      requireGlobalPermission(actor, 'users.manage');
      const passwordHash = await bcrypt.hash(req.body.password, 12);
      return db.transaction(async (tx) => {
        const [u] = await tx.update(users).set({ passwordHash, status: 'active', updatedAt: new Date() }).where(eq(users.id, req.params.id)).returning({ id: users.id });
        if (!u) throw notFound();
        await tx.delete(sessions).where(and(eq(sessions.userId, u.id), sql`${sessions.id} <> ${actor.sessionId}`));
        await audit(tx, actor, { action: 'user.password_set', entityType: 'user', entityId: u.id });
        return { ok: true };
      });
    },
  );

  r.patch(
    '/api/admin/users/:id',
    {
      schema: {
        params: z.object({ id: uuid }),
        body: z.object({ name: PersonName.optional(), status: z.enum(['active', 'disabled']).optional() }),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      requireGlobalPermission(actor, 'users.manage');
      if (req.params.id === actor.userId && req.body.status === 'disabled') throw badRequest('You cannot disable your own account');
      return db.transaction(async (tx) => {
        const [u] = await tx
          .update(users)
          .set({ ...req.body, updatedAt: new Date() })
          .where(eq(users.id, req.params.id))
          .returning({ id: users.id, name: users.name, status: users.status });
        if (!u) throw notFound();
        // Disabling signs the person out everywhere, immediately.
        if (req.body.status === 'disabled') await tx.delete(sessions).where(eq(sessions.userId, u.id));
        await audit(tx, actor, { action: 'user.updated', entityType: 'user', entityId: u.id, data: req.body });
        return u;
      });
    },
  );

  r.post('/api/admin/users/:id/reset-mfa', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'users.manage');
    await db.transaction(async (tx) => {
      const [u] = await tx
        .update(users)
        .set({ mfaEnabled: false, mfaSecret: null, updatedAt: new Date() })
        .where(eq(users.id, req.params.id))
        .returning({ id: users.id });
      if (!u) throw notFound();
      await tx.delete(sessions).where(eq(sessions.userId, u.id));
      await audit(tx, actor, { action: 'user.mfa_reset', entityType: 'user', entityId: u.id });
    });
    return { ok: true };
  });

  r.post(
    '/api/admin/users/:id/assignments',
    { schema: { params: z.object({ id: uuid }), body: AssignmentInput } },
    async (req) => {
      const actor = actorOf(req);
      requireGlobalPermission(actor, 'users.manage');
      return db.transaction(async (tx) => {
        const [u] = await tx.select({ id: users.id }).from(users).where(eq(users.id, req.params.id));
        if (!u) throw notFound();
        const b = req.body;
        const alreadyOwner = await holdsOwner(tx, u.id);
        if (alreadyOwner) throw badRequest(b.role === 'owner' ? 'This person is already Owner' : 'This person is Owner, which already includes everything');
        const [a] = await tx
          .insert(assignments)
          .values({
            userId: u.id,
            role: b.role,
            scopeKind: b.scopeKind,
            scopeId: b.scopeKind === 'all' ? null : (b.scopeId ?? null),
            reviewerFocus: b.role === 'hq_reviewer' ? (b.reviewerFocus ?? null) : null,
            ...(b.validFrom ? { validFrom: b.validFrom } : {}),
            validTo: b.validTo ?? null,
            createdBy: actor.userId,
          })
          .returning();
        await audit(tx, actor, { action: 'assignment.granted', entityType: 'assignment', entityId: a!.id, data: { userId: u.id, ...b } });
        // Making someone Owner replaces their other roles: one clear access, nothing left to add or remove.
        const replaced = b.role === 'owner' ? await retireRolesIncludedInOwner(tx, u.id, actor) : [];
        return { ...a!, replaced };
      });
    },
  );

  r.delete('/api/admin/assignments/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'users.manage');
    return db.transaction(async (tx) => {
      const [a] = await tx.select().from(assignments).where(eq(assignments.id, req.params.id));
      if (!a || a.revokedAt) throw notFound();
      // Nobody removes the access that lets them manage people (administrator or Owner) from themselves.
      if (a.userId === actor.userId && roleHas(a.role as Role, 'users.manage')) {
        const mine = await tx
          .select({ id: assignments.id, role: assignments.role })
          .from(assignments)
          .where(and(eq(assignments.userId, actor.userId), eq(assignments.scopeKind, 'all'), isNull(assignments.revokedAt)));
        if (!mine.some((m) => m.id !== a.id && roleHas(m.role as Role, 'users.manage'))) throw badRequest('You cannot remove your own last administrator access');
      }
      await tx.update(assignments).set({ revokedAt: new Date(), revokedBy: actor.userId }).where(eq(assignments.id, a.id));
      await audit(tx, actor, { action: 'assignment.revoked', entityType: 'assignment', entityId: a.id, data: { userId: a.userId, role: a.role } });
      return { ok: true };
    });
  });

  // --- Invitations ---------------------------------------------------------------

  r.get('/api/admin/invitations', async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'users.manage');
    return db
      .select({
        id: invitations.id,
        email: invitations.email,
        name: invitations.name,
        role: invitations.role,
        scopeKind: invitations.scopeKind,
        scopeId: invitations.scopeId,
        expiresAt: invitations.expiresAt,
        acceptedAt: invitations.acceptedAt,
        revokedAt: invitations.revokedAt,
        createdAt: invitations.createdAt,
      })
      .from(invitations)
      .orderBy(desc(invitations.createdAt))
      .limit(200);
  });

  r.post(
    '/api/admin/invitations',
    {
      schema: {
        body: withAccess(z.object({ email: z.string().trim().email().max(200), name: PersonName })),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      requireGlobalPermission(actor, 'users.manage');
      const token = newToken();
      const { preset, assignment, ...who } = req.body;
      const b = { ...who, ...(preset === 'full' ? { role: 'owner' as const, scopeKind: 'all' as const, scopeId: null, reviewerFocus: null, validTo: null } : assignment!) };
      const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
      const inv = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(invitations)
          .values({
            email: b.email.toLowerCase(),
            name: b.name,
            tokenHash: sha256(token),
            role: b.role,
            scopeKind: b.scopeKind,
            scopeId: b.scopeKind === 'all' ? null : (b.scopeId ?? null),
            reviewerFocus: b.role === 'hq_reviewer' ? (b.reviewerFocus ?? null) : null,
            validTo: b.validTo ?? null,
            preset: preset ?? null,
            expiresAt,
            invitedBy: actor.userId,
          })
          .returning({ id: invitations.id });
        await audit(tx, actor, { action: 'invitation.created', entityType: 'invitation', entityId: row!.id, data: { role: b.role, scopeKind: b.scopeKind, preset: preset ?? null } });
        return row!;
      });
      // No email is sent from the pilot: the administrator shares the link securely.
      return { id: inv.id, link: `${config.APP_URL.replace(/\/$/, '')}/invite/${token}`, expiresAt };
    },
  );

  r.delete('/api/admin/invitations/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'users.manage');
    await db.transaction(async (tx) => {
      const [row] = await tx
        .update(invitations)
        .set({ revokedAt: new Date() })
        .where(and(eq(invitations.id, req.params.id), isNull(invitations.acceptedAt)))
        .returning({ id: invitations.id });
      if (!row) throw notFound();
      await audit(tx, actor, { action: 'invitation.revoked', entityType: 'invitation', entityId: row.id });
    });
    return { ok: true };
  });

  // --- Regions and brands ------------------------------------------------------------

  const RefInput = z.object({ code: z.string().trim().min(2).max(20).regex(/^[A-Z0-9_-]+$/i), name: z.string().trim().min(2).max(80) });

  for (const [path, table, label] of [
    ['regions', regions, 'region'],
    ['brands', brands, 'brand'],
  ] as const) {
    r.post(`/api/admin/${path}`, { schema: { body: RefInput } }, async (req) => {
      const actor = actorOf(req);
      requireGlobalPermission(actor, 'settings.manage');
      return db.transaction(async (tx) => {
        const exists = await tx.select({ id: table.id }).from(table).where(sql`upper(${table.code}) = ${req.body.code.toUpperCase()}`);
        if (exists.length) throw badRequest('That code is already used', { code: 'That code is already used' });
        const [row] = await tx.insert(table).values({ code: req.body.code.toUpperCase(), name: req.body.name }).returning();
        await audit(tx, actor, { action: `${label}.created`, entityType: label, entityId: row!.id, data: req.body });
        return row;
      });
    });
    r.patch(`/api/admin/${path}/:id`, { schema: { params: z.object({ id: uuid }), body: RefInput.partial() } }, async (req) => {
      const actor = actorOf(req);
      requireGlobalPermission(actor, 'settings.manage');
      return db.transaction(async (tx) => {
        const values = { ...req.body, ...(req.body.code ? { code: req.body.code.toUpperCase() } : {}) };
        const [row] = await tx.update(table).set(values).where(eq(table.id, req.params.id)).returning();
        if (!row) throw notFound();
        await audit(tx, actor, { action: `${label}.updated`, entityType: label, entityId: row.id, data: req.body });
        return row;
      });
    });
  }

  // --- Approval rules ---------------------------------------------------------------------

  const RuleInput = z
    .object({
      name: z.string().trim().min(2).max(120),
      appliesTo: z.enum(['any', ...OFFER_KINDS]).default('any'),
      minAmountCents: z.number().int().min(0),
      maxAmountCents: z.number().int().positive().nullable().optional(),
      approverId: uuid,
      mandate: z.string().max(500).nullable().optional(),
      active: z.boolean().default(true),
    })
    .refine((v) => v.maxAmountCents == null || v.maxAmountCents > v.minAmountCents, {
      path: ['maxAmountCents'],
      message: 'Upper limit must be above the lower limit',
    });

  r.get('/api/admin/approval-rules', async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'settings.manage');
    return db
      .select({ rule: approvalRules, approverName: users.name })
      .from(approvalRules)
      .leftJoin(users, eq(users.id, approvalRules.approverId))
      .orderBy(approvalRules.minAmountCents)
      .then((rows) => rows.map((x) => ({ ...x.rule, approverName: x.approverName })));
  });

  r.post('/api/admin/approval-rules', { schema: { body: RuleInput } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'settings.manage');
    await assertApprover(req.body.approverId);
    return db.transaction(async (tx) => {
      const [row] = await tx.insert(approvalRules).values({ ...req.body, maxAmountCents: req.body.maxAmountCents ?? null }).returning();
      await audit(tx, actor, { action: 'approval_rule.created', entityType: 'approval_rule', entityId: row!.id, data: req.body });
      return row;
    });
  });

  r.patch('/api/admin/approval-rules/:id', { schema: { params: z.object({ id: uuid }), body: RuleInput } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'settings.manage');
    await assertApprover(req.body.approverId);
    return db.transaction(async (tx) => {
      const [row] = await tx
        .update(approvalRules)
        .set({ ...req.body, maxAmountCents: req.body.maxAmountCents ?? null, updatedAt: new Date() })
        .where(eq(approvalRules.id, req.params.id))
        .returning();
      if (!row) throw notFound();
      await audit(tx, actor, { action: 'approval_rule.updated', entityType: 'approval_rule', entityId: row.id, data: req.body });
      return row;
    });
  });

  async function assertApprover(userId: string) {
    const rows = await db
      .select({ id: assignments.id })
      .from(assignments)
      .where(and(eq(assignments.userId, userId), inArray(assignments.role, ['hq_approver', 'owner']), isNull(assignments.revokedAt)));
    if (rows.length === 0) throw badRequest('The designated approver must hold the HQ approver role', { approverId: 'Not an HQ approver' });
  }

  // --- Diligence checklist templates ----------------------------------------------------------

  r.get('/api/admin/checklist-templates', async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'settings.manage');
    const templates = await db.select().from(checklistTemplates).orderBy(checklistTemplates.name);
    const items = await db.select().from(checklistTemplateItems).orderBy(checklistTemplateItems.sort);
    return templates.map((t) => ({ ...t, items: items.filter((i) => i.templateId === t.id) }));
  });

  const TemplateItem = z.object({
    title: z.string().trim().min(2).max(200),
    category: z.string().trim().min(2).max(60),
    requiredFor: z.enum(MILESTONES),
    waivable: z.boolean(),
    docClass: z.enum(DOC_CLASSES),
    perSite: z.boolean().default(false),
  });
  const TemplateInput = z.object({
    name: z.string().trim().min(2).max(120),
    dealModel: z.enum(DEAL_MODELS),
    active: z.boolean().default(true),
    items: z.array(TemplateItem).min(1).max(200),
  });

  r.post('/api/admin/checklist-templates', { schema: { body: TemplateInput } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'settings.manage');
    return db.transaction(async (tx) => {
      const { items, ...t } = req.body;
      const [tpl] = await tx.insert(checklistTemplates).values(t).returning();
      await tx.insert(checklistTemplateItems).values(items.map((i, idx) => ({ ...i, templateId: tpl!.id, sort: idx })));
      await audit(tx, actor, { action: 'checklist_template.created', entityType: 'checklist_template', entityId: tpl!.id });
      return tpl;
    });
  });

  r.put('/api/admin/checklist-templates/:id', { schema: { params: z.object({ id: uuid }), body: TemplateInput } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'settings.manage');
    return db.transaction(async (tx) => {
      const { items, ...t } = req.body;
      const [tpl] = await tx
        .update(checklistTemplates)
        .set({ ...t, updatedAt: new Date() })
        .where(eq(checklistTemplates.id, req.params.id))
        .returning();
      if (!tpl) throw notFound();
      // Deals keep the items they already copied; editing a template only affects new deals.
      await tx.delete(checklistTemplateItems).where(eq(checklistTemplateItems.templateId, tpl.id));
      await tx.insert(checklistTemplateItems).values(items.map((i, idx) => ({ ...i, templateId: tpl.id, sort: idx })));
      await audit(tx, actor, { action: 'checklist_template.updated', entityType: 'checklist_template', entityId: tpl.id });
      return tpl;
    });
  });

  // --- Document templates (offer, LOI, final agreement) -------------------------------------

  r.get('/api/admin/doc-templates', async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'settings.manage');
    return db.select().from(docTemplates).where(eq(docTemplates.active, true)).orderBy(docTemplates.kind);
  });

  r.put(
    '/api/admin/doc-templates/:kind',
    { schema: { params: z.object({ kind: z.enum([...OFFER_KINDS, 'privacy_form']) }), body: z.object({ name: z.string().trim().min(2).max(120), body: z.string().min(20).max(20000) }) } },
    async (req) => {
      const actor = actorOf(req);
      requireGlobalPermission(actor, 'settings.manage');
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(docTemplates)
          .where(and(eq(docTemplates.kind, req.params.kind), eq(docTemplates.active, true)));
        // A template change creates a new version; issued documents keep the version they used.
        if (current) await tx.update(docTemplates).set({ active: false }).where(eq(docTemplates.id, current.id));
        const [row] = await tx
          .insert(docTemplates)
          .values({ kind: req.params.kind, name: req.body.name, body: req.body.body, version: (current?.version ?? 0) + 1, updatedBy: actor.userId })
          .returning();
        await audit(tx, actor, { action: 'doc_template.updated', entityType: 'doc_template', entityId: row!.id, data: { kind: req.params.kind, version: row!.version } });
        return row;
      });
    },
  );

  // --- Audit log -------------------------------------------------------------------------------

  r.get(
    '/api/admin/audit',
    {
      schema: {
        querystring: z.object({
          entityType: z.string().max(40).optional(),
          entityId: z.string().max(80).optional(),
          actorId: uuid.optional(),
          before: z.coerce.number().int().optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
        }),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      requireGlobalPermission(actor, 'audit.view');
      const q = req.query;
      const conds = [
        q.entityType ? eq(auditEvents.entityType, q.entityType) : undefined,
        q.entityId ? eq(auditEvents.entityId, q.entityId) : undefined,
        q.actorId ? eq(auditEvents.actorId, q.actorId) : undefined,
        q.before ? lt(auditEvents.id, q.before) : undefined,
      ].filter(Boolean);
      const rows = await db
        .select({ event: auditEvents, actorName: users.name })
        .from(auditEvents)
        .leftJoin(users, eq(users.id, auditEvents.actorId))
        .where(conds.length ? and(...conds) : undefined)
        .orderBy(desc(auditEvents.id))
        .limit(q.limit);
      await db.transaction((tx) =>
        audit(tx, actor, { action: 'audit.viewed', entityType: 'audit', data: { filters: q } }),
      );
      return rows.map((x) => ({ ...x.event, actorName: x.actorName }));
    },
  );

  // Exposed for other modules (e.g. the user picker).
  void inArray;
}
