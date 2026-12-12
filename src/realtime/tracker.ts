// Keeps the map in step with the real clock (domain/tracking.ts).
//
// Every tick, for each crew on the road (on the way, or taking the patient to hospital):
//   - `calls`:  on the way, the `eta` counts down; when the minute changes the row is updated and the full call goes
//               out (the citizen's big ETA badge, the dispatcher's list, the crew tablet);
//   - `units`:  the crew's current position (unit.updated);
//   - `family`: the owner's emergency contacts get the link again with the crew's new point, so the crew moves on
//               their map (only contacts the owner shares the location with; no notification).
// GET /ambulances and GET /family/links compute the same positions, so a page that loads later agrees with this.
import type { Db } from '../db/prisma.js';
import { familyView, reachesFamily } from '../domain/familyCall.js';
import { toAmbulance } from '../domain/resources.js';
import { liveEta, livePosition, trackedOf } from '../domain/tracking.js';
import { activeCallsByUnit } from '../domain/units.js';
import { toCall } from '../modules/calls/model.js';
import { toFamilyLink } from '../modules/family/service.js';
import type { EventBus } from './bus.js';

/** Statuses in which a crew is driving. */
const MOVING = ['on-way', 'transporting'];

export interface Tracker {
  /** One pass (tests call it directly with their own clock). Returns the ids of the calls whose ETA changed. */
  tick(now?: number): Promise<string[]>;
  start(): void;
  stop(): void;
}

interface Logger {
  error(object: unknown, message?: string): void;
}

export function createTracker(db: Db, events: EventBus, { intervalMs, log }: { intervalMs: number; log?: Logger }): Tracker {
  let timer: NodeJS.Timeout | null = null;
  let running = false;

  async function tick(now = Date.now()): Promise<string[]> {
    const calls = await db.call.findMany({ where: { status: { in: MOVING }, ambulanceId: { not: null } }, orderBy: { createdAt: 'asc' } });
    if (calls.length === 0) return [];
    const unitIds = [...new Set(calls.map((row) => row.ambulanceId!))];
    const hospitalIds = [...new Set(calls.map((row) => row.hospitalId).filter((id): id is string => Boolean(id)))];
    const [units, hospitals, busy] = await Promise.all([
      db.ambulance.findMany({ where: { id: { in: unitIds } } }),
      db.hospital.findMany({ where: { id: { in: hospitalIds } } }),
      activeCallsByUnit(db),
    ]);
    const unitById = new Map(units.map((row) => [row.id, row]));
    const hospitalById = new Map(hospitals.map((row) => [row.id, row]));
    const changed: string[] = [];

    for (const row of calls) {
      const unit = unitById.get(row.ambulanceId!);
      if (!unit) continue;
      const hospital = row.hospitalId ? (hospitalById.get(row.hospitalId) ?? null) : null;

      // ETA countdown. Only the minute is stored, so a call is written about once a minute at most.
      // Written only if the call has not moved on meanwhile (a dispatcher or the tablet wins over the clock);
      // `version` is left alone so their in-flight change() does not have to retry because of the clock.
      if (row.status === 'on-way') {
        const eta = liveEta(trackedOf(row), unit, now);
        if (eta !== row.eta) {
          const saved = await db.call.updateMany({ where: { id: row.id, status: 'on-way', version: row.version }, data: { eta } });
          if (saved.count === 1) {
            changed.push(row.id);
            events.publish({ channel: 'calls', type: 'call.upserted', call: { ...toCall(row), eta } });
          }
        }
      }

      // Two calls on one crew: activeCallsByUnit picks the newest, only that one moves the crew.
      if (busy.get(unit.id)?.id !== row.id) continue;
      const position = livePosition({ lat: unit.lat, lng: unit.lng }, trackedOf(row), hospital ? { lat: hospital.lat, lng: hospital.lng } : null, now);
      events.publish({ channel: 'units', type: 'unit.updated', ambulance: toAmbulance({ ...unit, ...position }, busy.get(unit.id) ?? null) });

      if (reachesFamily(row)) {
        const members = await db.familyMember.findMany({
          where: { ownerId: row.userId!, status: 'accepted', linkedUserId: { not: null }, shareLocation: true },
          include: { owner: { select: { name: true } } },
        });
        for (const member of members) {
          const view = await familyView(db, row, member.shareLocation, now);
          events.publish({ channel: 'family', type: 'link.updated', link: toFamilyLink(member, view), userIds: [member.linkedUserId!] });
        }
      }
    }
    return changed;
  }

  return {
    tick,
    start() {
      if (timer || intervalMs <= 0) return;
      timer = setInterval(() => {
        if (running) return; // a slow database: skip a beat instead of piling up passes
        running = true;
        tick()
          .catch((error: unknown) => log?.error({ err: error }, 'tracker tick failed'))
          .finally(() => {
            running = false;
          });
      }, intervalMs);
      timer.unref();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
