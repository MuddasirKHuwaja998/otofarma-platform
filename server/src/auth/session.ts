import { and, eq, gt, gte, isNull, lte, or } from 'drizzle-orm';
import type { ReviewerFocus, Role, ScopeKind } from '@oto/shared';
import type { Db, Tx } from '../db/client.js';
import { assignments, sessions, users } from '../db/schema.js';
import { withShopView, type ActiveAssignment, type Actor } from '../lib/access.js';
import { newToken, sha256, todayIn } from '../lib/platform.js';

export const SESSION_COOKIE = 'oto_sid';

export interface SessionContext {
  timeZone: string;
  sessionDays: number;
}

/** Assignments in force today: started, not ended, not revoked (revocation applies on the next request). */
export async function loadActiveAssignments(db: Db | Tx, userId: string, timeZone: string): Promise<ActiveAssignment[]> {
  const today = todayIn(timeZone);
  const rows = await db
    .select()
    .from(assignments)
    .where(
      and(
        eq(assignments.userId, userId),
        isNull(assignments.revokedAt),
        lte(assignments.validFrom, today),
        or(isNull(assignments.validTo), gte(assignments.validTo, today)),
      ),
    );
  return rows.map((r) => ({
    id: r.id,
    role: r.role as Role,
    scopeKind: r.scopeKind as ScopeKind,
    scopeId: r.scopeId,
    reviewerFocus: (r.reviewerFocus as ReviewerFocus | null) ?? null,
    validTo: r.validTo,
  }));
}

export async function createSession(
  db: Db | Tx,
  userId: string,
  opts: { mfaVerified: boolean; ip: string | null; userAgent: string | null; days: number },
): Promise<string> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + opts.days * 24 * 3600 * 1000);
  await db.insert(sessions).values({
    id: sha256(token),
    userId,
    mfaVerified: opts.mfaVerified,
    ip: opts.ip,
    userAgent: opts.userAgent?.slice(0, 300) ?? null,
    expiresAt,
  });
  return token;
}

export async function destroySession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sha256(token)));
}

/**
 * Resolves the signed-in person for a request. Runs on every request, so disabling a user,
 * deleting their sessions or revoking an assignment takes effect immediately (brief section 1).
 */
export async function resolveActor(
  db: Db,
  token: string | undefined,
  ctx: SessionContext & { ip: string | null; requestId: string },
): Promise<Actor | null> {
  if (!token) return null;
  const sid = sha256(token);
  const [row] = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, sid), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!row || row.user.status !== 'active') return null;

  // Touch the session at most once a minute to keep writes low.
  if (Date.now() - row.session.lastSeenAt.getTime() > 60_000) {
    await db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, sid));
  }

  const stored = await loadActiveAssignments(db, row.user.id, ctx.timeZone);
  const active = withShopView(stored, row.session.shopViewLocationId);
  // Only an Owner keeps a shop view; for anyone else (or once Owner is removed) it is simply ignored.
  const shopViewLocationId = active.length > stored.length ? row.session.shopViewLocationId : null;
  return {
    userId: row.user.id,
    name: row.user.name,
    email: row.user.email,
    locale: row.user.locale,
    sessionId: sid,
    mfaEnabled: row.user.mfaEnabled,
    mfaVerified: row.session.mfaVerified,
    // In shop view, the opened shop is the one every shop screen works in.
    activeLocationId: shopViewLocationId ?? row.session.activeLocationId,
    shopViewLocationId,
    assignments: active,
    ip: ctx.ip,
    requestId: ctx.requestId,
  };
}
