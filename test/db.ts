// Database test helpers: a real app on the `rtttym_test` schema, emptied and re-seeded before every test.
import { afterAll, beforeEach, inject } from 'vitest';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createDb, type Db } from '../src/db/prisma.js';
import { seedAccounts, seedTablets } from '../src/seed/accounts.js';
import { seedCalls } from '../src/seed/calls.js';
import { seedCitizenData } from '../src/seed/citizen.js';
import { seedReference } from '../src/seed/reference.js';
import type { SmsSender } from '../src/services/sms.js';
import { TEST_SCHEMA } from './setup/schema.js';

export interface SentSms {
  phone: string;
  text: string;
}

export interface TestContext {
  app: FastifyInstance;
  db: Db;
  sms: SentSms[];
  /** The 6-digit code from the last SMS. */
  lastCode(): string;
  api(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown, token?: string): Promise<LightMyRequestResponse>;
  /** Signs in and returns the Bearer token. */
  login(credentials: Record<string, unknown>): Promise<string>;
}

/** Call once at the top of a test file. */
export function useTestDb(): TestContext {
  const databaseUrl = inject('testDatabaseUrl');
  if (new URL(databaseUrl).searchParams.get('schema') !== TEST_SCHEMA) throw new Error(`Tests only run on the ${TEST_SCHEMA} schema`);
  const env = loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: databaseUrl,
    JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
  });
  const db = createDb(databaseUrl);
  const sms: SentSms[] = [];
  const sender: SmsSender = {
    async send(phone, text) {
      sms.push({ phone, text });
    },
  };

  const ctx = { db, sms } as TestContext;

  beforeEach(async () => {
    await ctx.app?.close();
    await truncateAll(db);
    await seedAccounts(db);
    await seedReference(db);
    await seedTablets(db);
    await seedCitizenData(db);
    await seedCalls(db);
    sms.length = 0;
    // A fresh app per test also resets the in-memory rate limiters.
    ctx.app = await buildApp({ env, db, sms: sender });
    await ctx.app.ready();
  });

  afterAll(async () => {
    await ctx.app?.close();
    await db.$disconnect();
  });

  ctx.lastCode = () => {
    const match = /\b(\d{6})\b/.exec(sms.at(-1)?.text ?? '');
    if (!match) throw new Error('No SMS code was sent');
    return match[1]!;
  };

  ctx.api = (method, path, body, token) =>
    ctx.app.inject({
      method,
      url: `/api/v1${path}`,
      ...(body !== undefined ? { payload: body as object } : {}),
      // Like the frontend's client.js: Content-Type is sent on every request, with or without a body.
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });

  ctx.login = async (credentials) => {
    const res = await ctx.api('POST', '/auth/login', credentials);
    if (res.statusCode !== 200) throw new Error(`login failed ${res.statusCode}: ${res.body}`);
    return res.json().token as string;
  };

  return ctx;
}

/** Empties the test schema only — named explicitly, never `current_schema()` (prisma dev shares one session). */
async function truncateAll(db: Db) {
  const rows = await db.$queryRawUnsafe<Array<{ tablename: string }>>(
    `SELECT tablename FROM pg_tables WHERE schemaname = $1 AND tablename <> '_prisma_migrations'`,
    TEST_SCHEMA,
  );
  if (rows.length) await db.$executeRawUnsafe(`TRUNCATE ${rows.map((r) => `"${TEST_SCHEMA}"."${r.tablename}"`).join(', ')} CASCADE`);
}

export const DEMO = {
  citizen: { identifier: '+994 50 555 12 34', password: 'demo1234', role: 'user' },
  leyla: { identifier: '+994 50 555 55 12', password: 'demo1234', role: 'user' },
  rashad: { identifier: '+994 70 734 00 73', password: 'demo1234', role: 'user' },
  appDispatcher: { identifier: 'DSP-0103', password: 'demo1234', role: 'dispatcher', desk: 'app' },
  phoneDispatcher: { identifier: 'DSP-0117', password: 'demo1234', role: 'dispatcher', desk: 'phone' },
  manager: { identifier: 'MDR-0001', password: 'demo1234', role: 'dispatcher', desk: 'manager' },
  invited: { identifier: 'DSP-0124', password: 'Tmp-4821', role: 'dispatcher', desk: 'phone' },
  blocked: { identifier: 'DSP-0098', password: 'demo1234', role: 'dispatcher', desk: 'app' },
  admin: { identifier: 'ADM-0001', password: 'admin1234', role: 'admin' },
  crew: { identifier: 'TTY-07', password: 'demo1234', role: 'crew' },
} as const;
