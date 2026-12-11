// `npx prisma db seed` (also runs after `prisma migrate reset`). Safe to run more than once.
import 'dotenv/config';
import { createDb } from '../src/db/prisma.js';
import { seedAccounts, seedTablets } from '../src/seed/accounts.js';
import { seedCalls } from '../src/seed/calls.js';
import { seedCitizenData } from '../src/seed/citizen.js';
import { seedReference } from '../src/seed/reference.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');

const db = createDb(url);
try {
  await seedAccounts(db);
  await seedReference(db);
  await seedTablets(db);
  await seedCitizenData(db);
  await seedCalls(db);
  console.log('Seed done: demo accounts, demo citizen, registry, audit, hospitals, crews, pharmacies, call types, citizen data, demo calls.');
} finally {
  await db.$disconnect();
}
