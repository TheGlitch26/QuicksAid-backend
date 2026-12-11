// /profile — the citizen's own medical card. /profile/records is the hospital's (admin stands in for now).
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { caller, guard } from '../../auth/plugin.js';
import { forbidden, unauthorized } from '../../lib/errors.js';
import { T } from '../../lib/texts.js';
import { parse } from '../../lib/validate.js';
import { createProfileService } from './service.js';

const text = (max: number) => z.string().max(max).optional();
// Other fields the frontend sends back (name, age, idCard…) are dropped by z.object and ignored.
// birthDate is used only by an unverified account (the service ignores it once the identity is verified).
const ProfileUpdateRequest = z.object({
  birthDate: z.string().max(20).nullish(),
  photo: z.string().max(2_000_000).nullish(),
  phone: text(30),
  blood: text(20),
  allergies: text(1000),
  conditions: text(1000),
  permanentMedications: text(1000),
  notes: text(2000),
  shareLocation: z.boolean().optional(),
  shareMedical: z.boolean().optional(),
});
const RecordCreateRequest = z.object({
  userId: z.string().max(60),
  title: z.string().trim().min(1).max(200),
  date: z.string().regex(/^\d{2}\.\d{2}\.\d{4}$/),
  note: text(2000),
  doctor: text(120),
  specialty: text(120),
  hospital: text(200),
  prescription: z.array(z.object({ name: z.string().max(120), dose: z.string().max(60), instruction: z.string().max(300).optional() })).max(30).optional(),
});

export const profileRoutes: FastifyPluginAsync = async (app) => {
  const profiles = createProfileService(app.ctx);
  const citizen = { preHandler: guard(['user']) };

  app.get('/profile', citizen, async (request) => profiles.get(caller(request).userId));

  app.patch('/profile', citizen, async (request) => profiles.update(caller(request).userId, parse(ProfileUpdateRequest, request.body)));

  app.post('/profile/records', { preHandler: guard('any') }, async (request) => {
    const me = caller(request);
    if (me.role !== 'admin') throw forbidden(T.recordsHospitalOnly);
    const actor = await app.ctx.db.user.findUnique({ where: { id: me.userId }, select: { id: true, name: true } });
    if (!actor) throw unauthorized();
    return profiles.addRecord(actor, parse(RecordCreateRequest, request.body));
  });
};
