// /admin/* — staff accounts and the audit log (phase 1). Hospitals and ambulances follow in phase 2.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { caller, guard } from '../../auth/plugin.js';
import { unauthorized } from '../../lib/errors.js';
import { T } from '../../lib/texts.js';
import { parse } from '../../lib/validate.js';
import { listAudit } from '../audit/service.js';
import { createStaffService, type Actor } from './staff.service.js';

const StaffCreateRequest = z.object({
  name: z.string().max(120),
  phone: z.string().max(30),
  role: z.enum(['dispatcher', 'manager']),
  managerId: z.string().max(60).nullish(),
});
const StaffUpdateRequest = z.object({
  name: z.string().max(120).optional(),
  phone: z.string().max(30).optional(),
  managerId: z.string().max(60).nullish(),
});
const StaffStatusRequest = z.object({ status: z.enum(['active', 'blocked']) });
const IdParam = z.object({ id: z.string().max(60) });

export const adminRoutes: FastifyPluginAsync = async (app) => {
  const staff = createStaffService(app.ctx);

  // Every route in this plugin is admin-only.
  app.addHook('preHandler', guard(['admin'], { deniedMessage: T.adminOnly }));

  // The admin's name goes into the audit log.
  async function actor(request: FastifyRequest): Promise<Actor> {
    const me = caller(request);
    const user = await app.ctx.db.user.findUnique({ where: { id: me.userId }, select: { id: true, name: true } });
    if (!user) throw unauthorized();
    return user;
  }

  app.get('/admin/staff', async () => staff.list());

  app.post('/admin/staff', async (request) => staff.invite(await actor(request), parse(StaffCreateRequest, request.body)));

  app.patch('/admin/staff/:id', async (request) => {
    const { id } = parse(IdParam, request.params);
    return staff.update(await actor(request), id, parse(StaffUpdateRequest, request.body));
  });

  app.post('/admin/staff/:id/status', async (request) => {
    const { id } = parse(IdParam, request.params);
    return staff.setStatus(await actor(request), id, parse(StaffStatusRequest, request.body).status);
  });

  app.post('/admin/staff/:id/reset-password', async (request) => {
    const { id } = parse(IdParam, request.params);
    return staff.resetPassword(await actor(request), id);
  });

  app.get('/admin/audit', async () => listAudit(app.ctx.db));
};
