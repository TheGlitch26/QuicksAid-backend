// /notifications — the caller's own notifications. Every role has some (citizens most of all).
import type { FastifyPluginAsync } from 'fastify';
import { caller, guard } from '../../auth/plugin.js';
import { listNotifications, markAllRead } from './service.js';

export const notificationRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.ctx;
  const signedIn = { preHandler: guard('any') };

  app.get('/notifications', signedIn, async (request) => listNotifications(db, caller(request).userId));
  app.post('/notifications/read', signedIn, async (request) => markAllRead(db, caller(request).userId));
};
