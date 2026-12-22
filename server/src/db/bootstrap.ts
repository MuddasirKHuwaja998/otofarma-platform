import { ITALIAN_REGIONS, tidyName } from '@oto/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { AppConfig } from '../config.js';
import { newToken, sha256 } from '../lib/platform.js';
import { ensureDefaultIntakeLink } from '../modules/intake/routes.js';
import type { Db } from './client.js';
import { brands, docTemplates, invitations, regions, users } from './schema.js';
import { DOC_TEMPLATES, seedReferenceData } from './seed.js';

type Log = (msg: string) => void;

/**
 * Runs at every start and only adds what is missing, so it is safe to repeat:
 *  - a new real installation gets Italy's regions, the brands, the checklists and document templates;
 *  - templates and the general client-form link added in later versions appear in older databases too;
 *  - while nobody can sign in yet, a one-time link for the first administrator is written to the log.
 */
export async function bootstrap(db: Db, config: AppConfig, log: Log): Promise<void> {
  await db.transaction(async (tx) => {
    const [{ n: regionCount }] = (await tx.select({ n: sql<number>`count(*)::int` }).from(regions)) as [{ n: number }];
    if (regionCount === 0) {
      await tx.insert(regions).values([...ITALIAN_REGIONS]);
      await tx.insert(brands).values([
        { code: 'OTO', name: 'Otofarma' },
        { code: 'ODI', name: 'Odiens' },
      ]);
      await seedReferenceData(tx, null);
      log('Reference data created: regions, brands, checklists and document templates.');
    }
    for (const [kind, t] of Object.entries(DOC_TEMPLATES)) {
      const [has] = await tx.select({ id: docTemplates.id }).from(docTemplates).where(eq(docTemplates.kind, kind)).limit(1);
      if (!has) await tx.insert(docTemplates).values({ kind, name: t.name, body: t.body });
    }
    await ensureDefaultIntakeLink(tx);
    // Names saved before they were tidied on entry ("muddsir_khuwaja", "ANNA FERRARO") read as names everywhere.
    const fixed = await tidyStaffNames(tx);
    if (fixed) log(`Tidied ${fixed} staff name(s).`);
  });

  const [{ n: userCount }] = (await db.select({ n: sql<number>`count(*)::int` }).from(users)) as [{ n: number }];
  if (userCount > 0) return;
  if (!config.ADMIN_EMAIL) {
    log('No accounts yet. Set ADMIN_EMAIL (and ADMIN_NAME) and restart to receive the link that creates the first administrator.');
    return;
  }
  // A fresh link at every start until it is used; older unused ones stop working.
  const token = newToken();
  await db.transaction(async (tx) => {
    await tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt), sql`lower(${invitations.email}) = ${config.ADMIN_EMAIL!.toLowerCase()}`));
    await tx.insert(invitations).values({
      email: config.ADMIN_EMAIL!,
      name: config.ADMIN_NAME,
      tokenHash: sha256(token),
      role: 'hq_admin',
      scopeKind: 'all',
      expiresAt: new Date(Date.now() + 7 * 86_400_000),
    });
  });
  const url = `${config.APP_URL.replace(/\/$/, '')}/invite/${token}`;
  log('');
  log('================================================================================');
  log(' FIRST ADMINISTRATOR: open this link to create your account (valid 7 days, one use)');
  log(` ${url}`);
  if (config.NODE_ENV === 'production' && /localhost|127\.0\.0\.1/.test(config.APP_URL)) {
    log(' (Set APP_URL to the public address. Until then, open your public address followed by');
    log(`  /invite/${token} )`);
  }
  log('================================================================================');
  log('');
}

/** Rewrites staff and invitation names that look like usernames, emails or capitals; names typed with care stay. */
async function tidyStaffNames(tx: Parameters<Parameters<Db['transaction']>[0]>[0]): Promise<number> {
  let n = 0;
  const looksRaw = sql`(name ~ '[_@0-9]' or name = lower(name) or name = upper(name) or name ~ '\\s{2,}' or name <> btrim(name))`;
  for (const u of await tx.select({ id: users.id, name: users.name }).from(users).where(looksRaw)) {
    const tidy = tidyName(u.name);
    if (tidy && tidy !== u.name) {
      await tx.update(users).set({ name: tidy }).where(eq(users.id, u.id));
      n++;
    }
  }
  for (const i of await tx.select({ id: invitations.id, name: invitations.name }).from(invitations).where(and(isNull(invitations.acceptedAt), looksRaw))) {
    const tidy = tidyName(i.name);
    if (tidy && tidy !== i.name) await tx.update(invitations).set({ name: tidy }).where(eq(invitations.id, i.id));
  }
  return n;
}
