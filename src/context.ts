// Everything a route or service needs, built once per app (tests build their own).
import type { Env } from './config/env.js';
import type { Db } from './db/prisma.js';
import type { OtpService } from './auth/otp.js';
import type { SessionService } from './auth/sessions.js';
import type { TokenService } from './auth/tokens.js';
import type { Geocoder } from './geo/geocoder.js';
import type { RateLimiter } from './lib/rate-limit.js';
import type { EventBus } from './realtime/bus.js';
import type { SmsSender } from './services/sms.js';

export interface AppContext {
  env: Env;
  db: Db;
  tokens: TokenService;
  sessions: SessionService;
  otp: OtpService;
  sms: SmsSender;
  /** Real-time changes for the WebSocket layer (channels from API.md). */
  events: EventBus;
  geocoder: Geocoder;
  limits: {
    /** Password guessing: per account. */
    login: RateLimiter;
    /** Identity checks against the registry: per client IP. */
    identity: RateLimiter;
    /** Family invite codes are 4 digits: joining attempts per citizen. */
    familyJoin: RateLimiter;
  };
}

declare module 'fastify' {
  interface FastifyInstance {
    ctx: AppContext;
  }
}
