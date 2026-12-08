import { buildApp, type AppDeps } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import type { Db } from '../src/db/prisma.js';

export const testEnv = loadEnv({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgresql://unused/test',
  JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
  CORS_ORIGINS: 'http://localhost:3000',
});

/** A stand-in database: answers (or fails) the /health ping without a real PostgreSQL. */
export function fakeDb({ up = true } = {}): Db {
  return {
    $queryRawUnsafe: async () => {
      if (!up) throw new Error('connection refused');
      return [{ '?column?': 1 }];
    },
    $disconnect: async () => {},
  } as unknown as Db;
}

export function makeApp(deps: Partial<AppDeps> = {}) {
  return buildApp({ env: testEnv, db: fakeDb(), ...deps });
}
