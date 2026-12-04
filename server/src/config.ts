import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/**
 * Loads the repository's .env file for local runs (dev, `npm start`, the db scripts).
 * Values already set in the environment win, and nothing happens when there is no file (Render).
 */
export function loadDotEnv(): void {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.env');
  if (fs.existsSync(file)) process.loadEnvFile(file);
}

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_SSL: bool,
  APP_URL: z.string().default('http://localhost:5173'),
  SESSION_SECRET: z.string().min(16).default('dev-only-secret-change-me-please'),
  SESSION_DAYS: z.coerce.number().int().positive().default(7),
  /** Demo mode: shows demo accounts on the sign-in page and lets privileged users skip MFA enrolment. */
  DEMO_MODE: bool,
  /**
   * Two-step sign-in (authenticator app) for privileged roles (brief section 10). Off by default so people
   * sign in with email and password only; set to "true" to require it again.
   */
  MFA_REQUIRED: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  /** Seed fictional demo data on first start when the database is empty. */
  DEMO_SEED: bool,
  /** Real installations: who receives the one-time link to create the first administrator account. */
  ADMIN_EMAIL: z.string().email().optional().or(z.literal('').transform(() => undefined)),
  ADMIN_NAME: z.string().trim().transform((v) => v || 'Amministratore').default('Amministratore'),
  /** Run database migrations automatically at start-up. */
  RUN_MIGRATIONS: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  MAX_UPLOAD_MB: z.coerce.number().int().positive().default(10),
  /**
   * Outgoing email through Brevo's web API (HTTPS, so it also works where SMTP ports are blocked).
   * Without a key the platform still works: links are copied or shared by hand instead of emailed.
   */
  BREVO_API_KEY: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
  /** The sender address, verified in Brevo (for example miko.cataldo@odiens.it). */
  MAIL_FROM: z.string().trim().email().optional().or(z.literal('').transform(() => undefined)),
  MAIL_FROM_NAME: z.string().trim().transform((v) => v || 'Otofarma').default('Otofarma'),
  TIME_ZONE: z.string().default('Europe/Rome'),
  LOG_LEVEL: z.string().default('info'),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  // Hosting platforms that publish the service's public address: use it unless APP_URL is set.
  const platformUrl = env.RENDER_EXTERNAL_URL || env.ZEABUR_WEB_URL || (env.SPACE_HOST ? `https://${env.SPACE_HOST}` : undefined);
  const parsed = EnvSchema.safeParse({ ...env, APP_URL: env.APP_URL || platformUrl || undefined });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid configuration: ${issues}`);
  }
  const cfg = parsed.data;
  if (cfg.NODE_ENV === 'production' && cfg.SESSION_SECRET === 'dev-only-secret-change-me-please') {
    throw new Error('SESSION_SECRET must be set in production');
  }
  return cfg;
}
