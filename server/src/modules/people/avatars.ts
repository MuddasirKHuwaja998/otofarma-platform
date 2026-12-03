import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import { intakeLinks, userAvatars, users } from '../../db/schema.js';
import { requireGlobalPermission } from '../../lib/access.js';
import { badRequest, notFound, unauthorized } from '../../lib/errors.js';
import { audit } from '../../lib/platform.js';

/** Photos are resized in the browser before upload (192 px), so a real one is a few tens of KB. */
export const AVATAR_MAX_BYTES = 512 * 1024;

const IMAGE_TYPES: { type: string; matches: (b: Buffer) => boolean }[] = [
  { type: 'image/jpeg', matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/png', matches: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: 'image/webp', matches: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
];

/** The content type of a photo, read from its bytes (never from the file name or the browser's claim). */
export function avatarContentType(b: Buffer): string | null {
  return IMAGE_TYPES.find((t) => t.matches(b))?.type ?? null;
}

/** Versioned address: a new photo gets a new URL, so browsers can keep each one for good. */
export const avatarUrl = (userId: string, updatedAt: Date) => `/api/users/${userId}/avatar?v=${updatedAt.getTime()}`;

/** Photo addresses for the given people (or everyone), without reading the photos themselves. */
export async function avatarUrls(db: Tx, userIds?: string[]): Promise<Map<string, string>> {
  if (userIds && userIds.length === 0) return new Map();
  const rows = await db
    .select({ userId: userAvatars.userId, updatedAt: userAvatars.updatedAt })
    .from(userAvatars)
    .where(userIds ? inArray(userAvatars.userId, userIds) : undefined);
  return new Map(rows.map((r) => [r.userId, avatarUrl(r.userId, r.updatedAt)]));
}

export async function saveAvatar(db: Tx, userId: string, content: Buffer): Promise<string> {
  if (content.length === 0) throw badRequest('Choose a photo');
  if (content.length > AVATAR_MAX_BYTES) throw badRequest('The photo is too large');
  const contentType = avatarContentType(content);
  if (!contentType) throw badRequest('Use a JPG, PNG or WebP photo');
  const updatedAt = new Date();
  await db
    .insert(userAvatars)
    .values({ userId, contentType, content, updatedAt })
    .onConflictDoUpdate({ target: userAvatars.userId, set: { contentType, content, updatedAt } });
  return avatarUrl(userId, updatedAt);
}

export function registerAvatarRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  // Anyone signed in sees colleagues' photos. In demo mode the sign-in page shows them too.
  r.get('/api/users/:id/avatar', { schema: { params: z.object({ id: z.string().uuid() }) } }, async (req, reply) => {
    if (!req.actor && !config.DEMO_MODE) {
      const [link] = await db.select({ id: intakeLinks.id }).from(intakeLinks).where(and(eq(intakeLinks.ownerId, req.params.id), eq(intakeLinks.active, true)));
      if (!link) throw unauthorized();
    }
    const [row] = await db.select().from(userAvatars).where(eq(userAvatars.userId, req.params.id));
    if (!row) throw notFound();
    return reply
      .type(row.contentType)
      .header('cache-control', `${config.DEMO_MODE ? 'public' : 'private'}, max-age=31536000, immutable`)
      .header('content-disposition', 'inline')
      .send(row.content);
  });

  r.put('/api/me/avatar', async (req) => {
    const actor = actorOf(req);
    const part = await req.file({ limits: { fileSize: AVATAR_MAX_BYTES + 1 } });
    if (!part) throw badRequest('Choose a photo');
    let buffer: Buffer;
    try {
      buffer = await part.toBuffer();
    } catch (e) {
      if ((e as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') throw badRequest('The photo is too large');
      throw e;
    }
    if (part.file.truncated) throw badRequest('The photo is too large');
    const url = await db.transaction(async (tx) => {
      const u = await saveAvatar(tx, actor.userId, buffer);
      await audit(tx, actor, { action: 'user.avatar_changed', entityType: 'user', entityId: actor.userId, data: { bytes: buffer.length } });
      return u;
    });
    return { avatarUrl: url };
  });

  r.delete('/api/me/avatar', async (req) => {
    const actor = actorOf(req);
    await db.transaction(async (tx) => {
      await tx.delete(userAvatars).where(eq(userAvatars.userId, actor.userId));
      await audit(tx, actor, { action: 'user.avatar_removed', entityType: 'user', entityId: actor.userId });
    });
    return { ok: true };
  });

  // Administrators can take down a photo that should not be there.
  r.delete('/api/admin/users/:id/avatar', { schema: { params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const actor = actorOf(req);
    requireGlobalPermission(actor, 'users.manage');
    await db.transaction(async (tx) => {
      const [u] = await tx.select({ id: users.id }).from(users).where(eq(users.id, req.params.id));
      if (!u) throw notFound();
      await tx.delete(userAvatars).where(eq(userAvatars.userId, u.id));
      await audit(tx, actor, { action: 'user.avatar_removed', entityType: 'user', entityId: u.id });
    });
    return { ok: true };
  });
}
