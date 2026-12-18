import { and, eq, isNull, ne } from 'drizzle-orm';
import type { Tx } from '../../db/client.js';
import { assignments } from '../../db/schema.js';
import type { Actor } from '../../lib/access.js';
import { audit } from '../../lib/platform.js';

/**
 * Owner includes every head-office area, and shop view covers every shop, so an Owner keeps no other role
 * (Miko, December 2026: "one person, one clear access"). The other roles are retired, kept in history and audited.
 * Returns the roles that were retired.
 */
export async function retireRolesIncludedInOwner(tx: Tx, userId: string, actor: Actor | null): Promise<string[]> {
  const retired = await tx
    .update(assignments)
    .set({ revokedAt: new Date(), revokedBy: actor?.userId ?? null })
    .where(and(eq(assignments.userId, userId), ne(assignments.role, 'owner'), isNull(assignments.revokedAt)))
    .returning({ id: assignments.id, role: assignments.role });
  for (const a of retired) {
    await audit(tx, actor, {
      action: 'assignment.revoked',
      entityType: 'assignment',
      entityId: a.id,
      summary: 'Included in Owner',
      actorId: actor ? undefined : userId,
      data: { userId, role: a.role, reason: 'included_in_owner' },
    });
  }
  return [...new Set(retired.map((a) => a.role))];
}

/** True when the person already holds Owner (any active Owner assignment). */
export async function holdsOwner(tx: Tx, userId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: assignments.id })
    .from(assignments)
    .where(and(eq(assignments.userId, userId), eq(assignments.role, 'owner'), isNull(assignments.revokedAt)))
    .limit(1);
  return !!row;
}
