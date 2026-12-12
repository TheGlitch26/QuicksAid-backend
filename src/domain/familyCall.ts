// FamilyLink.call (API.md → "Yaxının çağırışı"): an emergency contact's view of the owner's SOS.
// No medical data. The patient's point only when the owner shares their location with this member.
import type { Db } from '../db/prisma.js';
import { Prisma, type Ambulance, type Call, type Hospital } from '../generated/prisma/client.js';
import { findService } from './reference.js';
import { livePosition, trackedOf } from './tracking.js';

/** A closed call stays on the family card this long, so they see how it ended. */
export const FAMILY_KEEP_MS = 60 * 60_000;

const TIMELINE = new Set(['created', 'accepted', 'on-way', 'arrived', 'hosp-request', 'hosp-selected', 'transporting', 'closed', 'cancelled']);
const AT_PATIENT = new Set(['arrived', 'hosp-request', 'hosp-selected', 'transporting']);

/** Only the citizen's own SOS reaches their family, and only for urgent services (FamilyStrip in the frontend). */
export const reachesFamily = (call: Pick<Call, 'userId' | 'source' | 'forOther' | 'provider' | 'service'>) =>
  Boolean(call.userId) && call.source === 'app' && call.forOther === null && Boolean(findService(call.provider, call.service)?.urgent);

export function toFamilyCall(call: Call, hospital: Hospital | null, unit: Ambulance | null, shareLocation: boolean, now = Date.now()) {
  const patient = shareLocation && call.lat !== null && call.lng !== null ? { lat: call.lat, lng: call.lng, label: call.location } : null;
  const toHospital = ['hosp-selected', 'transporting'].includes(call.status) || (call.status === 'closed' && call.outcome === 'hospitalized');
  const hospitalPoint = toHospital && hospital ? { short: hospital.short, lat: hospital.lat, lng: hospital.lng } : null;
  // No GPS yet: the crew drives by the real clock (domain/tracking.ts) — base → patient → hospital.
  // Only when the patient's point is shared: a moving crew would otherwise give the place away.
  let unitPoint: { lat: number; lng: number } | null = unit ? { lat: unit.lat, lng: unit.lng } : null;
  if (unit && patient && (call.status === 'on-way' || AT_PATIENT.has(call.status))) {
    unitPoint = livePosition({ lat: unit.lat, lng: unit.lng }, trackedOf(call), hospital ? { lat: hospital.lat, lng: hospital.lng } : null, now);
  }
  if (call.status === 'closed') unitPoint = hospitalPoint ? { lat: hospitalPoint.lat, lng: hospitalPoint.lng } : null;
  const events = (call.events as Array<{ type: string; at: string }>).filter((item) => TIMELINE.has(item.type)).map(({ type, at }) => ({ type, at }));
  return {
    id: call.id,
    symptom: call.symptom,
    status: call.status,
    outcome: call.outcome,
    cancelled: call.cancelled,
    ambulanceId: call.ambulanceId,
    hospital: hospitalPoint?.short ?? null,
    createdAt: call.createdAt.toISOString(),
    updatedAt: call.updatedAt.toISOString(),
    events,
    patient,
    unit: unitPoint,
    hospitalPoint,
  };
}
export type FamilyCall = ReturnType<typeof toFamilyCall>;

/** The owner's SOS their emergency contacts see now: open, or closed within FAMILY_KEEP_MS. */
export async function currentFamilyCall(db: Db, ownerId: string, shareLocation: boolean): Promise<FamilyCall | null> {
  const call = await db.call.findFirst({
    where: {
      userId: ownerId,
      source: 'app',
      forOther: { equals: Prisma.DbNull },
      OR: [{ status: { not: 'closed' } }, { updatedAt: { gt: new Date(Date.now() - FAMILY_KEEP_MS) } }],
    },
    orderBy: { createdAt: 'desc' },
  });
  if (!call || !reachesFamily(call)) return null;
  return familyView(db, call, shareLocation);
}

export async function familyView(db: Db, call: Call, shareLocation: boolean, now = Date.now()): Promise<FamilyCall> {
  const [hospital, unit] = await Promise.all([
    call.hospitalId ? db.hospital.findUnique({ where: { id: call.hospitalId } }) : null,
    call.ambulanceId ? db.ambulance.findUnique({ where: { id: call.ambulanceId } }) : null,
  ]);
  return toFamilyCall(call, hospital, unit, shareLocation, now);
}
