// Access tokens: signed JWT (HS256). The frontend sends it as `Authorization: Bearer <token>`
// and as `?token=` on the WebSocket URL. Each token names a session (`sid`) so logout and
// blocking can revoke it server-side (sessions table, phase 1).
import { SignJWT, jwtVerify, errors as joseErrors } from 'jose';
import type { Role } from './roles.js';

export interface TokenClaims {
  sub: string; // user id
  role: Role;
  sid: string; // session id
}

export interface TokenService {
  sign(claims: TokenClaims, ttl: string): Promise<string>;
  verify(token: string): Promise<TokenClaims | null>;
}

export function createTokenService(secret: string, issuer: string): TokenService {
  const key = new TextEncoder().encode(secret);

  return {
    async sign({ sub, role, sid }, ttl) {
      return new SignJWT({ role, sid })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(sub)
        .setIssuer(issuer)
        .setIssuedAt()
        .setExpirationTime(ttl)
        .sign(key);
    },

    // Returns null for any invalid, expired or foreign token; never throws.
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, key, { issuer, algorithms: ['HS256'] });
        const { sub, role, sid } = payload as Partial<TokenClaims>;
        if (typeof sub !== 'string' || typeof sid !== 'string' || !isRole(role)) return null;
        return { sub, role, sid };
      } catch (error) {
        if (error instanceof joseErrors.JOSEError) return null;
        throw error;
      }
    },
  };
}

function isRole(value: unknown): value is Role {
  return value === 'user' || value === 'dispatcher' || value === 'manager' || value === 'admin';
}
