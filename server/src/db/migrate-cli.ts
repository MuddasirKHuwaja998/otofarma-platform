import { loadConfig, loadDotEnv } from '../config.js';
import { createDb } from './client.js';
import { runMigrations } from './migrate.js';

loadDotEnv();
const config = loadConfig();
const { db, close } = createDb(config.DATABASE_URL, config.DATABASE_SSL);
await runMigrations(db);
await close();
console.log('Migrations applied');
