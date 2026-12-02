import { createHash, randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Db, Tx } from '../db/client.js';
import { auditEvents, idempotencyKeys, notifications } from '../db/schema.js';
import type { Actor } from './access.js';
import { conflict } from './errors.js';

// ---------------------------------------------------------------------------
// Tokens

export function newToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

// ---------------------------------------------------------------------------
// Dates (stored in UTC, business dates computed in the configured zone)

export function todayIn(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return parts; // en-CA formats as YYYY-MM-DD
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Audit

export interface AuditInput {
  action: string;
  entityType: string;
  entityId?: string | null;
  dealId?: string | null;
  summary?: string;
  data?: Record<string, unknown>;
  /** For events before a session exists (sign-in, accepting an invitation): who it was and from where. */
  actorId?: string | null;
  ip?: string | null;
}

/** Writes an audit event inside the caller's transaction, so the change and its record commit together. */
export async function audit(tx: Tx, actor: Actor | null, input: AuditInput): Promise<void> {
  await tx.insert(auditEvents).values({
    actorId: actor?.userId ?? input.actorId ?? null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    dealId: input.dealId ?? null,
    summary: input.summary ?? null,
    data: input.data ?? null,
    ip: actor?.ip ?? input.ip ?? null,
    requestId: actor?.requestId ?? null,
  });
}

// ---------------------------------------------------------------------------
// Notifications (in-app; one per user per event key, so repeats are suppressed)

export interface NotifyInput {
  kind: string;
  title: string;
  body?: string;
  link?: string;
  eventKey: string;
  /** Values for the web app to phrase the notification in the reader's language (title stays as an English fallback). */
  params?: Record<string, string | number>;
}

export async function notify(tx: Tx, userId: string, input: NotifyInput): Promise<void> {
  await tx
    .insert(notifications)
    .values({ userId, kind: input.kind, title: input.title, body: input.body ?? null, link: input.link ?? null, eventKey: input.eventKey, params: input.params ?? null })
    .onConflictDoNothing();
}

// ---------------------------------------------------------------------------
// Optimistic locking

export function assertLockVersion(current: number, expected: number | undefined): void {
  if (expected !== undefined && expected !== current) {
    throw conflict(undefined, { currentVersion: current });
  }
}

// ---------------------------------------------------------------------------
// Idempotency (brief section 9: closing, dispatch, receipt and other repeatable actions)

export interface CommandResult<T> {
  status: number;
  body: T;
}

/**
 * Runs a command once per idempotency key. A repeat with the same key returns the original
 * result without running the command again; the business change, its audit event and the key
 * are stored in one transaction.
 */
export async function runIdempotent<T>(
  db: Db,
  actor: Actor,
  route: string,
  key: string | undefined,
  command: (tx: Tx) => Promise<CommandResult<T>>,
): Promise<CommandResult<T>> {
  if (!key) return db.transaction(command);
  const lookup = async () =>
    db
      .select()
      .from(idempotencyKeys)
      .where(and(eq(idempotencyKeys.key, key), eq(idempotencyKeys.userId, actor.userId)))
      .limit(1);
  const [existing] = await lookup();
  if (existing) {
    if (existing.route !== route) throw conflict('This idempotency key was already used for a different action');
    return { status: existing.statusCode, body: existing.response as T };
  }
  try {
    return await db.transaction(async (tx) => {
      const result = await command(tx);
      await tx.insert(idempotencyKeys).values({
        key,
        userId: actor.userId,
        route,
        statusCode: result.status,
        response: result.body as unknown as Record<string, unknown>,
      });
      return result;
    });
  } catch (err) {
    // A concurrent duplicate committed first: return its stored result.
    const [stored] = await lookup();
    if (stored && stored.route === route) return { status: stored.statusCode, body: stored.response as T };
    throw err;
  }
}
