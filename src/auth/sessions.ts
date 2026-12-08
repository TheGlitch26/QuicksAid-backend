// Sessions in the database. A token is valid only while its session row exists, is not revoked,
// has not expired and the account is not blocked — so logout, blocking and password resets end it at once.
import type { Db } from '../db/prisma.js';
import type { User } from '../generated/prisma/client.js';
import { newId } from '../lib/ids.js';
import type { AuthContext, SessionStore } from './plugin.js';
import type { TokenClaims, TokenService } from './tokens.js';

export interface SessionMeta {
  userAgent?: string | undefined;
  ip?: string | undefined;
}

export interface SessionService extends SessionStore {
  /** Creates a session and returns its Bearer token. */
  start(user: Pick<User, 'id' | 'role'>, meta?: SessionMeta): Promise<string>;
  revoke(sessionId: string): Promise<void>;
  /** Ends every session of the user, optionally keeping one (the caller's own). */
  revokeAll(userId: string, exceptSessionId?: string): Promise<void>;
}

const UNIT_MS: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };

/** "30d" / "12h" / "15m" / "45s" → milliseconds. */
export function ttlToMs(ttl: string): number {
  const match = /^(\d+)\s*([smhd])$/.exec(ttl.trim());
  if (!match) throw new Error(`Invalid TTL "${ttl}" (use e.g. 30d, 12h, 15m)`);
  return Number(match[1]) * UNIT_MS[match[2]!]!;
}

export function createSessionService(db: Db, tokens: TokenService, ttl: { citizen: string; staff: string }): SessionService {
  return {
    async start(user, meta = {}) {
      const lifetime = user.role === 'user' ? ttl.citizen : ttl.staff;
      const session = await db.session.create({
        data: {
          id: newId('s', 16),
          userId: user.id,
          expiresAt: new Date(Date.now() + ttlToMs(lifetime)),
          userAgent: meta.userAgent?.slice(0, 300) ?? null,
          ip: meta.ip ?? null,
        },
      });
      return tokens.sign({ sub: user.id, role: user.role, sid: session.id }, lifetime);
    },

    async resolve(claims: TokenClaims): Promise<AuthContext | null> {
      const session = await db.session.findUnique({
        where: { id: claims.sid },
        select: { userId: true, expiresAt: true, revokedAt: true, user: { select: { role: true, status: true, mustChangePassword: true } } },
      });
      if (!session || session.userId !== claims.sub || session.revokedAt || session.expiresAt <= new Date()) return null;
      if (session.user.status === 'blocked') return null;
      return { userId: claims.sub, role: session.user.role, sessionId: claims.sid, mustChangePassword: session.user.mustChangePassword };
    },

    async revoke(sessionId) {
      await db.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
    },

    async revokeAll(userId, exceptSessionId) {
      await db.session.updateMany({
        where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
        data: { revokedAt: new Date() },
      });
    },
  };
}
