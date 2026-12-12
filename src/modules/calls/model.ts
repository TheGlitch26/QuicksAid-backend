// A call as the contract sends it (CONTRACT.md → SosCall) and the database row it is stored in.
// The service works on this plain object (like the mock), then writes it back in one go (store.ts).
import { Prisma } from '../../generated/prisma/client.js';
import type { Call as CallRow } from '../../generated/prisma/client.js';
import { toXY } from '../../domain/geo.js';

export type { CallRow };

export interface Address {
  districtId: string | null;
  street: string;
  building?: string;
  block?: string;
  floor?: string;
  apt?: string;
  landmark?: string;
}
export interface Voice {
  url: string | null;
  seconds: number;
}
export interface CallEvent {
  id: string;
  type: string;
  at: string;
  actor: string;
  text: string;
  params: Record<string, unknown> | null;
}
export interface CallMessage {
  id: string;
  from: 'user' | 'dispatcher';
  text: string;
  voice: Voice | null;
  at: string;
}
export interface CallNote {
  id: string;
  by: string;
  role: 'dispatcher' | 'manager';
  text: string;
  at: string;
}
export interface FamilyReply {
  memberId: string;
  name: string;
  reply: string;
  at: string;
}
export interface MedicalShare {
  blood: string;
  allergies: string;
  conditions: string;
  notes: string;
  permanentMedications: string;
  records: Array<{ title: string; date: string; doctor: string; hospital: string }>;
}

export interface CallData {
  id: string;
  protocol: string;
  source: 'app' | 'phone';
  status: string;
  outcome: string | null;
  cancelled: boolean;
  createdAt: string;
  userId: string | null;
  dispatcherId: string | null;
  dispatcherName: string | null;
  name: string;
  age: number | null;
  gender: 'male' | 'female' | null;
  birthDate: string | null;
  fin: string | null;
  photo: string | null;
  phone: string;
  callerName: string | null;
  callerPhone: string | null;
  callerExtra: string | null;
  forOther: { relation: string; addressNote: string | null } | null;
  symptomId: string;
  symptom: string;
  /** The level: true is Qırmızı (red), false is Sadə (the dispatcher's latest decision). */
  redFlag: boolean;
  /** What the triage suggested (never changes). */
  suggestedRedFlag: boolean;
  levelConfirmed: boolean;
  triageFlags: string[];
  reason: string;
  summary: string;
  condition: string;
  location: string;
  lat: number | null;
  lng: number | null;
  /** Demo-map position derived from lat/lng (geo.ts → toXY). Output only: set by toCall, never stored. */
  x?: number | null;
  y?: number | null;
  address: Address | null;
  provider: 'government' | 'private';
  service: 'ambulance' | 'moto' | 'air' | 'disaster' | 'doctor' | 'transport';
  doctor: { patientType: string; specialty: string } | null;
  hospitalId: string | null;
  ambulanceId: string | null;
  eta: number | null;
  waitingCrew: { at: string; by: string } | null;
  refusal: { byName: string; byPhone: string; note: string; at: string; dispatcher: string } | null;
  manualClose: { reason: string; by: string; at: string } | null;
  duplicate: boolean;
  note: string;
  voice: Voice | null;
  medical: MedicalShare | null;
  events: CallEvent[];
  messages: CallMessage[];
  notes: CallNote[];
  familyReplies: FamilyReply[];
}

const json = <T>(value: Prisma.JsonValue | null): T => value as unknown as T;

export function toCall(row: CallRow): CallData {
  return {
    id: row.id,
    protocol: row.protocol,
    source: row.source,
    status: row.status,
    outcome: row.outcome,
    cancelled: row.cancelled,
    createdAt: row.createdAt.toISOString(),
    userId: row.userId,
    dispatcherId: row.dispatcherId,
    dispatcherName: row.dispatcherName,
    name: row.name,
    age: row.age,
    gender: row.gender,
    birthDate: row.birthDate,
    fin: row.fin,
    photo: row.photo,
    phone: row.phone,
    callerName: row.callerName,
    callerPhone: row.callerPhone,
    callerExtra: row.callerExtra,
    forOther: json(row.forOther),
    symptomId: row.symptomId,
    symptom: row.symptom,
    redFlag: row.redFlag,
    suggestedRedFlag: row.suggestedRedFlag,
    levelConfirmed: row.levelConfirmed,
    triageFlags: row.triageFlags,
    reason: row.reason,
    summary: row.summary,
    condition: row.condition,
    location: row.location,
    lat: row.lat,
    lng: row.lng,
    ...toXY(row),
    address: json(row.address),
    provider: row.provider,
    service: row.service,
    doctor: json(row.doctor),
    hospitalId: row.hospitalId,
    ambulanceId: row.ambulanceId,
    eta: row.eta,
    waitingCrew: json(row.waitingCrew),
    refusal: json(row.refusal),
    manualClose: json(row.manualClose),
    duplicate: row.duplicate,
    note: row.note,
    voice: json(row.voice),
    medical: json(row.medical),
    events: json(row.events),
    messages: json(row.messages),
    notes: json(row.notes),
    familyReplies: json(row.familyReplies),
  };
}

/** Nullable JSON columns need Prisma.DbNull to store SQL NULL. */
const nullable = (value: unknown) => (value === null || value === undefined ? Prisma.DbNull : (value as Prisma.InputJsonValue));
const list = (value: unknown[]) => value as Prisma.InputJsonValue;

/** Every column of the call (id, protocol and createdAt included: used for create and update alike). */
export function toRow(call: CallData) {
  return {
    id: call.id,
    protocol: call.protocol,
    source: call.source,
    status: call.status,
    outcome: call.outcome,
    cancelled: call.cancelled,
    createdAt: new Date(call.createdAt),
    userId: call.userId,
    dispatcherId: call.dispatcherId,
    dispatcherName: call.dispatcherName,
    name: call.name,
    age: call.age,
    gender: call.gender,
    birthDate: call.birthDate,
    fin: call.fin,
    photo: call.photo,
    phone: call.phone,
    callerName: call.callerName,
    callerPhone: call.callerPhone,
    callerExtra: call.callerExtra,
    forOther: nullable(call.forOther),
    symptomId: call.symptomId,
    symptom: call.symptom,
    redFlag: call.redFlag,
    suggestedRedFlag: call.suggestedRedFlag,
    levelConfirmed: call.levelConfirmed,
    triageFlags: call.triageFlags,
    reason: call.reason,
    summary: call.summary,
    condition: call.condition,
    location: call.location,
    lat: call.lat,
    lng: call.lng,
    address: nullable(call.address),
    provider: call.provider,
    service: call.service,
    doctor: nullable(call.doctor),
    hospitalId: call.hospitalId,
    ambulanceId: call.ambulanceId,
    eta: call.eta,
    waitingCrew: nullable(call.waitingCrew),
    refusal: nullable(call.refusal),
    manualClose: nullable(call.manualClose),
    duplicate: call.duplicate,
    note: call.note,
    voice: nullable(call.voice),
    medical: nullable(call.medical),
    events: list(call.events),
    messages: list(call.messages),
    notes: list(call.notes),
    familyReplies: list(call.familyReplies),
  } satisfies Prisma.CallUncheckedCreateInput;
}

/** What a citizen may see of a call: never the staff's internal notes. */
export const forCitizen = (call: CallData): CallData => ({ ...call, notes: [] });

/** What a family member who answers an SOS gets back: no medical data, photo, chat or notes. */
export const forFamily = (call: CallData): CallData => ({ ...call, medical: null, photo: null, messages: [], notes: [], fin: null });

export const pointOf = (call: { lat: number | null; lng: number | null }) =>
  call.lat !== null && call.lng !== null ? { lat: call.lat, lng: call.lng } : null;

/** Protocol numbers: "26" + 7 digits. Seeded calls use 70301…; new ones continue after this. */
export const PROTOCOL_START = 70417;
export const protocolOf = (value: number) => `26${String(value).padStart(7, '0')}`;
