// GET /health — for load balancers and for us. 200 when the database answers, 503 when it does not.
import type { FastifyPluginAsync } from 'fastify';
import { pingDb, type Db } from '../../db/prisma.js';

const startedAt = Date.now();

export const healthRoutes: FastifyPluginAsync<{ db: Db; version: string }> = async (app, { db, version }) => {
  app.get('/health', async (_request, reply) => {
    const dbUp = await pingDb(db);
    return reply.status(dbUp ? 200 : 503).send({
      status: dbUp ? 'ok' : 'degraded',
      db: dbUp ? 'up' : 'down',
      version,
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    });
  });
};
