// Everything under /api/v1. Each phase registers its module here (see PLAN.md).
// Module map — one folder per section of frontend/docs/API.md:
//   auth · admin · profile · family · resources · reasons · calls · phone · team · medications · notifications
import type { FastifyPluginAsync } from 'fastify';

export const apiRoutes: FastifyPluginAsync = async () => {
  // Phase 1+: await app.register(authRoutes); …
};
