import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { loadEnv } from '../src/config/env.js';
import { conflict } from '../src/lib/errors.js';
import { msg, parse } from '../src/lib/validate.js';
import { newId } from '../src/lib/ids.js';
import { buildApp } from '../src/app.js';
import { safeUrl } from '../src/lib/log.js';
import { fakeDb, makeApp, testEnv } from './helpers.js';

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('health', () => {
  it('returns 200 when the database answers', async () => {
    app = await makeApp();
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', db: 'up' });
  });

  it('returns 503 when the database is down', async () => {
    app = await makeApp({ db: fakeDb({ up: false }) });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ status: 'degraded', db: 'down' });
  });
});

describe('error format { message, code }', () => {
  it('unknown route → 404', async () => {
    app = await makeApp();
    const res = await app.inject({ method: 'GET', url: '/api/v1/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ message: 'Tapılmadı.', code: 'not_found' });
  });

  it('ApiError keeps its status, message and code', async () => {
    app = await makeApp();
    app.post('/t/conflict', async () => {
      throw conflict('Bu kodla ekipaj artıq var.', 'duplicate');
    });
    const res = await app.inject({ method: 'POST', url: '/t/conflict' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ message: 'Bu kodla ekipaj artıq var.', code: 'duplicate' });
  });

  it('malformed JSON → 400 with a translatable message', async () => {
    app = await makeApp();
    app.post('/t/echo', async (req) => req.body);
    const res = await app.inject({ method: 'POST', url: '/t/echo', headers: { 'content-type': 'application/json' }, payload: '{bad' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ message: 'Sorğu yerinə yetirilmədi.', code: 'bad_request' });
  });

  it('an empty body with Content-Type: application/json means "no body" (the frontend sends that header always)', async () => {
    app = await makeApp();
    app.post('/t/empty', async (req) => ({ body: req.body ?? null }));
    app.delete('/t/empty', async () => ({ ok: true }));
    const headers = { 'content-type': 'application/json' };
    expect((await app.inject({ method: 'POST', url: '/t/empty', headers })).json()).toEqual({ body: null });
    expect((await app.inject({ method: 'POST', url: '/t/empty', headers, payload: '  ' })).json()).toEqual({ body: null });
    expect((await app.inject({ method: 'DELETE', url: '/t/empty', headers })).json()).toEqual({ ok: true });
    expect((await app.inject({ method: 'POST', url: '/t/empty', headers, payload: '{"a":1}' })).json()).toEqual({ body: { a: 1 } });
    // Fastify's own safe parser still runs for real bodies.
    expect((await app.inject({ method: 'POST', url: '/t/empty', headers, payload: '{"__proto__":{"x":1}}' })).statusCode).toBe(400);
  });

  it('unexpected exceptions → 500 without leaking details', async () => {
    app = await makeApp();
    app.get('/t/boom', async () => {
      throw new Error('secret stack detail');
    });
    const res = await app.inject({ method: 'GET', url: '/t/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ message: 'Server cavab vermədi. Bir az sonra yenidən cəhd edin.', code: 'internal' });
  });
});

describe('validation', () => {
  const schema = z.object({ name: z.string().trim().min(1, msg('Adı yazın.')), age: z.number().int().optional() });

  it('shows the schema message when one is given', () => {
    expect(() => parse(schema, { name: '  ' })).toThrowError('Adı yazın.');
  });

  it('hides Zod English messages behind the generic text and lists fields', () => {
    try {
      parse(schema, { name: 'Ali', age: 'x' });
      expect.unreachable();
    } catch (error) {
      expect(error).toMatchObject({ status: 400, code: 'validation', message: 'Sorğu yerinə yetirilmədi.', params: { fields: ['age'] } });
    }
  });
});

describe('env', () => {
  it('rejects a short JWT secret', () => {
    expect(() => loadEnv({ DATABASE_URL: 'x', JWT_SECRET: 'short' })).toThrowError(/JWT_SECRET/);
  });

  it('refuses dev tools in production', () => {
    expect(() => loadEnv({ NODE_ENV: 'production', DATABASE_URL: 'x', JWT_SECRET: 'a'.repeat(40), DEV_TOOLS: 'true' })).toThrowError(/DEV_TOOLS/);
  });
});

describe('logs', () => {
  it('never contain the token from /ws?token=… (or codes and passwords in a URL)', () => {
    expect(safeUrl('/ws?token=eyJhbGciOi.abc.def')).toBe('/ws?token=[redacted]');
    expect(safeUrl('/x?a=1&code=123456&TOKEN=t#h')).toBe('/x?a=1&code=[redacted]&TOKEN=[redacted]#h');
    expect(safeUrl('/api/v1/geo/search?q=nizami')).toBe('/api/v1/geo/search?q=nizami');
  });

  it('a real request with a token in the URL is logged without it, and refusals log their reason', async () => {
    const lines: string[] = [];
    app = await buildApp({ env: { ...testEnv, LOG_LEVEL: 'info' }, db: fakeDb(), logStream: { write: (line) => lines.push(line) } });
    app.post('/t/refuse', async () => {
      throw conflict('Bu kodla ekipaj artıq var.', 'ambulance_exists');
    });
    await app.inject({ method: 'GET', url: '/ws?token=eyJ.secret-token.sig' });
    await app.inject({ method: 'POST', url: '/t/refuse' });
    const log = lines.join('');
    expect(log).toContain('/ws?token=[redacted]');
    expect(log).not.toContain('secret-token');
    expect(lines.map((line) => JSON.parse(line)).find((entry) => entry.msg === 'request refused')).toMatchObject({ code: 'ambulance_exists', status: 409 });
  });
});

describe('ids', () => {
  it('are prefixed strings', () => {
    expect(newId('sos')).toMatch(/^sos-[0-9a-z]{10}$/);
    expect(newId('n')).not.toBe(newId('n'));
  });
});

describe('cors', () => {
  it('allows the configured frontend origin', async () => {
    app = await makeApp();
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/calls',
      headers: { origin: 'http://localhost:3000', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });
});
