// Builds the Fastify app without starting it, so tests can use app.inject() with their own dependencies.
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import type { Env } from './config/env.js';
import type { AppContext } from './context.js';
import type { Db } from './db/prisma.js';
import { authPlugin, type SessionStore } from './auth/plugin.js';
import { createOtpService } from './auth/otp.js';
import { createSessionService } from './auth/sessions.js';
import { createTokenService, type TokenService } from './auth/tokens.js';
import { localGeocoder, type Geocoder } from './geo/geocoder.js';
import { serializeRequest } from './lib/log.js';
import { createRateLimiter } from './lib/rate-limit.js';
import { createEventBus, type EventBus } from './realtime/bus.js';
import { createTracker, type Tracker } from './realtime/tracker.js';
import { wsRoutes } from './realtime/ws.js';
import { errorsPlugin } from './plugins/errors.js';
import { healthRoutes } from './modules/health/routes.js';
import { apiRoutes } from './routes.js';
import { consoleSms, type SmsSender } from './services/sms.js';

export const VERSION = '0.7.0';

export interface AppDeps {
  env: Env;
  db: Db;
  tokens?: TokenService;
  /** Overrides the DB session check (guard tests without a database). */
  sessions?: SessionStore;
  sms?: SmsSender;
  events?: EventBus;
  geocoder?: Geocoder;
  /** Where log lines go (tests read them); stdout by default. */
  logStream?: { write(line: string): void };
}

export async function buildApp({ env, db, tokens, sessions, sms, events, geocoder, logStream }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      env.LOG_LEVEL === 'silent'
        ? false
        : {
            level: env.LOG_LEVEL,
            // Never write tokens or passwords to logs (lib/log.ts also strips them from URLs).
            redact: ['req.headers.authorization', '*.password', '*.current', '*.next'],
            serializers: { req: serializeRequest },
            ...(logStream ? { stream: logStream } : {}),
          },
    // Profile photos arrive as data URLs inside JSON until the upload endpoint exists (CONTRACT.md).
    bodyLimit: 6 * 1024 * 1024,
    trustProxy: true,
  });

  // The frontend sends Content-Type: application/json on every request, also on those without a body
  // (DELETE, POST /family/:id/accept, /auth/logout…). Fastify refuses such an empty JSON body by default;
  // here it simply means "no body". Anything else goes to Fastify's own safe JSON parser.
  const parseJson = app.getDefaultJsonParser('error', 'error');
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    const text = typeof body === 'string' ? body : body.toString('utf8');
    if (text.trim() === '') return done(null, undefined);
    return parseJson(request, text, done);
  });

  const tokenService = tokens ?? createTokenService(env.JWT_SECRET, env.JWT_ISSUER);
  const sessionService = createSessionService(db, tokenService, { citizen: env.CITIZEN_TOKEN_TTL, staff: env.STAFF_TOKEN_TTL });
  const smsSender = sms ?? consoleSms(app.log);

  const ctx: AppContext = {
    env,
    db,
    tokens: tokenService,
    sessions: sessionService,
    sms: smsSender,
    events: events ?? createEventBus(),
    geocoder: geocoder ?? localGeocoder,
    otp: createOtpService(db, smsSender, { fixedCode: env.DEV_TOOLS ? env.DEV_OTP_CODE : undefined }),
    limits: {
      login: createRateLimiter({ limit: 10, windowMs: 15 * 60_000 }),
      identity: createRateLimiter({ limit: 20, windowMs: 10 * 60_000 }),
      familyJoin: createRateLimiter({ limit: 10, windowMs: 15 * 60_000 }),
    },
  };
  app.decorate('ctx', ctx);

  await app.register(errorsPlugin);
  await app.register(cors, {
    origin: parseOrigins(env.CORS_ORIGINS),
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept-Language'],
  });
  await app.register(authPlugin, { tokens: tokenService, sessions: sessions ?? sessionService });

  await app.register(healthRoutes, { db, version: VERSION });
  await app.register(apiRoutes, { prefix: env.API_PREFIX });
  // Real time: ws://host:port/ws (frontend VITE_WS_URL), outside the API prefix.
  await app.register(wsRoutes);

  // Crews on the road move and their ETA counts down by the real clock.
  const tracker = createTracker(db, ctx.events, { intervalMs: env.TRACK_INTERVAL_MS ?? 0, log: app.log });
  app.decorate('tracker', tracker);
  app.addHook('onReady', async () => tracker.start());
  app.addHook('onClose', async () => tracker.stop());

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    tracker: Tracker;
  }
}

function parseOrigins(value: string): true | string[] {
  const list = value.split(',').map((item) => item.trim()).filter(Boolean);
  return list.includes('*') ? true : list;
}
