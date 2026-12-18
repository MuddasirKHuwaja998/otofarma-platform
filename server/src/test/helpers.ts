import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { DEMO_PASSWORD } from '../auth/routes.js';
import { loadConfig, type AppConfig } from '../config.js';
import { createDb, type DbHandle } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { seedDemo } from '../db/seed.js';
import { computeCodiceFiscale } from '@oto/shared';
import type { Mailer } from '../lib/mailer.js';

export interface TestCtx {
  app: FastifyInstance;
  handle: DbHandle;
  config: AppConfig;
  close: () => Promise<void>;
}

/** Fresh database, migrations, fictional demo data and an app instance. */
export async function setup(overrides: Partial<Record<string, string>> = {}, opts: { seed?: boolean; mailer?: Mailer } = {}): Promise<TestCtx> {
  const config = loadConfig({ ...process.env, ...overrides });
  // Tests wipe the database they run against: refuse anything not clearly named as a test database.
  if (!/test/i.test(new URL(config.DATABASE_URL).pathname)) {
    throw new Error(`Refusing to run tests against "${new URL(config.DATABASE_URL).pathname.slice(1)}": the database name must contain "test"`);
  }
  const handle = createDb(config.DATABASE_URL, false);
  await handle.db.execute(sql`drop schema if exists public cascade`);
  await handle.db.execute(sql`drop schema if exists drizzle cascade`);
  await handle.db.execute(sql`create schema public`);
  await runMigrations(handle.db);
  if (opts.seed !== false) await seedDemo(handle.db, config.TIME_ZONE);
  const app = await buildApp(handle.db, config, { mailer: opts.mailer });
  await app.ready();
  return {
    app,
    handle,
    config,
    close: async () => {
      await app.close();
      await handle.close();
    },
  };
}

export const demoEmail = (key: string) => `${key}@demo.otofarma.test`;

export interface Client {
  cookie: string;
  get: (url: string) => Promise<Res>;
  post: (url: string, body?: unknown, headers?: Record<string, string>) => Promise<Res>;
  patch: (url: string, body?: unknown) => Promise<Res>;
  put: (url: string, body?: unknown) => Promise<Res>;
  del: (url: string) => Promise<Res>;
  upload: (url: string, file: { name: string; content: Buffer }, fields?: Record<string, string>, method?: 'POST' | 'PUT') => Promise<Res>;
}

export interface Res {
  status: number;
  body: any;
  headers: Record<string, unknown>;
  raw: Buffer;
}

function wrap(r: { statusCode: number; body: string; rawPayload: Buffer; headers: Record<string, unknown> }): Res {
  let body: unknown = r.body;
  try {
    body = JSON.parse(r.body);
  } catch {
    /* not JSON */
  }
  return { status: r.statusCode, body, headers: r.headers, raw: r.rawPayload };
}

export function client(app: FastifyInstance, cookie = ''): Client {
  const base = { cookie, 'x-requested-with': 'oto' } as Record<string, string>;
  const send = async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
    wrap(
      (await app.inject({
        method: method as 'GET',
        url,
        headers: { ...base, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
        payload: body === undefined ? undefined : JSON.stringify(body),
      })) as never,
    );
  return {
    cookie,
    get: (url) => send('GET', url),
    post: (url, body, headers) => send('POST', url, body ?? {}, headers),
    patch: (url, body) => send('PATCH', url, body ?? {}),
    put: (url, body) => send('PUT', url, body ?? {}),
    del: (url) => send('DELETE', url),
    upload: async (url, file, fields = {}, method = 'POST') => {
      const boundary = '----otoTestBoundary' + Math.random().toString(16).slice(2);
      const parts: Buffer[] = [];
      for (const [k, v] of Object.entries(fields)) {
        parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
      }
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: application/octet-stream\r\n\r\n`));
      parts.push(file.content);
      parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
      return wrap(
        (await app.inject({
          method,
          url,
          headers: { ...base, 'content-type': `multipart/form-data; boundary=${boundary}` },
          payload: Buffer.concat(parts),
        })) as never,
      );
    },
  };
}

export async function login(app: FastifyInstance, key: string, password = DEMO_PASSWORD): Promise<Client> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'oto' },
    payload: JSON.stringify({ email: demoEmail(key), password }),
  });
  if (res.statusCode !== 200) throw new Error(`Login failed for ${key}: ${res.statusCode} ${res.body}`);
  const setCookie = res.headers['set-cookie'];
  const raw = Array.isArray(setCookie) ? setCookie[0]! : String(setCookie);
  return client(app, raw.split(';')[0]!);
}

export const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

export async function dealByName(c: Client, name: string) {
  const res = await c.get(`/api/deals?q=${encodeURIComponent(name)}`);
  const d = (res.body as any[]).find((x) => x.name === name);
  if (!d) throw new Error(`Deal ${name} not visible`);
  return d;
}

/** A drawn signature good enough for the pad's check (a wavy line across the box). */
export const SIGNATURE = { width: 600, height: 200, strokes: [Array.from({ length: 40 }, (_, i) => [30 + i * 13, 100 + Math.round(Math.sin(i / 3) * 30)] as [number, number])] };

/**
 * A complete patient registration (Miko, December 2026): identity with its codice fiscale worked out, consents and a
 * signature on the screen. Born in Napoli (F839) in the year that gives the age asked for.
 */
export function patientBody(firstName: string, lastName: string, phone: string, age: number, opts: { sex?: 'M' | 'F'; signature?: 'screen' | 'paper'; placeCode?: string } = {}) {
  const sex = opts.sex ?? (/a$/i.test(firstName) && !/^(luca|andrea|nicola)$/i.test(firstName) ? 'F' : 'M');
  const birthDate = `${new Date().getFullYear() - age}-01-01`;
  const placeCode = opts.placeCode ?? 'F839';
  const taxCode = computeCodiceFiscale({ lastName, firstName, sex, birthDate, placeCode })!;
  return {
    firstName,
    lastName,
    phone,
    sex,
    birthDate,
    birthPlaceCode: placeCode,
    taxCode,
    consent: { privacy: true, health: true },
    signature: opts.signature === 'paper' ? { method: 'paper' as const } : { method: 'screen' as const, strokes: SIGNATURE },
  };
}
