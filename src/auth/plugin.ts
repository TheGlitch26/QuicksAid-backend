// Reads the Bearer token on every request and puts the caller on `request.auth`.
// Routes protect themselves with the `guard()` preHandler:
//
//   app.get('/admin/staff', { preHandler: guard(['admin']) }, handler)
//   app.post('/auth/password/change', { preHandler: guard('any', { allowPasswordChange: true }) }, handler)
//
// A route without guard() is public; request.auth is still filled when a valid token is sent
// (GET /reasons answers citizens, staff and anonymous callers differently).
import fp from 'fastify-plugin';
import type { FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { ApiError, forbidden, MSG, unauthorized } from '../lib/errors.js';
import type { Role } from './roles.js';
import type { TokenClaims, TokenService } from './tokens.js';

export interface AuthContext {
  userId: string;
  role: Role;
  sessionId: string;
  /** Staff after invitation / password reset: only /auth/password/change is allowed (API.md). */
  mustChangePassword: boolean;
}

/**
 * Turns verified token claims into the caller. The DB-backed store (phase 1) also rejects revoked
 * sessions and blocked accounts and reads mustChangePassword. Returning null means "not signed in".
 */
export interface SessionStore {
  resolve(claims: TokenClaims): Promise<AuthContext | null>;
}

/** Phase 0 store: trusts any valid token. Replaced by the sessions table in phase 1. */
export const statelessSessions: SessionStore = {
  async resolve({ sub, role, sid }) {
    return { userId: sub, role, sessionId: sid, mustChangePassword: false };
  },
};

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header) return null;
  const [scheme, value] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && value ? value : null;
}

export interface AuthPluginOptions {
  tokens: TokenService;
  sessions: SessionStore;
}

export const authPlugin = fp<AuthPluginOptions>(
  async (app, { tokens, sessions }) => {
    app.decorateRequest('auth', null);

    app.addHook('onRequest', async (request) => {
      const token = bearerToken(request);
      if (!token) return;
      const claims = await tokens.verify(token);
      request.auth = claims ? await sessions.resolve(claims) : null;
    });
  },
  { name: 'auth' },
);

export interface GuardOptions {
  /** Let a user with mustChangePassword through (only the change-password route). */
  allowPasswordChange?: boolean;
}

/** preHandler that requires a signed-in caller with one of the given roles ('any' = every role). */
export function guard(roles: readonly Role[] | 'any', options: GuardOptions = {}): preHandlerAsyncHookHandler {
  return async function guardHandler(request: FastifyRequest, _reply: FastifyReply) {
    const auth = request.auth;
    if (!auth) throw unauthorized();
    if (auth.mustChangePassword && !options.allowPasswordChange) {
      throw new ApiError(403, MSG.mustChangePassword, 'password_change_required');
    }
    if (roles !== 'any' && !roles.includes(auth.role)) throw forbidden();
  };
}

/** For handlers behind guard(): the caller, never null. */
export function caller(request: FastifyRequest): AuthContext {
  if (!request.auth) throw unauthorized();
  return request.auth;
}
