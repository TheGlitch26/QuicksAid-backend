// `npx prisma db seed` (also runs after `prisma migrate reset`). Safe to run more than once.
import 'dotenv/config';
import { createDb } from '../src/db/prisma.js';
import { seedAccounts } from '../src/seed/accounts.js';
import { seedReference } from '../src/seed/reference.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');

const db = createDb(url);
try {
  await seedAccounts(db);
  await seedReference(db);
  console.log('Seed done: demo accounts, demo citizen, registry, audit, hospitals, crews, pharmacies, call types.');
} finally {
  await db.$disconnect();
}
