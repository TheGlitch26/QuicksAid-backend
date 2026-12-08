import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { caller, guard, type SessionStore } from '../src/auth/plugin.js';
import { createTokenService } from '../src/auth/tokens.js';
import { makeApp, testEnv } from './helpers.js';

const tokens = createTokenService(testEnv.JWT_SECRET, testEnv.JWT_ISSUER);

// Mimics the phase-1 DB store: one revoked session, one staff member who must change the password.
const sessions: SessionStore = {
  async resolve({ sub, role, sid }) {
    if (sid === 'revoked') return null;
    return { userId: sub, role, sessionId: sid, mustChangePassword: sub === 'd-new' };
  },
};

let app: FastifyInstance;
beforeEach(async () => {
  app = await makeApp({ tokens, sessions });
  app.get('/t/me', { preHandler: guard('any') }, async (req) => caller(req));
  app.get('/t/admin', { preHandler: guard(['admin']) }, async () => ({ ok: true }));
  app.post('/t/change', { preHandler: guard('any', { allowPasswordChange: true }) }, async () => ({ ok: true }));
  app.get('/t/public', async (req) => ({ role: req.auth?.role ?? null }));
});
afterEach(() => app.close());

const bearer = async (sub: string, role: 'user' | 'dispatcher' | 'manager' | 'admin', sid = 's-1') => ({
  authorization: `Bearer ${await tokens.sign({ sub, role, sid }, '1h')}`,
});

describe('guard', () => {
  it('no token → 401 (frontend logs the user out)', async () => {
    const res = await app.inject({ method: 'GET', url: '/t/me' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ message: 'Sessiya bitib. Yenidən daxil olun.', code: 'unauthorized' });
  });

  it('valid token → caller on request.auth', async () => {
    const res = await app.inject({ method: 'GET', url: '/t/me', headers: await bearer('u-1', 'user') });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ userId: 'u-1', role: 'user', sessionId: 's-1', mustChangePassword: false });
  });

  it('tampered, foreign or expired token → 401', async () => {
    const good = (await bearer('u-1', 'user')).authorization;
    const foreign = await createTokenService('another-secret-another-secret-12345678', 'rtttym').sign({ sub: 'u-1', role: 'admin', sid: 's' }, '1h');
    const expired = await tokens.sign({ sub: 'u-1', role: 'user', sid: 's' }, '-1s');
    for (const authorization of [`${good}x`, `Bearer ${foreign}`, `Bearer ${expired}`, 'Basic abc']) {
      const res = await app.inject({ method: 'GET', url: '/t/me', headers: { authorization } });
      expect(res.statusCode).toBe(401);
    }
  });

  it('revoked session → 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/t/me', headers: await bearer('u-1', 'user', 'revoked') });
    expect(res.statusCode).toBe(401);
  });

  it('wrong role → 403', async () => {
    const res = await app.inject({ method: 'GET', url: '/t/admin', headers: await bearer('d-1', 'dispatcher') });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('forbidden');
    const ok = await app.inject({ method: 'GET', url: '/t/admin', headers: await bearer('adm-1', 'admin') });
    expect(ok.statusCode).toBe(200);
  });

  it('mustChangePassword blocks everything except the change-password route', async () => {
    const headers = await bearer('d-new', 'dispatcher');
    const blocked = await app.inject({ method: 'GET', url: '/t/me', headers });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('password_change_required');
    const allowed = await app.inject({ method: 'POST', url: '/t/change', headers });
    expect(allowed.statusCode).toBe(200);
  });

  it('public routes still see who is calling', async () => {
    expect((await app.inject({ method: 'GET', url: '/t/public' })).json()).toEqual({ role: null });
    const res = await app.inject({ method: 'GET', url: '/t/public', headers: await bearer('m-1', 'manager') });
    expect(res.json()).toEqual({ role: 'manager' });
  });
});
