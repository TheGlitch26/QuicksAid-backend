// /family — the citizen's family members (they invite) and links (they joined someone else's code).
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { caller, guard } from '../../auth/plugin.js';
import { parse } from '../../lib/validate.js';
import { createFamilyService } from './service.js';

const FamilyInviteRequest = z.object({
  name: z.string().max(120),
  relation: z.string().max(40).optional(),
  phone: z.string().max(30),
});
const FamilyUpdateRequest = z.object({ shareLocation: z.boolean().optional(), shareMedical: z.boolean().optional() });
const FamilyJoinRequest = z.object({ code: z.string().max(20) });
const IdParam = z.object({ id: z.string().max(60) });

export const familyRoutes: FastifyPluginAsync = async (app) => {
  const family = createFamilyService(app.ctx);
  app.addHook('preHandler', guard(['user']));
  const me = (request: Parameters<typeof caller>[0]) => caller(request).userId;
  const id = (request: { params: unknown }) => parse(IdParam, request.params).id;

  // Routes with a fixed path (/family/links) are matched before /family/:id by Fastify.
  app.get('/family/links', async (request) => family.links(me(request)));
  app.post('/family/links', async (request) => family.join(me(request), parse(FamilyJoinRequest, request.body).code));
  app.delete('/family/links/:id', async (request) => family.leave(me(request), id(request)));

  app.get('/family', async (request) => family.list(me(request)));
  app.post('/family', async (request) => family.invite(me(request), parse(FamilyInviteRequest, request.body)));
  app.post('/family/:id/accept', async (request) => family.accept(me(request), id(request)));
  app.patch('/family/:id', async (request) => family.update(me(request), id(request), parse(FamilyUpdateRequest, request.body)));
  app.delete('/family/:id', async (request) => family.remove(me(request), id(request)));
};
