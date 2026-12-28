import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyError } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import { createMailer, type Mailer } from './lib/mailer.js';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import type { AppConfig } from './config.js';
import type { AppContext } from './context.js';
import type { Db } from './db/client.js';
import { needsMfaEnrolment, registerAuthRoutes } from './auth/routes.js';
import { resolveActor, SESSION_COOKIE } from './auth/session.js';
import { AppError } from './lib/errors.js';
import { registerAdminRoutes } from './modules/admin/routes.js';
import { registerDealExport } from './modules/deals/export.js';
import { registerDealRoutes } from './modules/deals/routes.js';
import { registerOfferRoutes } from './modules/offers/routes.js';
import { registerAvatarRoutes } from './modules/people/avatars.js';
import { registerInviteRoutes } from './modules/intake/invites.js';
import { registerIntakeRoutes } from './modules/intake/routes.js';
import { registerWorkspaceRoutes } from './modules/workspace/routes.js';
import { registerCatalogueRoutes } from './modules/supplies/catalogue.js';
import { registerCentreRoutes } from './modules/supplies/centre.js';
import { registerClinicalRoutes } from './modules/care/clinical.js';
import { registerReservationRoutes } from './modules/reservations/routes.js';
import { registerSalesRoutes } from './modules/sales/routes.js';
import { registerCommissionRoutes } from './modules/commissions/routes.js';
import { registerBuyingRoutes } from './modules/buying/routes.js';
import { registerShopViewRoutes } from './modules/shopview/routes.js';
import { registerPlaceRoutes } from './modules/care/places.js';
import { registerVisionRoutes } from './modules/care/vision.js';
import { registerCheckupRoutes } from './modules/care/checkups.js';
import { registerAssistantRoutes } from './modules/assistant/routes.js';
import { registerAgendaRoutes } from './modules/telemed/agenda.js';
import { registerTelemedChargeRoutes } from './modules/telemed/charges.js';
import { registerFacilityDashboard } from './modules/care/dashboard.js';
import { registerPatientRoutes } from './modules/care/patients.js';
import { registerScreeningRoutes } from './modules/care/screenings.js';
import { registerTeleRoutes } from './modules/care/tele.js';
import { registerLocationRoutes } from './modules/supplies/locations.js';
import { registerRequestRoutes } from './modules/supplies/requests.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Requests allowed before MFA is completed (sign-in, MFA itself, session, sign-out). */
// The public client form needs no session at all.
const MFA_OPEN_PATHS = ['/api/auth/', '/api/me/preferences', '/api/health', '/api/meta', '/api/public/'];

export async function buildApp(db: Db, config: AppConfig, deps: { mailer?: Mailer } = {}) {
  const app = Fastify({
    logger:
      config.NODE_ENV === 'test'
        ? false
        : {
            level: config.LOG_LEVEL,
            // Keep personal data out of logs (brief section 10).
            redact: ['req.headers.cookie', 'req.headers.authorization', 'req.body.password', 'req.body.email'],
          },
    trustProxy: true,
    genReqId: () => randomUUID(),
    bodyLimit: 2 * 1024 * 1024,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  });
  await app.register(cookie, { secret: config.SESSION_SECRET });
  await app.register(rateLimit, { global: false });
  await app.register(multipart, { limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 20 } });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Otofarma Platform API',
        description:
          'Acquisition and franchise platform. All commands check permissions and workflow state on the server. ' +
          'Repeatable commands accept an Idempotency-Key header. Updates accept a lockVersion and answer 409 when the record changed.',
        version: '1.0.0',
      },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/api/docs' });

  app.decorateRequest('actor', null);

  // Resolve the signed-in person on every API request.
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/') || req.url.startsWith('/api/docs')) return;

    // CSRF defence: state-changing API calls must carry the app's custom header,
    // which a cross-site form or image cannot send.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-requested-with'] !== 'oto') {
      return reply.code(403).send({ error: { code: 'csrf', message: 'Missing request header' } });
    }

    req.actor = await resolveActor(db, req.cookies[SESSION_COOKIE], {
      timeZone: config.TIME_ZONE,
      sessionDays: config.SESSION_DAYS,
      ip: req.ip,
      requestId: req.id,
    });

    const actor = req.actor;
    if (!actor) return;
    const open = MFA_OPEN_PATHS.some((p) => req.url.startsWith(p)) || (config.NODE_ENV === 'test' && req.url.startsWith('/api/test/'));
    if (open) return;
    if (!config.MFA_REQUIRED) return;
    if (actor.mfaEnabled && !actor.mfaVerified) {
      return reply.code(401).send({ error: { code: 'mfa_required', message: 'Enter the code from your authenticator app' } });
    }
    if (needsMfaEnrolment(actor, config.DEMO_MODE)) {
      return reply.code(403).send({ error: { code: 'mfa_enrolment_required', message: 'Turn on two-step sign-in to continue' } });
    }
  });

  app.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.status).send({ error: { code: err.code, message: err.message, fields: err.fields, details: err.details } });
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      const fields: Record<string, string> = {};
      for (const issue of err.validation) {
        const p = (issue.instancePath ?? '').replace(/^\//, '').replace(/\//g, '.');
        if (p && !fields[p]) fields[p] = issue.message ?? 'Invalid value';
      }
      return reply.code(400).send({ error: { code: 'invalid', message: 'Some fields need attention', fields } });
    }
    if ((err as FastifyError).code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.code(413).send({ error: { code: 'too_large', message: `Files can be up to ${config.MAX_UPLOAD_MB} MB` } });
    }
    const status = (err as FastifyError).statusCode ?? 500;
    if (status >= 500) req.log.error({ err }, 'Unhandled error');
    return reply
      .code(status)
      .send({ error: { code: status === 429 ? 'rate_limited' : 'error', message: status >= 500 ? 'Something went wrong. Try again.' : err.message } });
  });

  const ctx: AppContext = { db, config, mailer: deps.mailer ?? createMailer(config) };
  app.get('/api/health', async () => ({ ok: true, time: new Date().toISOString() }));
  registerAuthRoutes(app, ctx);
  registerAdminRoutes(app, ctx);
  registerDealRoutes(app, ctx);
  registerDealExport(app, ctx);
  registerOfferRoutes(app, ctx);
  registerWorkspaceRoutes(app, ctx);
  registerAvatarRoutes(app, ctx);
  registerIntakeRoutes(app, ctx);
  registerInviteRoutes(app, ctx);
  registerLocationRoutes(app, ctx);
  registerCatalogueRoutes(app, ctx);
  registerRequestRoutes(app, ctx);
  registerCentreRoutes(app, ctx);
  registerPatientRoutes(app, ctx);
  registerScreeningRoutes(app, ctx);
  registerTeleRoutes(app, ctx);
  registerClinicalRoutes(app, ctx);
  registerReservationRoutes(app, ctx);
  registerSalesRoutes(app, ctx);
  registerCommissionRoutes(app, ctx);
  registerBuyingRoutes(app, ctx);
  registerShopViewRoutes(app, ctx);
  registerPlaceRoutes(app);
  registerVisionRoutes(app, ctx);
  registerCheckupRoutes(app, ctx);
  registerAssistantRoutes(app, ctx);
  registerTelemedChargeRoutes(app, ctx);
  registerAgendaRoutes(app, ctx);
  registerFacilityDashboard(app, ctx);

  // Serve the built web app with a single-page fallback.
  const webDist = path.resolve(here, '..', '..', 'web', 'dist');
  if (fs.existsSync(webDist)) {
    await app.register(fastifyStatic, {
      root: webDist,
      wildcard: false,
      index: false,
      maxAge: '1h',
      // A compressed copy is sent when the build made one (Miko's Screening 112 file: 7 MB, 2.8 MB compressed).
      preCompressed: true,
      // Built assets carry a content hash in their name, so browsers may keep them for good.
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) res.header('cache-control', 'public, max-age=31536000, immutable');
        if (filePath.includes(`${path.sep}catalogo${path.sep}`)) res.header('cache-control', 'public, max-age=604800');
        // The logo is shown inside emails, which mail apps load from their own pages.
        if (filePath.includes(`${path.sep}brand${path.sep}`)) {
          res.header('cross-origin-resource-policy', 'cross-origin');
          res.header('cache-control', 'public, max-age=604800');
        }
        if (filePath.endsWith('index.html')) res.header('cache-control', 'no-cache');
        // Miko's Screening 112 app, used for its report: shown only inside the platform's own pages, with the rules his
        // file sets for itself (its code is inside the page, nothing is fetched); browsers check for a newer copy.
        if (/[\\/]s112[\\/]report\.html(\.br|\.gz)?$/.test(filePath)) {
          res.header(
            'content-security-policy',
            "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; font-src data: blob:; img-src data: blob:; media-src data: blob:; connect-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
          );
          res.header('x-frame-options', 'SAMEORIGIN');
          res.header('cache-control', 'no-cache');
        }
        // Plain scripts keep their names: index.html asks for them with a stamp of their content (?v=…), which can be
        // kept for good; asked for without it, and for the app manifest, browsers always check for a newer copy.
        if (/[\\/](intro|theme-init)\.js$|manifest\.webmanifest$/.test(filePath)) {
          const r = res as unknown as { request?: { url?: string }; req?: { url?: string } };
          const url = r.request?.url ?? r.req?.url ?? '';
          res.header('cache-control', /[?&]v=[0-9a-f]{6,}/.test(url) ? 'public, max-age=31536000, immutable' : 'no-cache');
        }
      },
    });
    const indexHtml = fs.readFileSync(path.join(webDist, 'index.html'), 'utf8');
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return reply.code(404).send({ error: { code: 'not_found', message: 'Not found' } });
      }
      let requested = '/';
      try {
        requested = decodeURIComponent(req.url.split('?')[0] ?? '/');
      } catch {
        // A malformed address simply gets the app, which shows its own "not found" page.
      }
      const file = path.join(webDist, requested);
      if (file.startsWith(webDist + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return reply.sendFile(path.relative(webDist, file));
      }
      // A missing file (anything with an extension, like /brand/logo.svg) is a real 404, not the app.
      if (path.extname(requested)) return reply.code(404).send({ error: { code: 'not_found', message: 'Not found' } });
      return reply.type('text/html').header('cache-control', 'no-cache').send(indexHtml);
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: { code: 'not_found', message: 'Not found' } }));
  }

  return app;
}
