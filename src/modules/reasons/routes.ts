// /reasons — call-type catalogue. GET is public (the SOS screen can open before sign-in); changes are manager-only.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { caller, guard } from '../../auth/plugin.js';
import { unauthorized } from '../../lib/errors.js';
import { T } from '../../lib/texts.js';
import { parse } from '../../lib/validate.js';
import { createReasonService } from './service.js';

const ReasonCreateRequest = z.object({
  label: z.string().max(200),
  redFlag: z.boolean(),
  priority: z.number().finite().nullish(),
  citizen: z.boolean().optional(),
});
const ReasonUpdateRequest = z.object({
  label: z.string().max(200).optional(),
  redFlag: z.boolean().optional(),
  priority: z.number().finite().optional(),
  active: z.boolean().optional(),
  citizen: z.boolean().optional(),
});
const IdParam = z.object({ id: z.string().max(60) });

export const reasonRoutes: FastifyPluginAsync = async (app) => {
  const reasons = createReasonService(app.ctx);
  const managerOnly = { preHandler: guard(['manager'], { deniedMessage: T.managerOnly }) };

  async function actor(request: FastifyRequest) {
    const user = await app.ctx.db.user.findUnique({ where: { id: caller(request).userId }, select: { id: true, name: true } });
    if (!user) throw unauthorized();
    return user;
  }

  // No guard: request.auth is filled when a valid token is sent, null otherwise (anonymous = citizen view).
  app.get('/reasons', async (request) => reasons.list(request.auth?.mustChangePassword ? null : request.auth?.role ?? null));

  app.post('/reasons', managerOnly, async (request) => reasons.create(await actor(request), parse(ReasonCreateRequest, request.body)));

  app.patch('/reasons/:id', managerOnly, async (request) => {
    const { id } = parse(IdParam, request.params);
    return reasons.update(await actor(request), id, parse(ReasonUpdateRequest, request.body));
  });
};
