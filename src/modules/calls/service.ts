// Calls (API.md → "Çağırışlar"): the citizen's SOS, the phone desk's call sheet, and every dispatcher step.
// Ported from frontend/src/core/services/api/mockApi.js (buildCall, moveTo, updateCall …): same rules, same texts.
//
// Every change goes through change(): it reads the call, lets the step edit a copy (a Draft), and writes it back
// only if nobody else wrote in between (the `version` column), retrying a few times otherwise. Side effects —
// the `calls` message, notifications, family updates, a pending desk change — run after the write.
import type { AppContext } from '../../context.js';
import type { Role } from '../../auth/roles.js';
import {
  ALLOWED,
  CANCELLABLE,
  CITIZEN_BODY,
  CREW_BUSY,
  CREW_DONE_MS,
  crewStepAllowed,
  ETA_STATUSES,
  EVENT_TEXT,
  FAMILY_REPLIES,
  ON_SCENE,
  OUTCOMES,
  PROVIDER_LABELS,
  REFUSALS,
  SPECIALTIES,
  STATE_LABELS,
  STATUS_TEXT,
  stateOf,
  type CallState,
} from '../../domain/callStatus.js';
import { familyView, reachesFamily } from '../../domain/familyCall.js';
import { DEFAULT_ORIGIN, distanceKm, etaMinutes, inServiceArea, type LatLng } from '../../domain/geo.js';
import { districtOf, findService, OTHER_REASON_ID, SEVERE_SYMPTOMS, type Provider, type ServiceType } from '../../domain/reference.js';
import { assessLevel, levelLabel, rulesFromReasons } from '../../domain/triage.js';
import { activeCallsByUnit } from '../../domain/units.js';
import { applyPendingDesk } from '../../domain/workload.js';
import type { Ambulance, Hospital, NotificationType, Reason } from '../../generated/prisma/client.js';
import { addressLabel, locateAddress } from '../../geo/geocoder.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { ageFrom, isValidFin, normalizeFin } from '../../lib/identity.js';
import { newId } from '../../lib/ids.js';
import { formatPhone, normalizePhone } from '../../lib/phone.js';
import { CALL_WORDS, NOTE, T } from '../../lib/texts.js';
import { toFamilyLink } from '../family/service.js';
import { notify, type NewNotification } from '../notifications/service.js';
import {
  forCitizen,
  forFamily,
  pointOf,
  PROTOCOL_START,
  protocolOf,
  toCall,
  toRow,
  type Address,
  type CallData,
  type CallRow,
  type MedicalShare,
  type Voice,
} from './model.js';

/** Who is acting, read from the database on every request (name and desk can change). */
export interface Actor {
  id: string;
  role: Role;
  name: string;
  desk: 'app' | 'phone' | null;
  /** Crew tablet only: its vehicle. */
  unitId?: string | null;
}

export interface CitizenCallInput {
  symptomId: string;
  provider: Provider;
  service?: ServiceType | undefined;
  hospitalId?: string | null | undefined;
  doctor?: { patientType: string; specialty: string } | null | undefined;
  note?: string | undefined;
  voice?: Voice | null | undefined;
  shareMedical?: boolean | undefined;
  location?: { label?: string | undefined; lat?: number | null | undefined; lng?: number | null | undefined; address?: Partial<Address> | undefined } | null | undefined;
  forOther?: { name?: string | undefined; age?: number | string | null | undefined; gender?: 'male' | 'female' | '' | null | undefined; relation?: string | undefined; addressNote?: string | null | undefined } | null | undefined;
}

export interface PhoneCallInput {
  phoneCallId?: string | null | undefined;
  address: Partial<Address>;
  symptomId?: string | undefined;
  note?: string | undefined;
  patient?: { fin?: string | undefined; name?: string | undefined; surname?: string | undefined; patronymic?: string | undefined; age?: number | string | null | undefined; gender?: 'male' | 'female' | '' | null | undefined; birthDate?: string | null | undefined } | undefined;
  caller?: { phone?: string | undefined; extraPhone?: string | undefined; name?: string | undefined } | undefined;
  provider?: Provider | undefined;
}

export interface CallPatch {
  status?: string | undefined;
  outcome?: string | undefined;
  refusal?: { byName?: string | undefined; byPhone?: string | undefined; note?: string | undefined } | null | undefined;
  manualReason?: string | undefined;
  location?: { lat?: number | null | undefined; lng?: number | null | undefined; label?: string | undefined; address?: Partial<Address> | undefined } | undefined;
  details?: { name?: string | undefined; age?: number | string | null | undefined; gender?: 'male' | 'female' | '' | null | undefined; birthDate?: string | null | undefined; callerName?: string | undefined; callerPhone?: string | undefined } | undefined;
  waitCrew?: boolean | undefined;
  provider?: Provider | undefined;
  service?: ServiceType | undefined;
  hospitalId?: string | undefined;
  ambulanceId?: string | undefined;
  redFlag?: boolean | undefined;
  levelReason?: string | undefined;
  confirmLevel?: boolean | undefined;
}

type Params = Record<string, string | number>;
const nowIso = () => new Date().toISOString();
const MAX_ATTEMPTS = 4;

/** One step's working copy of a call, plus what to do once it is saved. */
class Draft {
  readonly before: CallData;
  readonly notifications: NewNotification[] = [];
  /** Set when the status changed: emergency contacts are told (domain/familyCall.ts). */
  familyState: CallState | null = null;
  /** Dispatchers who may have finished their work (pending desk change). */
  readonly release = new Set<string>();

  constructor(
    public call: CallData,
    readonly actor: string,
    private readonly hospitals: Map<string, Hospital>,
  ) {
    this.before = structuredClone(call);
  }

  hospitalShort(id: string | null) {
    return id ? (this.hospitals.get(id)?.short ?? id) : '';
  }

  event(type: string, text: string, params: Record<string, unknown> | null = null, actor = this.actor) {
    this.call.events = [...this.call.events, { id: newId('e'), type, at: nowIso(), actor, text, params }];
  }

  notifyCitizen(type: NotificationType, title: string, body: string, params?: Params) {
    if (this.call.userId) this.notifications.push({ userId: this.call.userId, type, title, body, ...(params ? { params } : {}) });
  }

  /** mockApi.js → moveTo: the status step, its timeline entry and the citizen's notification. */
  moveTo(status: string, options: { outcome?: string; actor?: string; hospitalId?: string | null; refusal?: CallPatch['refusal'] } = {}) {
    const actor = options.actor ?? this.actor;
    const call = this.call;
    call.status = status;
    if (options.hospitalId) call.hospitalId = options.hospitalId;
    if (status === 'closed') call.outcome = options.outcome ?? 'done';
    if (options.refusal) {
      const { byName = '', byPhone = '', note = '' } = options.refusal;
      call.refusal = { byName: byName.trim(), byPhone: byPhone.trim(), note: note.trim(), at: nowIso(), dispatcher: actor };
    }
    if (status === 'arrived' || status === 'closed') call.eta = null;
    const state = stateOf(call);
    const params = { name: actor, unit: call.ambulanceId ?? '', hospital: this.hospitalShort(call.hospitalId), by: call.refusal?.byName || '—' };
    this.event(status, STATUS_TEXT[state] ?? '', params, actor);
    this.notifyCitizen('sos', STATE_LABELS[state], CITIZEN_BODY[state] ?? '', params);
    this.familyState = state;
    if (status === 'closed' && call.dispatcherId) this.release.add(call.dispatcherId);
  }
}

const cleanText = (value: string | undefined | null) => (value ?? '').trim();
const toAge = (value: number | string | null | undefined) => {
  if (value === null || value === undefined || value === '') return null;
  const age = Math.round(Number(value));
  return Number.isFinite(age) && age >= 0 && age <= 130 ? age : null;
};
const toGender = (value: string | null | undefined): 'male' | 'female' | null => (value === 'male' || value === 'female' ? value : null);
const displayPhone = (value: string) => {
  const normalized = normalizePhone(value);
  return normalized ? formatPhone(normalized) : value.trim();
};

export function createCallService({ db, events }: AppContext) {
  // ——— reading ———

  const hospitalMap = async () => new Map((await db.hospital.findMany()).map((row) => [row.id, row]));

  /** Dispatcher: their own calls and their desk's waiting ones. Manager: all (API.md → GET /calls). */
  const canSee = (actor: Actor, call: Pick<CallData, 'dispatcherId' | 'status' | 'source'>) =>
    actor.role !== 'dispatcher' || call.dispatcherId === actor.id || (call.status === 'pending' && call.source === actor.desk);

  /** A dispatcher may change only their own call, or a waiting one of their desk (it becomes theirs). */
  function assertDispatcher(actor: Actor, call: CallData) {
    if (actor.role !== 'dispatcher') return;
    if (call.dispatcherId && call.dispatcherId !== actor.id) throw forbidden(T.otherDispatchersCall, 'not_your_call');
    if (!canSee(actor, call)) throw notFound(T.callNotFound, 'call_not_found');
  }

  async function listForStaff(actor: Actor) {
    const where =
      actor.role === 'dispatcher'
        ? { OR: [{ dispatcherId: actor.id }, { status: 'pending', source: actor.desk ?? 'app', dispatcherId: null }] }
        : {};
    const rows = await db.call.findMany({ where, orderBy: { createdAt: 'desc' }, take: 500 });
    return rows.map(toCall);
  }

  /**
   * Crew tablet (API.md → "Ekipaj planşeti"): its vehicle's calls from "on-way" to "transporting", and the ones it
   * was sent to that closed in the last 24 hours. A call still waiting for a dispatcher is not the crew's yet.
   */
  async function listForCrew(unitId: string) {
    const since = Date.now() - CREW_DONE_MS;
    const rows = await db.call.findMany({
      where: { ambulanceId: unitId, OR: [{ status: { in: [...CREW_BUSY] } }, { status: 'closed', updatedAt: { gte: new Date(since) } }] },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const closedAt = (call: CallData) => call.events.findLast((item) => item.type === 'closed' || item.type === 'cancelled')?.at;
    return rows
      .map(toCall)
      .filter((call) => call.status !== 'closed' || (call.events.some((item) => item.type === 'on-way') && Date.parse(closedAt(call) ?? call.createdAt) >= since));
  }

  async function listMine(userId: string) {
    const rows = await db.call.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 200 });
    return rows.map((row) => forCitizen(toCall(row)));
  }

  // ——— writing ———

  async function nextProtocol() {
    const row = await db.counter.upsert({
      where: { name: 'protocol' },
      create: { name: 'protocol', value: PROTOCOL_START + 1 },
      update: { value: { increment: 1 } },
    });
    return protocolOf(row.value);
  }

  /** After a write: the calls channel, notifications, family, pending desk changes. */
  async function afterCommit(row: CallRow, draft: Draft) {
    const call = toCall(row);
    // Full call for staff. The WebSocket layer (phase 5) sends citizens only their own calls, without `notes`.
    events.publish({ channel: 'calls', type: 'call.upserted', call });
    for (const item of draft.notifications) await notify(db, events, item);
    if (draft.familyState) await tellFamily(row, draft.familyState);
    for (const id of draft.release) await applyPendingDesk(db, events, id);
    return call;
  }

  async function change(id: string, actor: string, step: (draft: Draft) => void | Promise<void>): Promise<CallData> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const row = await db.call.findUnique({ where: { id } });
      if (!row) throw notFound(T.callNotFound, 'call_not_found');
      const draft = new Draft(toCall(row), actor, await hospitalMap());
      await step(draft);
      const { id: _id, protocol: _protocol, createdAt: _createdAt, ...data } = toRow(draft.call);
      const saved = await db.call.updateMany({ where: { id, version: row.version }, data: { ...data, version: { increment: 1 } } });
      if (saved.count === 1) return afterCommit(await db.call.findUniqueOrThrow({ where: { id } }), draft);
    }
    throw conflict(T.requestFailed, 'call_busy');
  }

  /** Emergency contacts who accepted: link.updated (with the call) and a notification (mockApi.js → familyDemoSos). */
  async function tellFamily(row: CallRow, state: CallState) {
    if (!reachesFamily(row)) return;
    const members = await db.familyMember.findMany({
      where: { ownerId: row.userId!, status: 'accepted', linkedUserId: { not: null } },
      include: { owner: { select: { name: true } } },
    });
    const F = NOTE.familyStatus;
    for (const member of members) {
      const view = await familyView(db, row, member.shareLocation);
      events.publish({ channel: 'family', type: 'link.updated', link: toFamilyLink(member, view), userIds: [member.linkedUserId!] });
      const toHospital = state === 'hosp-selected' || state === 'transporting' || state === 'hospitalized';
      const body = state === 'pending' ? F.sos : toHospital ? F.hospital : row.status === 'closed' ? F.closed : F.unit;
      const hospital = row.hospitalId ? ((await db.hospital.findUnique({ where: { id: row.hospitalId } }))?.short ?? '') : '';
      await notify(db, events, {
        userId: member.linkedUserId!,
        type: 'family',
        title: F.title,
        body,
        params: { name: member.owner.name, status: state === 'pending' ? 'SOS' : STATE_LABELS[state], symptom: row.symptom, hospital, unit: row.ambulanceId ?? '' },
      });
    }
  }

  /** The nearest free crew of the chosen kind; if none is free, the nearest of that kind (mockApi.js → pickAmbulance). */
  async function pickUnit(provider: Provider, service: ServiceType, point: LatLng | null): Promise<Ambulance | null> {
    const [units, busy] = await Promise.all([db.ambulance.findMany({ where: { provider, service }, orderBy: { id: 'asc' } }), activeCallsByUnit(db)]);
    const free = units.filter((unit) => unit.status === 'available' && !busy.has(unit.id));
    const pool = free.length ? free : units;
    if (!point) return pool[0] ?? null;
    return [...pool].sort((a, b) => distanceKm(a, point) - distanceKm(b, point))[0] ?? null;
  }
  const etaFor = (unit: Pick<Ambulance, 'lat' | 'lng'> | null, point: LatLng | null) => (unit && point ? etaMinutes(distanceKm(unit, point)) : null);

  interface Build {
    source: 'app' | 'phone';
    person: { userId: string | null; name: string; phone: string; age: number | null; gender: 'male' | 'female' | null; photo: string | null };
    reason: Reason;
    reasons: Reason[];
    provider: Provider;
    service: ServiceType;
    hospitalId: string | null;
    doctor: { patientType: string; specialty: string } | null;
    note: string;
    voice: Voice | null;
    location: { label: string; lat: number; lng: number } | { label: string; lat: null; lng: null };
    medical: MedicalShare | null;
    dispatcher: Actor | null;
    extra: Partial<CallData>;
  }

  /** mockApi.js → buildCall: triage, crew, ETA and the first timeline entry. */
  async function buildCall(input: Build): Promise<CallData> {
    const service = findService(input.provider, input.service) ?? findService(input.provider, 'ambulance')!;
    const point = pointOf(input.location);
    const hospitals = await db.hospital.findMany({ where: { active: true } });
    const origin = point ?? DEFAULT_ORIGIN;
    // Government: the citizen does not pick a hospital; the dispatcher picks it when the doctor asks (hosp-selected).
    // Private: the chosen clinic sends the crew, so it stays (else the nearest active clinic).
    const clinics = hospitals.filter((item) => item.type === input.provider);
    const hospital =
      input.provider === 'government'
        ? null
        : (clinics.find((item) => item.id === input.hospitalId) ?? clinics.sort((a, b) => distanceKm(a, origin) - distanceKm(b, origin))[0] ?? null);
    const conditions = input.medical?.conditions ?? '';
    // The level is only Qırmızı / Sadə; a serious complaint comes in red even for a non-urgent service.
    const triage = assessLevel(input.reason.id, input.note, rulesFromReasons(input.reasons));
    const severe = SEVERE_SYMPTOMS.includes(input.reason.id) || input.reason.redFlag;
    const mismatch = !service.urgent && severe;
    const unit = await pickUnit(input.provider, service.id, point);
    const doctor = service.id === 'doctor' ? input.doctor : null;
    const wanted = doctor ? ` İstənilən həkim: ${SPECIALTIES[doctor.specialty] ?? doctor.specialty} (${doctor.patientType === 'child' ? 'uşaq' : 'böyük'} üçün).` : '';
    const at = nowIso();
    const dispatcher = input.dispatcher;

    return {
      id: newId(input.source === 'phone' ? 'ph' : 'sos', 8),
      protocol: await nextProtocol(),
      source: input.source,
      status: input.source === 'phone' ? 'accepted' : 'pending',
      outcome: null,
      cancelled: false,
      createdAt: at,
      userId: input.person.userId,
      dispatcherId: dispatcher?.id ?? null,
      dispatcherName: dispatcher?.name ?? null,
      name: input.person.name,
      age: input.person.age,
      gender: input.person.gender,
      birthDate: null,
      fin: null,
      photo: input.person.photo,
      phone: input.person.phone,
      callerName: null,
      callerPhone: null,
      callerExtra: null,
      forOther: null,
      symptomId: input.reason.id,
      symptom: input.reason.label,
      redFlag: triage.redFlag,
      suggestedRedFlag: triage.redFlag,
      levelConfirmed: false,
      triageFlags: triage.flags,
      reason: `${input.reason.label}${conditions ? ` + ${conditions}` : ''} · nümunə triaj qaydası`,
      summary: `${service.label}: ${input.reason.label}.${wanted}${mismatch ? ' Şikayət təcili ola bilər: ambulans göndərməyi nəzərdən keçirin.' : ''}`,
      condition: input.medical ? conditions || CALL_WORDS.noConditions : CALL_WORDS.notShared,
      location: input.location.label,
      lat: input.location.lat,
      lng: input.location.lng,
      address: null,
      provider: input.provider,
      service: service.id,
      doctor,
      hospitalId: hospital?.id ?? null,
      ambulanceId: unit?.id ?? null,
      eta: etaFor(unit, point),
      waitingCrew: null,
      refusal: null,
      manualClose: null,
      duplicate: false,
      note: input.note,
      voice: input.voice,
      medical: input.medical,
      events: [
        input.source === 'phone'
          ? { id: newId('e'), type: 'created', at, actor: dispatcher?.name ?? CALL_WORDS.system, text: EVENT_TEXT.createdPhone, params: null }
          : { id: newId('e'), type: 'created', at, actor: input.extra.callerName ?? input.person.name, text: EVENT_TEXT.createdApp, params: { service: service.label } },
      ],
      messages: input.note ? [{ id: newId('cm'), from: 'user', text: input.note, voice: null, at }] : [],
      notes: [],
      familyReplies: [],
      ...input.extra,
    };
  }

  async function insert(call: CallData, draft: Draft) {
    const row = await db.call.create({ data: toRow(call) });
    return afterCommit(row, draft);
  }

  const reasonFor = (reasons: Reason[], id: string | undefined) => reasons.find((item) => item.id === id) ?? null;

  /** POST /calls — the citizen's SOS (for themselves or "for someone else"). Never refused for a missing detail. */
  async function createForCitizen(userId: string, input: CitizenCallInput) {
    const user = await db.user.findUnique({ where: { id: userId }, include: { profile: true, records: { orderBy: { createdAt: 'desc' } } } });
    const profile = user?.profile;
    if (!user || !profile) throw notFound(T.notFound);
    const reasons = await db.reason.findMany();
    const reason = reasonFor(reasons, input.symptomId) ?? reasonFor(reasons, OTHER_REASON_ID)!;
    const other = input.forOther
      ? { name: cleanText(input.forOther.name) || CALL_WORDS.unknownPerson, age: toAge(input.forOther.age), gender: toGender(input.forOther.gender), relation: input.forOther.relation || 'other', addressNote: cleanText(input.forOther.addressNote ?? '').slice(0, 300) || null }
      : null;
    const loc = input.location;
    const location =
      loc && typeof loc.lat === 'number' && typeof loc.lng === 'number'
        ? { label: cleanText(loc.label) || CALL_WORDS.noLocation, lat: loc.lat, lng: loc.lng }
        : { label: cleanText(loc?.label) || CALL_WORDS.noLocation, lat: null, lng: null };
    const medical: MedicalShare | null =
      !other && input.shareMedical
        ? {
            blood: profile.blood,
            allergies: profile.allergies,
            conditions: profile.conditions,
            notes: profile.notes,
            permanentMedications: profile.permanentMedications,
            records: user.records.map(({ title, date, doctor, hospital }) => ({ title, date, doctor, hospital })),
          }
        : null;
    const address = loc?.address ? { districtId: districtOf(loc.address.districtId)?.id ?? null, street: cleanText(loc.address.street), ...pickAddress(loc.address) } : null;

    const call = await buildCall({
      source: 'app',
      person: other
        ? { userId, name: other.name, phone: user.phone, age: other.age, gender: other.gender, photo: null }
        : { userId, name: profile.name, phone: user.phone, age: ageFrom(profile.birthDate), gender: profile.gender, photo: profile.idPhoto },
      reason,
      reasons,
      provider: input.provider,
      service: input.service ?? 'ambulance',
      hospitalId: input.hospitalId ?? null,
      doctor: input.doctor ?? null,
      note: cleanText(input.note),
      voice: input.voice ?? null,
      location,
      medical,
      dispatcher: null,
      extra: other
        ? { forOther: { relation: other.relation, addressNote: other.addressNote }, callerName: profile.name, callerPhone: user.phone, address }
        : { address },
    });
    const draft = new Draft(call, profile.name, await hospitalMap());
    const clinic = call.hospitalId ? draft.hospitalShort(call.hospitalId) : '';
    const serviceLabel = findService(call.provider, call.service)?.label ?? '';
    draft.notifyCitizen('sos', NOTE.callSent.title, clinic ? NOTE.callSent.body : NOTE.callSent.bodyNoHospital, { service: serviceLabel, ...(clinic ? { hospital: clinic } : {}) });
    draft.familyState = 'pending';
    return forCitizen(await insert(call, draft));
  }

  /** POST /calls/phone — the phone desk's call sheet. The address is geocoded, the call starts as accepted. */
  async function createFromPhone(actor: Actor, input: PhoneCallInput) {
    if (actor.role !== 'dispatcher' || actor.desk !== 'phone') throw forbidden(T.phoneSheetOnly, 'phone_desk_only');
    const reasons = await db.reason.findMany();
    const reason = reasonFor(reasons, input.symptomId);
    if (!reason || !reason.active) throw badRequest(T.reasonRequired, 'reason_required');
    const callerPhone = cleanText(input.caller?.phone);
    if (!callerPhone) throw badRequest(T.callerPhoneRequired, 'caller_phone_required');
    const district = districtOf(input.address.districtId);
    const street = cleanText(input.address.street);
    if (!district || !street) throw badRequest(T.addressRequired, 'address_required');
    const fin = input.patient?.fin ? normalizeFin(input.patient.fin) : '';
    if (fin && !isValidFin(fin)) throw badRequest(T.finLength, 'invalid_fin');

    const patient = input.patient ?? {};
    const name = [patient.surname, patient.name, patient.patronymic].map(cleanText).filter(Boolean).join(' ') || CALL_WORDS.unknownPatient;
    const address: Address = { districtId: district.id, street, building: '', block: '', floor: '', apt: '', landmark: '', ...pickAddress(input.address) };
    const point = locateAddress({ districtId: district.id, street, building: address.building ?? '' });
    const phone = displayPhone(callerPhone);

    const call = await buildCall({
      source: 'phone',
      person: { userId: null, name, phone, age: toAge(patient.age), gender: toGender(patient.gender), photo: null },
      reason,
      reasons,
      provider: input.provider ?? 'government',
      service: 'ambulance',
      hospitalId: null,
      doctor: null,
      note: cleanText(input.note),
      voice: null,
      location: { label: addressLabel(address), ...point },
      medical: null,
      dispatcher: actor,
      extra: {
        address,
        birthDate: cleanText(patient.birthDate) || null,
        callerPhone: phone,
        callerExtra: cleanText(input.caller?.extraPhone),
        callerName: cleanText(input.caller?.name),
        fin: fin || null,
        condition: CALL_WORDS.byPhone,
        messages: [],
      },
    });
    // input.phoneCallId links the 103 call record to this call: phone calls arrive in phase 6.
    return insert(call, new Draft(call, actor.name, await hospitalMap()));
  }

  /** POST /calls/:id/accept — an app dispatcher takes a waiting call. 409 if someone was faster. */
  async function accept(actor: Actor, id: string) {
    if (actor.role !== 'dispatcher') throw forbidden(T.acceptDispatcherOnly, 'dispatcher_only');
    return change(id, actor.name, (draft) => {
      const call = draft.call;
      if (call.status !== 'pending') throw conflict(T.callTaken, 'call_taken');
      if (call.source !== actor.desk) throw notFound(T.callNotFound, 'call_not_found');
      call.dispatcherId = actor.id;
      call.dispatcherName = actor.name;
      draft.moveTo('accepted');
    });
  }

  /** POST /calls/:id/transfer — the manager hands an open call to another dispatcher. */
  async function transfer(actor: Actor, id: string, to: string) {
    const target = await db.user.findUnique({ where: { id: to }, select: { id: true, role: true, name: true, status: true } });
    if (!target || target.role !== 'dispatcher' || target.status === 'blocked') throw notFound(T.transferNotFound, 'transfer_not_found');
    const exists = await db.call.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw notFound(T.transferNotFound, 'transfer_not_found');
    return change(id, actor.name, (draft) => {
      const call = draft.call;
      if (call.status === 'closed') throw conflict(T.stepNotAllowed, 'call_closed');
      if (call.dispatcherId && call.dispatcherId !== target.id) draft.release.add(call.dispatcherId);
      draft.event('transfer', EVENT_TEXT.transfer, { from: call.dispatcherName ?? '—', to: target.name });
      call.dispatcherId = target.id;
      call.dispatcherName = target.name;
    });
  }

  /** PATCH /calls/:id — every dispatcher step (mockApi.js → updateCall), in the same order. */
  async function update(actor: Actor, id: string, patch: CallPatch) {
    const [hospital, ambulance] = await Promise.all([
      patch.hospitalId ? db.hospital.findUnique({ where: { id: patch.hospitalId } }) : null,
      patch.ambulanceId ? db.ambulance.findUnique({ where: { id: patch.ambulanceId } }) : null,
    ]);
    if (patch.hospitalId && !hospital) throw notFound(T.hospitalNotFound, 'hospital_not_found');
    if (patch.ambulanceId && !ambulance) throw notFound(T.ambulanceNotFound, 'ambulance_not_found');
    if (patch.location && (patch.location.lat != null || patch.location.lng != null)) {
      const { lat, lng } = patch.location;
      if (lat == null || lng == null || !inServiceArea({ lat, lng })) throw badRequest(T.outsideServiceArea, 'outside_service_area');
    }

    return change(id, actor.name, async (draft) => {
      const before = draft.before;
      const call = draft.call;
      assertDispatcher(actor, before);

      // The place: picked from address search, a map click, or a corrected address. The crew's ETA follows.
      if (patch.location) {
        const { lat, lng, label, address } = patch.location;
        if (lat != null && lng != null) {
          call.lat = lat;
          call.lng = lng;
          const unit = call.ambulanceId ? await db.ambulance.findUnique({ where: { id: call.ambulanceId } }) : null;
          if (unit && ETA_STATUSES.includes(call.status)) call.eta = etaFor(unit, { lat, lng });
        }
        if (address) {
          const merged: Address = {
            districtId: null, street: '', building: '', block: '', floor: '', apt: '', landmark: '',
            ...(before.address ?? {}),
            ...(address.districtId !== undefined ? { districtId: districtOf(address.districtId)?.id ?? null } : {}),
            ...(address.street !== undefined ? { street: cleanText(address.street) } : {}),
            ...pickAddress(address),
          };
          call.address = merged;
          call.location = cleanText(label) || addressLabel(merged) || before.location;
        } else if (cleanText(label)) {
          call.location = cleanText(label);
        }
        if (call.location !== before.location) draft.event('update', EVENT_TEXT.addressChanged, { address: call.location });
        else draft.event('update', EVENT_TEXT.pointChanged, { lat: call.lat, lng: call.lng });
      }

      // Patient and caller corrections (e.g. from the refusal sheet). Only these fields.
      if (patch.details) {
        const details = patch.details;
        const keys = ['name', 'age', 'gender', 'birthDate', 'callerName', 'callerPhone'] as const;
        const changed = keys.filter((key) => details[key] !== undefined && String(details[key] ?? '') !== String(before[key] ?? ''));
        for (const key of changed) {
          if (key === 'age') call.age = toAge(details.age);
          else if (key === 'gender') call.gender = toGender(details.gender);
          else if (key === 'birthDate') call.birthDate = cleanText(details.birthDate) || null;
          else if (key === 'name') call.name = cleanText(details.name) || before.name;
          else call[key] = cleanText(details[key]);
        }
        if (changed.length) draft.event('update', EVENT_TEXT.detailsChanged, { fields: changed.join(', ') });
      }

      // "Ekipaj gözləyir": no fitting crew is free. The call leaves the list when a crew goes or it is closed.
      if (patch.waitCrew === true && !before.waitingCrew) {
        call.waitingCrew = { at: nowIso(), by: actor.name };
        draft.event('update', EVENT_TEXT.waitAdded);
      } else if (patch.waitCrew === false && before.waitingCrew) {
        call.waitingCrew = null;
        draft.event('update', EVENT_TEXT.waitRemoved);
      }

      if (patch.provider && patch.provider !== before.provider) {
        call.provider = patch.provider;
        draft.event('update', EVENT_TEXT.provider, { provider: PROVIDER_LABELS[patch.provider] ?? patch.provider });
      }
      // A service the new provider does not have falls back to an ambulance.
      const wanted = patch.service ?? before.service;
      const service = findService(call.provider, wanted) ? wanted : 'ambulance';
      if (service !== before.service) {
        call.service = service;
        if (service !== 'doctor') call.doctor = null;
        draft.event('update', EVENT_TEXT.service, { service: findService(call.provider, service)?.label ?? service });
      }
      if (patch.hospitalId && patch.hospitalId !== before.hospitalId && patch.status !== 'hosp-selected') {
        call.hospitalId = patch.hospitalId;
        draft.event('update', EVENT_TEXT.hospital, { hospital: draft.hospitalShort(patch.hospitalId) });
      }
      if (ambulance && ambulance.id !== before.ambulanceId) {
        call.ambulanceId = ambulance.id;
        call.eta = etaFor(ambulance, pointOf(call));
        draft.event('assigned', EVENT_TEXT.assigned, { unit: ambulance.id });
      }

      // Level (Qırmızı / Sadə): the system only suggests; the dispatcher confirms it, or changes it with a reason.
      if (patch.redFlag != null && patch.redFlag !== before.redFlag) {
        const reason = cleanText(patch.levelReason);
        if (!reason) throw badRequest(T.levelReasonRequired, 'level_reason_required');
        call.redFlag = patch.redFlag;
        call.levelConfirmed = true;
        draft.event('level', EVENT_TEXT.levelChanged, { from: levelLabel(before.redFlag), to: levelLabel(call.redFlag), reason });
      } else if (patch.confirmLevel && !before.levelConfirmed) {
        call.levelConfirmed = true;
        draft.event('level', EVENT_TEXT.levelConfirmed, { level: levelLabel(call.redFlag) });
      }
      // Sending a crew counts as accepting the suggested level.
      if (patch.status === 'on-way' && !call.levelConfirmed) {
        call.levelConfirmed = true;
        draft.event('level', EVENT_TEXT.levelConfirmed, { level: levelLabel(call.redFlag) });
      }

      // The dispatcher refuses hospitalisation: the crew helps on the spot and closes the call itself.
      if (patch.status === 'arrived' && before.status === 'hosp-request') {
        call.status = 'arrived';
        draft.event('hosp-denied', EVENT_TEXT.hospDenied);
        draft.notifyCitizen('sos', NOTE.hospitalisationDenied.title, NOTE.hospitalisationDenied.body);
        draft.familyState = 'arrived';
        return;
      }

      if (patch.status && patch.status !== before.status) {
        // "Send a crew" on a waiting call: the dispatcher takes it first.
        if (before.status === 'pending' && patch.status !== 'closed' && actor.role === 'dispatcher') {
          call.dispatcherId = actor.id;
          call.dispatcherName = actor.name;
          draft.moveTo('accepted');
        }
        if (!(ALLOWED[call.status] ?? []).includes(patch.status) && call.status !== patch.status) throw conflict(T.stepNotAllowed, 'step_not_allowed');
        if (patch.status === 'on-way' && !call.ambulanceId) throw conflict(T.crewRequired, 'crew_required');
        if (patch.status === 'hosp-selected' && !patch.hospitalId) throw badRequest(T.hospitalRequired, 'hospital_required');
        if (patch.status === 'closed' && patch.outcome && !(OUTCOMES as readonly string[]).includes(patch.outcome)) throw badRequest(T.badOutcome, 'bad_outcome');
        // Refusal: "Xəstə imtina etdi" before the crew arrives, "Həkimə imtina" with the crew there. Who refused is required.
        if (patch.outcome && REFUSALS.includes(patch.outcome)) {
          const onScene = ON_SCENE.includes(call.status);
          if (patch.outcome === 'doctor-refused' && !onScene) throw conflict(T.doctorRefusalOnScene, 'not_on_scene');
          if (patch.outcome === 'refused' && onScene) throw conflict(T.refusalCrewOnScene, 'crew_on_scene');
          if (!cleanText(patch.refusal?.byName)) throw badRequest(T.refusalByRequired, 'refusal_by_required');
        }
        // The doctor closes calls. A dispatcher closes one only as a fallback, with a reason.
        const manual = patch.status === 'closed' && !REFUSALS.includes(patch.outcome ?? '') && actor.role === 'dispatcher';
        const manualReason = cleanText(patch.manualReason);
        if (manual && !manualReason) throw badRequest(T.manualReasonRequired, 'manual_reason_required');
        if (manual) call.manualClose = { reason: manualReason, by: actor.name, at: nowIso() };
        if (call.status !== patch.status) {
          draft.moveTo(patch.status, {
            outcome: patch.outcome ?? 'done',
            hospitalId: patch.hospitalId ?? null,
            ...(patch.outcome && REFUSALS.includes(patch.outcome) ? { refusal: patch.refusal ?? null } : {}),
          });
        }
        if (call.manualClose && patch.status === 'closed') draft.event('update', EVENT_TEXT.manualClose, { reason: call.manualClose.reason });
        if (patch.status === 'on-way' || patch.status === 'closed') call.waitingCrew = null;
      }
    });
  }

  /**
   * PATCH /calls/:id from a crew tablet: only its own vehicle's call and only the tablet's buttons (CREW_STEPS).
   * The unit code is the actor in the timeline; the citizen and family hear about it as with any step.
   */
  async function crewStep(actor: Actor, id: string, patch: { status?: string | undefined; outcome?: string | undefined }, otherFields = false) {
    return change(id, actor.name, (draft) => {
      const call = draft.call;
      if (!actor.unitId || call.ambulanceId !== actor.unitId) throw forbidden(T.notYourUnit, 'not_your_unit');
      if (otherFields || !patch.status || !crewStepAllowed(call.status, patch)) throw conflict(T.stepNotAllowed, 'step_not_allowed');
      draft.moveTo(patch.status, { outcome: patch.outcome ?? 'done' });
      if (patch.status === 'closed') call.waitingCrew = null;
    });
  }

  /** POST /calls/:id/cancel — the citizen cancels their own call before the crew arrives. */
  async function cancel(userId: string, id: string) {
    const user = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
    const call = await change(id, user?.name ?? CALL_WORDS.system, (draft) => {
      const current = draft.call;
      if (current.userId !== userId) throw notFound(T.callNotFound, 'call_not_found');
      if (!CANCELLABLE.includes(current.status)) throw conflict(T.cannotCancel, 'cannot_cancel');
      Object.assign(current, { status: 'closed', cancelled: true, outcome: null, eta: null, waitingCrew: null });
      draft.event('cancelled', EVENT_TEXT.cancelled);
      draft.notifyCitizen('sos', NOTE.callCancelled.title, NOTE.callCancelled.body);
      draft.familyState = 'cancelled';
      if (current.dispatcherId) draft.release.add(current.dispatcherId);
    });
    return forCitizen(call);
  }

  /** POST /calls/:id/messages — citizen ↔ dispatcher chat. A dispatcher's message also notifies the citizen. */
  async function message(actor: Actor, id: string, input: { text?: string | undefined; voice?: Voice | null | undefined }) {
    const text = cleanText(input.text);
    if (!text && !input.voice) throw badRequest(T.emptyMessage, 'empty_message');
    const fromStaff = actor.role !== 'user';
    const call = await change(id, actor.name, (draft) => {
      if (fromStaff) assertDispatcher(actor, draft.call);
      else if (draft.call.userId !== actor.id) throw notFound(T.callNotFound, 'call_not_found');
      const voice = input.voice ? { url: input.voice.url ?? null, seconds: input.voice.seconds } : null;
      draft.call.messages = [...draft.call.messages, { id: newId('cm'), from: fromStaff ? 'dispatcher' : 'user', text, voice, at: nowIso() }];
      if (fromStaff) draft.notifyCitizen('message', NOTE.dispatcherMessage.title, text);
    });
    return fromStaff ? call : forCitizen(call);
  }

  /** POST /calls/:id/notes — internal notes between dispatcher and manager; the citizen never sees them. */
  async function addNote(actor: Actor, id: string, rawText: string) {
    if (actor.role !== 'dispatcher' && actor.role !== 'manager') throw forbidden(T.noPermission);
    const text = cleanText(rawText);
    if (!text) throw badRequest(T.emptyNote, 'empty_note');
    return change(id, actor.name, (draft) => {
      if (actor.role === 'dispatcher' && !canSee(actor, draft.call)) throw forbidden(T.otherDispatchersCall, 'not_your_call');
      draft.call.notes = [...draft.call.notes, { id: newId('nt'), by: actor.name, role: actor.role as 'dispatcher' | 'manager', text, at: nowIso() }];
    });
  }

  /**
   * POST /calls/:id/family-replies — an emergency contact answers the SOS ("Yoldayam"…).
   * Sent by the linked citizen themselves, or (the frontend's demo card) by the call's owner for one of their
   * accepted members. Stored under the owner's FamilyMember id, which is what the owner's app shows.
   */
  async function familyReply(actor: Actor, id: string, input: { memberId?: string | undefined; reply: string }) {
    const reply = cleanText(input.reply);
    const owner = await db.call.findUnique({ where: { id }, select: { userId: true } });
    if (!owner) throw notFound(T.callNotFound, 'call_not_found');
    const member =
      owner.userId === actor.id
        ? await db.familyMember.findFirst({ where: { id: input.memberId ?? '', ownerId: actor.id, status: 'accepted' } })
        : owner.userId
          ? await db.familyMember.findFirst({ where: { ownerId: owner.userId, linkedUserId: actor.id, status: 'accepted' } })
          : null;
    if (!member || !FAMILY_REPLIES.includes(reply)) throw badRequest(T.replyFailed, 'reply_failed');

    const call = await change(id, actor.name, (draft) => {
      const current = draft.call;
      if (current.status === 'closed' || current.forOther || current.userId !== member.ownerId) throw badRequest(T.replyFailed, 'reply_failed');
      current.familyReplies = [...current.familyReplies.filter((item) => item.memberId !== member.id), { memberId: member.id, name: member.name, reply, at: nowIso() }];
      draft.notifyCitizen('family', NOTE.familyReply.title, NOTE.familyReply.body, { name: member.name, reply });
    });
    return owner.userId === actor.id ? forCitizen(call) : forFamily(call);
  }

  /** POST /registry/lookup — the phone desk looks a patient up by FIN. */
  async function lookup(rawFin: string) {
    const fin = normalizeFin(rawFin);
    if (!isValidFin(fin)) throw badRequest(T.finLength, 'invalid_fin');
    const person = await db.registryPerson.findUnique({ where: { fin } });
    if (!person) throw notFound(T.registryNotFound, 'registry_not_found');
    return {
      fin,
      name: person.firstName,
      surname: person.lastName,
      patronymic: person.patronymic,
      birthDate: person.birthDate,
      age: ageFrom(person.birthDate),
      gender: person.gender,
      address: person.address,
    };
  }

  return { listForStaff, listForCrew, listMine, createForCitizen, createFromPhone, accept, transfer, update, crewStep, cancel, message, addNote, familyReply, lookup };
}

/** The optional parts of an address, trimmed; only the ones that were sent. */
function pickAddress(input: Partial<Address>) {
  const out: Partial<Address> = {};
  for (const key of ['building', 'block', 'floor', 'apt', 'landmark'] as const) {
    if (input[key] !== undefined) out[key] = cleanText(input[key]);
  }
  return out;
}
