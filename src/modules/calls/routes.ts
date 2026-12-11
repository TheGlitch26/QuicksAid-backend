// /calls and /registry/lookup (API.md → "Çağırışlar"). Who may do what is checked here (role) and in the
// service (whose call it is, which desk).
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { caller, guard } from '../../auth/plugin.js';
import { CALL_STATUSES, OUTCOMES } from '../../domain/callStatus.js';
import { unauthorized } from '../../lib/errors.js';
import { T } from '../../lib/texts.js';
import { parse } from '../../lib/validate.js';
import { createCallService, type Actor } from './service.js';

const text = (max: number) => z.string().max(max);
const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);
const Provider = z.enum(['government', 'private']);
const Service = z.enum(['ambulance', 'moto', 'air', 'disaster', 'doctor', 'transport']);
const Gender = z.enum(['male', 'female']).or(z.literal('')).nullish();
const Age = z.union([z.number(), text(4)]).nullish();
// Uploads come later (PLAN.md): the url is still the browser's own blob: link, kept as sent.
const Voice = z.object({ url: text(500).nullish().transform((value) => value ?? null), seconds: z.number().min(0).max(3600).transform(Math.round) });
const Address = z.object({
  districtId: text(30).nullish(),
  street: text(120).optional(),
  building: text(20).optional(),
  block: text(20).optional(),
  floor: text(20).optional(),
  apt: text(20).optional(),
  landmark: text(120).optional(),
});

const CitizenCallRequest = z.object({
  symptomId: text(60).default('other'),
  provider: Provider.default('government'),
  service: Service.optional(),
  hospitalId: text(60).nullish(),
  doctor: z.object({ patientType: z.enum(['adult', 'child']), specialty: z.enum(['therapist', 'pediatrician', 'cardiologist', 'neurologist', 'ent', 'traumatologist', 'auto']) }).nullish(),
  note: text(1000).nullish().transform((value) => value ?? ''),
  voice: Voice.nullish(),
  shareMedical: z.boolean().optional(),
  location: z.object({ label: text(200).optional(), lat: lat.nullish(), lng: lng.nullish(), address: Address.optional() }).nullish(),
  forOther: z.object({ name: text(120).optional(), age: Age, gender: Gender, relation: z.enum(['relative', 'neighbor', 'passerby', 'other']).optional(), addressNote: z.string().max(1000).nullish() }).nullish(),
});

const PhoneCallRequest = z.object({
  phoneCallId: text(60).nullish(),
  address: Address.default({}),
  symptomId: text(60).optional(),
  note: text(1000).optional(),
  patient: z
    .object({ fin: text(10).optional(), name: text(60).optional(), surname: text(60).optional(), patronymic: text(60).optional(), age: Age, gender: Gender, birthDate: text(10).nullish() })
    .optional(),
  caller: z.object({ phone: text(30).optional(), extraPhone: text(30).optional(), name: text(120).optional() }).optional(),
  provider: Provider.optional(),
});

const CallPatchRequest = z.object({
  status: z.enum(['pending', 'accepted', 'on-way', 'arrived', 'hosp-request', 'hosp-selected', 'transporting', 'closed']).optional(),
  outcome: text(30).optional(), // checked by the service ("Nəticə yanlışdır.")
  refusal: z.object({ byName: text(120).optional(), byPhone: text(30).optional(), note: text(500).optional() }).nullish(),
  manualReason: text(500).optional(),
  location: z.object({ lat: lat.nullish(), lng: lng.nullish(), label: text(200).optional(), address: Address.optional() }).optional(),
  details: z
    .object({ name: text(120).optional(), age: Age, gender: Gender, birthDate: text(10).nullish(), callerName: text(120).optional(), callerPhone: text(30).optional() })
    .optional(),
  waitCrew: z.boolean().optional(),
  provider: Provider.optional(),
  service: Service.optional(),
  hospitalId: text(60).optional(),
  ambulanceId: text(30).optional(),
  redFlag: z.boolean().optional(),
  levelReason: text(500).optional(),
  confirmLevel: z.boolean().optional(),
});

const MessageRequest = z.object({ text: text(1000).optional(), voice: Voice.nullish() });
const NoteRequest = z.object({ text: text(1000).default('') });
const TransferRequest = z.object({ to: text(60) });
const FamilyReplyRequest = z.object({ memberId: text(60).optional(), reply: text(60) });
const CrewPatchRequest = z.object({ status: z.enum(CALL_STATUSES).optional(), outcome: z.enum(OUTCOMES).optional() });
const LookupRequest = z.object({ fin: text(20).default('') });
const IdParam = z.object({ id: text(60) });

export const callRoutes: FastifyPluginAsync = async (app) => {
  const calls = createCallService(app.ctx);
  const { db } = app.ctx;
  const id = (request: { params: unknown }) => parse(IdParam, request.params).id;
  const me = (request: FastifyRequest) => caller(request).userId;

  async function actor(request: FastifyRequest): Promise<Actor> {
    const user = await db.user.findUnique({ where: { id: caller(request).userId }, select: { id: true, role: true, name: true, desk: true, unitId: true } });
    if (!user) throw unauthorized();
    return user;
  }

  const staff = guard(['dispatcher', 'manager']);
  const staffOrCrew = guard(['dispatcher', 'manager', 'crew']);
  const citizen = guard(['user']);

  // Fixed paths first (Fastify matches them before /calls/:id anyway).
  app.get('/calls', { preHandler: staffOrCrew }, async (request) => {
    const who = await actor(request);
    return who.role === 'crew' ? calls.listForCrew(who.unitId ?? '') : calls.listForStaff(who);
  });
  app.get('/calls/mine', { preHandler: citizen }, async (request) => calls.listMine(me(request)));
  app.post('/calls', { preHandler: citizen }, async (request) => calls.createForCitizen(me(request), parse(CitizenCallRequest, request.body)));
  app.post('/calls/phone', { preHandler: guard(['dispatcher'], { deniedMessage: T.phoneSheetOnly }) }, async (request) =>
    calls.createFromPhone(await actor(request), parse(PhoneCallRequest, request.body)),
  );
  app.post('/registry/lookup', { preHandler: staff }, async (request) => calls.lookup(parse(LookupRequest, request.body ?? {}).fin));

  app.patch('/calls/:id', { preHandler: staffOrCrew }, async (request) => {
    const who = await actor(request);
    if (who.role !== 'crew') return calls.update(who, id(request), parse(CallPatchRequest, request.body ?? {}));
    // A tablet sends only { status, outcome? }; anything else is not a step it can take (409, as in the mock).
    const body = (request.body ?? {}) as Record<string, unknown>;
    const otherFields = Object.keys(body).some((key) => key !== 'status' && key !== 'outcome');
    return calls.crewStep(who, id(request), parse(CrewPatchRequest, body), otherFields);
  });
  app.post('/calls/:id/accept', { preHandler: guard(['dispatcher'], { deniedMessage: T.acceptDispatcherOnly }) }, async (request) =>
    calls.accept(await actor(request), id(request)),
  );
  app.post('/calls/:id/transfer', { preHandler: guard(['manager'], { deniedMessage: T.managerOnly }) }, async (request) =>
    calls.transfer(await actor(request), id(request), parse(TransferRequest, request.body).to),
  );
  app.post('/calls/:id/notes', { preHandler: guard(['dispatcher', 'manager'], { deniedMessage: T.noPermission }) }, async (request) =>
    calls.addNote(await actor(request), id(request), parse(NoteRequest, request.body ?? {}).text),
  );
  app.post('/calls/:id/messages', { preHandler: guard(['user', 'dispatcher', 'manager'], { deniedMessage: T.noPermission }) }, async (request) =>
    calls.message(await actor(request), id(request), parse(MessageRequest, request.body ?? {})),
  );

  app.post('/calls/:id/cancel', { preHandler: citizen }, async (request) => calls.cancel(me(request), id(request)));
  app.post('/calls/:id/family-replies', { preHandler: citizen }, async (request) =>
    calls.familyReply(await actor(request), id(request), parse(FamilyReplyRequest, request.body)),
  );
};
