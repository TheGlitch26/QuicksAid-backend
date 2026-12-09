// Everything under /api/v1. Each phase registers its module here (see PLAN.md).
// Module map — one folder per section of frontend/docs/API.md:
//   auth · admin · profile · family · resources · reasons · calls · phone · team · medications · notifications
import type { FastifyPluginAsync } from 'fastify';
import { adminRoutes } from './modules/admin/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { callRoutes } from './modules/calls/routes.js';
import { familyRoutes } from './modules/family/routes.js';
import { medicationRoutes } from './modules/medications/routes.js';
import { notificationRoutes } from './modules/notifications/routes.js';
import { profileRoutes } from './modules/profile/routes.js';
import { reasonRoutes } from './modules/reasons/routes.js';
import { resourceRoutes } from './modules/resources/routes.js';

export const apiRoutes: FastifyPluginAsync = async (app) => {
  await app.register(authRoutes);
  await app.register(adminRoutes);
  await app.register(resourceRoutes);
  await app.register(reasonRoutes);
  await app.register(profileRoutes);
  await app.register(familyRoutes);
  await app.register(medicationRoutes);
  await app.register(notificationRoutes);
  await app.register(callRoutes);
};
