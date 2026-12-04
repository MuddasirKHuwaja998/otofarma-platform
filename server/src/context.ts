import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { AppConfig } from './config.js';
import type { Db } from './db/client.js';
import type { Actor } from './lib/access.js';
import type { Mailer } from './lib/mailer.js';
import { unauthorized } from './lib/errors.js';

export interface AppContext {
  db: Db;
  config: AppConfig;
  mailer: Mailer;
}

declare module 'fastify' {
  interface FastifyRequest {
    actor: Actor | null;
  }
}

export type App = FastifyInstance;

export function typed(app: FastifyInstance) {
  return app.withTypeProvider<ZodTypeProvider>();
}

export type TypedApp = ReturnType<typeof typed>;

/** The signed-in actor for a request, or a 401. */
export function actorOf(req: FastifyRequest): Actor {
  if (!req.actor) throw unauthorized();
  return req.actor;
}

/** Idempotency key header, when the client sent one. */
export function idempotencyKey(req: FastifyRequest): string | undefined {
  const v = req.headers['idempotency-key'];
  return typeof v === 'string' && v.length > 0 && v.length <= 200 ? v : undefined;
}
