// Everything under /api/v1. Each phase registers its module here (see PLAN.md).
// Module map — one folder per section of frontend/docs/API.md:
//   auth · admin · profile · family · resources · reasons · calls · phone · team · medications · notifications
import type { FastifyPluginAsync } from 'fastify';
import { adminRoutes } from './modules/admin/routes.js';
import { authRoutes } from './modules/auth/routes.js';

export const apiRoutes: FastifyPluginAsync = async (app) => {
  await app.register(authRoutes);
  await app.register(adminRoutes);
};
