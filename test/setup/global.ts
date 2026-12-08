// Runs once before all tests: recreates the `rtttym_test` schema and applies the migrations to it.
// Dev data in the default schema is never touched. Needs the local database (`npm run db:start`).
import { execSync } from 'node:child_process';
import 'dotenv/config';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { TEST_SCHEMA } from './schema.js';

declare module 'vitest' {
  export interface ProvidedContext {
    testDatabaseUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const base = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!base) throw new Error('Set DATABASE_URL (or TEST_DATABASE_URL) in .env to run the database tests.');

  const url = new URL(base);
  url.searchParams.set('schema', TEST_SCHEMA);
  const plain = new URL(base);
  plain.searchParams.delete('schema');

  const client = new pg.Client({ connectionString: plain.toString() });
  try {
    await client.connect();
  } catch (error) {
    throw new Error(`Test database is not reachable (${(error as Error).message}). Start it with \`npm run db:start\`.`);
  }
  await client.query(`DROP SCHEMA IF EXISTS "${TEST_SCHEMA}" CASCADE`);
  await client.end();

  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url.toString() }, stdio: 'pipe' });
  project.provide('testDatabaseUrl', url.toString());

  // `prisma dev` serves every client from one session, so the search_path the CLI set for rtttym_test
  // would outlive this run and catch unqualified SQL from other clients. Put it back afterwards.
  return async () => {
    const after = new pg.Client({ connectionString: plain.toString() });
    await after.connect();
    await after.query('RESET search_path');
    await after.end();
  };
}
