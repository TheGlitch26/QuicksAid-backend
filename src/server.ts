// Process entry point: load config, connect the database, start listening, shut down cleanly.
import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDb, pingDb } from './db/prisma.js';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const app = await buildApp({ env, db });

if (!(await pingDb(db))) {
  app.log.warn('Database is not reachable yet. Start it with `npm run db:start`; /health reports 503 until then.');
}

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  app.log.info({ signal }, 'shutting down');
  await app.close();
  await db.$disconnect();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (error) {
  app.log.error(error);
  await db.$disconnect();
  process.exit(1);
}
