// /medications and /intakes — the citizen's own medication schedule and dose log.
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { caller, guard } from '../../auth/plugin.js';
import { parse } from '../../lib/validate.js';
import { createMedicationService } from './service.js';

const fields = {
  name: z.string().max(80),
  dose: z.string().max(60),
  times: z.array(z.string().max(5)).max(24),
  amounts: z.record(z.string().max(5), z.number().finite()).optional(),
  meal: z.enum(['before', 'after', 'any']).optional(),
  days: z.array(z.number()).max(14),
  start: z.string().max(10).optional(),
  end: z.string().max(10).nullish(),
};
// The old format { time: "09:00" } is still read as a one-item `times` (API.md).
const MedicationCreateRequest = z
  .object({ ...fields, times: fields.times.optional(), time: z.string().max(5).optional() })
  .transform(({ time, times, ...rest }) => ({ ...rest, times: times ?? (time ? [time] : []) }));
const MedicationUpdateRequest = z.object({
  name: fields.name.optional(),
  dose: fields.dose.optional(),
  times: fields.times.optional(),
  amounts: fields.amounts,
  meal: fields.meal,
  days: fields.days.optional(),
  start: fields.start,
  end: fields.end,
});
const IntakeRequest = z.object({ medId: z.string().max(60), date: z.string().max(10), time: z.string().max(5), status: z.enum(['taken', 'skipped']) });
const IdParam = z.object({ id: z.string().max(60) });

export const medicationRoutes: FastifyPluginAsync = async (app) => {
  const meds = createMedicationService(app.ctx);
  app.addHook('preHandler', guard(['user']));
  const me = (request: Parameters<typeof caller>[0]) => caller(request).userId;
  const id = (request: { params: unknown }) => parse(IdParam, request.params).id;

  app.get('/medications', async (request) => meds.list(me(request)));
  app.post('/medications', async (request) => meds.add(me(request), parse(MedicationCreateRequest, request.body)));
  app.patch('/medications/:id', async (request) => meds.update(me(request), id(request), parse(MedicationUpdateRequest, request.body)));
  app.delete('/medications/:id', async (request) => meds.remove(me(request), id(request)));

  app.get('/intakes', async (request) => meds.intakes(me(request)));
  app.put('/intakes', async (request) => meds.logIntake(me(request), parse(IntakeRequest, request.body)));
};
