// Builds the Fastify app without starting it, so tests can use app.inject() with their own dependencies.
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import type { Env } from './config/env.js';
import type { Db } from './db/prisma.js';
import { authPlugin, statelessSessions, type SessionStore } from './auth/plugin.js';
import { createTokenService, type TokenService } from './auth/tokens.js';
import { errorsPlugin } from './plugins/errors.js';
import { healthRoutes } from './modules/health/routes.js';
import { apiRoutes } from './routes.js';

export const VERSION = '0.1.0';

export interface AppDeps {
  env: Env;
  db: Db;
  tokens?: TokenService;
  sessions?: SessionStore;
}

export async function buildApp({ env, db, tokens, sessions }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      env.LOG_LEVEL === 'silent'
        ? false
        : {
            level: env.LOG_LEVEL,
            // Never write tokens or passwords to logs.
            redact: ['req.headers.authorization', 'req.query.token', '*.password', '*.current', '*.next', '*.code'],
          },
    // Profile photos arrive as data URLs inside JSON until the upload endpoint exists (CONTRACT.md).
    bodyLimit: 6 * 1024 * 1024,
    trustProxy: true,
  });

  const tokenService = tokens ?? createTokenService(env.JWT_SECRET, env.JWT_ISSUER);

  await app.register(errorsPlugin);
  await app.register(cors, {
    origin: parseOrigins(env.CORS_ORIGINS),
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept-Language'],
  });
  await app.register(authPlugin, { tokens: tokenService, sessions: sessions ?? statelessSessions });

  app.decorate('deps', { env, db, tokens: tokenService });

  await app.register(healthRoutes, { db, version: VERSION });
  await app.register(apiRoutes, { prefix: env.API_PREFIX });

  return app;
}

function parseOrigins(value: string): true | string[] {
  const list = value.split(',').map((item) => item.trim()).filter(Boolean);
  return list.includes('*') ? true : list;
}

declare module 'fastify' {
  interface FastifyInstance {
    deps: { env: Env; db: Db; tokens: TokenService };
  }
}
