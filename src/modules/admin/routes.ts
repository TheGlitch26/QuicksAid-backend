// /admin/* — staff accounts, hospitals, crews and the audit log. Admin only.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { caller, guard } from '../../auth/plugin.js';
import { unauthorized } from '../../lib/errors.js';
import { T } from '../../lib/texts.js';
import { parse } from '../../lib/validate.js';
import { listAudit } from '../audit/service.js';
import { createResourceAdminService } from './resources.service.js';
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
const HospitalUpdateRequest = z.object({
  emergency: z.enum(['open', 'limited', 'closed']).optional(),
  active: z.boolean().optional(),
  freeBeds: z.number().finite().nullish(),
});
const AmbulanceCreateRequest = z.object({
  id: z.string().max(20),
  provider: z.enum(['government', 'private']),
  service: z.string().max(20),
  type: z.string().max(80),
  crew: z.string().max(120),
});
const AmbulanceUpdateRequest = z.object({ status: z.enum(['available', 'service']) });

export const adminRoutes: FastifyPluginAsync = async (app) => {
  const staff = createStaffService(app.ctx);
  const resources = createResourceAdminService(app.ctx);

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

  // Hospitals and crews (GET /hospitals and GET /ambulances are shared: modules/resources)
  app.patch('/admin/hospitals/:id', async (request) => {
    const { id } = parse(IdParam, request.params);
    return resources.updateHospital(await actor(request), id, parse(HospitalUpdateRequest, request.body));
  });

  app.post('/admin/ambulances', async (request) => resources.addAmbulance(await actor(request), parse(AmbulanceCreateRequest, request.body)));

  app.patch('/admin/ambulances/:id', async (request) => {
    const { id } = parse(IdParam, request.params);
    return resources.updateAmbulance(await actor(request), id, parse(AmbulanceUpdateRequest, request.body).status);
  });

  // Not in the contract yet: the frontend has no screen for it (PLAN.md → phase 6).
  app.post('/admin/ambulances/:id/tablet-password', async (request) => {
    const { id } = parse(IdParam, request.params);
    return resources.tabletPassword(await actor(request), id);
  });

  app.get('/admin/audit', async () => listAudit(app.ctx.db));
};
