// Which crew is busy with which call (Ambulance.activeCall). API.md: computed from every dispatcher's calls;
// a crew counts as busy while its call is in a "crew busy" status (on the way … transporting).
import type { Db } from '../db/prisma.js';
import { CREW_BUSY } from './callStatus.js';
import type { LatLng } from './geo.js';
import { livePosition, trackedOf } from './tracking.js';

export interface ActiveCall {
  id: string;
  protocol: string;
  status: string;
}

export async function activeCallsByUnit(db: Pick<Db, 'call'>): Promise<Map<string, ActiveCall>> {
  const rows = await db.call.findMany({
    where: { status: { in: [...CREW_BUSY] }, ambulanceId: { not: null } },
    select: { id: true, protocol: true, status: true, ambulanceId: true },
    orderBy: { createdAt: 'asc' }, // the newest call wins if a crew was put on two
  });
  return new Map(rows.map((row) => [row.ambulanceId!, { id: row.id, protocol: row.protocol, status: row.status }]));
}

/**
 * Every crew's position right now (domain/tracking.ts): on the road between its base, the incident and the
 * hospital, by the real clock. Crews without an active call stay at their base.
 */
export async function liveUnitPositions(
  db: Pick<Db, 'call' | 'hospital'>,
  units: ReadonlyArray<{ id: string; lat: number; lng: number }>,
  now = Date.now(),
): Promise<Map<string, LatLng>> {
  const [rows, hospitals] = await Promise.all([
    db.call.findMany({
      where: { status: { in: [...CREW_BUSY] }, ambulanceId: { not: null } },
      select: { ambulanceId: true, status: true, lat: true, lng: true, hospitalId: true, events: true },
      orderBy: { createdAt: 'asc' }, // the newest call wins, as in activeCallsByUnit
    }),
    db.hospital.findMany({ select: { id: true, lat: true, lng: true } }),
  ]);
  const hospitalById = new Map(hospitals.map((row) => [row.id, { lat: row.lat, lng: row.lng }]));
  const callByUnit = new Map(rows.map((row) => [row.ambulanceId!, row]));
  const positions = new Map<string, LatLng>();
  for (const unit of units) {
    const call = callByUnit.get(unit.id);
    const tracked = call ? trackedOf(call) : null;
    const hospital = call?.hospitalId ? (hospitalById.get(call.hospitalId) ?? null) : null;
    positions.set(unit.id, livePosition({ lat: unit.lat, lng: unit.lng }, tracked, hospital, now));
  }
  return positions;
}
