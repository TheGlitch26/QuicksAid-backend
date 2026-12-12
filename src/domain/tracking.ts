// Where a crew is and how far away it is, computed from the real clock.
//
// There is no GPS feed yet, so a crew drives in a straight line at the speed the ETA rule assumes (geo.ts → etaMinutes):
//   on-way        base → incident, starting when the crew set off (the latest "on-way" or "assigned" event)
//   arrived …     at the incident
//   transporting  incident → hospital, starting at the "transporting" event (at the incident if no hospital is known)
//   otherwise     at its base (Ambulance.lat/lng)
// Nothing is stored: the same inputs and the same clock always give the same answer, so a page reload, the
// tracker (realtime/tracker.ts) and GET /ambulances agree with each other.
import { distanceKm, etaMinutes, type LatLng } from './geo.js';

export interface TrackedCall {
  status: string;
  lat: number | null;
  lng: number | null;
  hospitalId: string | null;
  events: ReadonlyArray<{ type: string; at: string }>;
}

export interface Leg {
  from: LatLng;
  to: LatLng;
  /** When the crew set off (ms since epoch). */
  startAt: number;
  /** Planned drive time, the same number the dispatcher saw as ETA when the crew was sent. */
  minutes: number;
}

/** Statuses in which the crew is with the patient when it is not driving a known leg. */
const WITH_PATIENT = ['arrived', 'hosp-request', 'hosp-selected', 'transporting'];

/** A database row (events as JSON) → the shape the tracking functions read. */
export function trackedOf(row: { status: string; lat: number | null; lng: number | null; hospitalId: string | null; events: unknown }): TrackedCall {
  const events = Array.isArray(row.events) ? (row.events as TrackedCall['events']) : [];
  return { status: row.status, lat: row.lat, lng: row.lng, hospitalId: row.hospitalId, events };
}

const pointOf = (call: Pick<TrackedCall, 'lat' | 'lng'>): LatLng | null =>
  call.lat !== null && call.lng !== null ? { lat: call.lat, lng: call.lng } : null;

/** The time of the latest event of one of these types, or null. */
function lastEventAt(call: TrackedCall, types: readonly string[]): number | null {
  for (let index = call.events.length - 1; index >= 0; index -= 1) {
    const event = call.events[index]!;
    if (types.includes(event.type)) {
      const at = Date.parse(event.at);
      return Number.isFinite(at) ? at : null;
    }
  }
  return null;
}

/** The stretch the crew is driving right now, or null when it is not moving. */
export function legOf(call: TrackedCall, base: LatLng, hospital: LatLng | null): Leg | null {
  const incident = pointOf(call);
  if (!incident) return null;
  if (call.status === 'on-way') {
    // A crew swapped while on the way sets off again from its own base at the "assigned" event.
    const startAt = lastEventAt(call, ['on-way', 'assigned']);
    return startAt === null ? null : { from: base, to: incident, startAt, minutes: etaMinutes(distanceKm(base, incident)) };
  }
  if (call.status === 'transporting' && hospital) {
    const startAt = lastEventAt(call, ['transporting']);
    return startAt === null ? null : { from: incident, to: hospital, startAt, minutes: etaMinutes(distanceKm(incident, hospital)) };
  }
  return null;
}

/** 0 at the start of the leg, 1 at its end (it stays at 1 if the crew has not reported the arrival yet). */
export function progressOf(leg: Leg, now: number): number {
  const elapsed = (now - leg.startAt) / 60_000;
  return Math.min(1, Math.max(0, elapsed / leg.minutes));
}

const lerp = (a: LatLng, b: LatLng, t: number): LatLng => ({
  lat: Number((a.lat + (b.lat - a.lat) * t).toFixed(5)),
  lng: Number((a.lng + (b.lng - a.lng) * t).toFixed(5)),
});

/** Where the crew is now. `call` is its active call (null when it is free). */
export function livePosition(base: LatLng, call: TrackedCall | null, hospital: LatLng | null, now: number): LatLng {
  if (!call) return base;
  const leg = legOf(call, base, hospital);
  if (leg) return lerp(leg.from, leg.to, progressOf(leg, now));
  // At the incident, or taking the patient away with no hospital point known yet.
  if (WITH_PATIENT.includes(call.status)) return pointOf(call) ?? base;
  return base;
}

/**
 * Minutes until the crew reaches the incident (the `eta` field). Before the crew sets off, the whole drive.
 * On the way, the remaining part, never below 1 (0 shows as "—" in the app and the crew has not reported "arrived").
 * After the arrival, null (callStatus: the ETA is shown only up to "on-way").
 */
export function liveEta(call: TrackedCall, base: LatLng | null, now: number): number | null {
  const incident = pointOf(call);
  if (!base || !incident) return null;
  if (call.status === 'pending' || call.status === 'accepted') return etaMinutes(distanceKm(base, incident));
  if (call.status !== 'on-way') return null;
  const leg = legOf(call, base, null);
  if (!leg) return etaMinutes(distanceKm(base, incident));
  return Math.max(1, Math.ceil(leg.minutes * (1 - progressOf(leg, now))));
}
