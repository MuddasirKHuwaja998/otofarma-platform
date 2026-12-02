import { loadConfig, loadDotEnv } from '../config.js';
import { createDb } from './client.js';
import { runMigrations } from './migrate.js';
import { seedDemo } from './seed.js';

loadDotEnv();
const config = loadConfig();
const { db, close } = createDb(config.DATABASE_URL, config.DATABASE_SSL);
await runMigrations(db);
await seedDemo(db, config.TIME_ZONE);
await close();
console.log('Demo data seeded');
