import { migrate } from 'drizzle-orm/node-postgres/migrator';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './client.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Migrations folder sits at server/drizzle both in source (src/db) and build (dist/db) layouts. */
export const MIGRATIONS_DIR = path.resolve(here, '..', '..', 'drizzle');

export async function runMigrations(db: Db): Promise<void> {
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
}
