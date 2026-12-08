// One Prisma client per process. Prisma 7 talks to PostgreSQL through the `pg` driver adapter.
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

export type Db = PrismaClient;

/**
 * `?schema=name` in DATABASE_URL selects a PostgreSQL schema, exactly as the Prisma CLI reads it
 * (tests use `rtttym_test`). The pg driver does not know that parameter, so it is passed to the adapter instead.
 */
export function createDb(databaseUrl: string): Db {
  const url = new URL(databaseUrl);
  const schema = url.searchParams.get('schema') ?? undefined;
  url.searchParams.delete('schema');
  const adapter = new PrismaPg({ connectionString: url.toString() }, schema ? { schema } : undefined);
  return new PrismaClient({ adapter });
}

// Used by /health. Never throws: returns false when the database cannot be reached.
export async function pingDb(db: Db): Promise<boolean> {
  try {
    await db.$queryRawUnsafe('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
