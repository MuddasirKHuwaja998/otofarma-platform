import { sql } from 'drizzle-orm';
import { buildApp } from './app.js';
import { loadConfig, loadDotEnv } from './config.js';
import { createDb } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { bootstrap } from './db/bootstrap.js';
import { seedDemo } from './db/seed.js';
import { users } from './db/schema.js';
import { startReminderJob } from './jobs/reminders.js';

async function main() {
  loadDotEnv();
  const config = loadConfig();
  const { db, close } = createDb(config.DATABASE_URL, config.DATABASE_SSL);

  if (config.RUN_MIGRATIONS) await runMigrations(db);

  if (config.DEMO_SEED) {
    const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(users)) as [{ n: number }];
    if (n === 0) await seedDemo(db, config.TIME_ZONE);
  }
  await bootstrap(db, config, (msg) => console.log(msg));
  if (!config.MFA_REQUIRED && !config.DEMO_MODE) {
    console.log('Note: MFA_REQUIRED=false, so two-step sign-in is optional. Turn it back on before the platform holds sensitive deals.');
  }

  const app = await buildApp(db, config);
  const stopJobs = startReminderJob(db, config.TIME_ZONE, (msg, err) => app.log.error({ err }, msg));

  const shutdown = async (signal: string) => {
    app.log.info(`Received ${signal}, shutting down`);
    stopJobs();
    await app.close();
    await close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: config.PORT, host: config.HOST });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
