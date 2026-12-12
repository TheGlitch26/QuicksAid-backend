// Real-clock tracking (domain/tracking.ts) and who receives which real-time message (realtime/ws.ts). No database.
import { describe, expect, it } from 'vitest';
import { toFamilyCall } from '../src/domain/familyCall.js';
import { distanceKm, etaMinutes, toLatLng, toXY } from '../src/domain/geo.js';
import { legOf, liveEta, livePosition, type TrackedCall } from '../src/domain/tracking.js';
import type { Ambulance, Call, Hospital } from '../src/generated/prisma/client.js';
import { deliver } from '../src/realtime/ws.js';

const base = { lat: 40.4, lng: 49.85 };
const incident = { lat: 40.36, lng: 49.9 };
const hospital = { lat: 40.38, lng: 49.92 };
const T0 = Date.parse('2026-12-12T10:00:00.000Z');
const minutes = (n: number) => T0 + n * 60_000;
const total = etaMinutes(distanceKm(base, incident));

const call = (status: string, events: Array<{ type: string; at: number }>): TrackedCall => ({
  status,
  ...incident,
  hospitalId: 'gov-1',
  events: events.map((item) => ({ type: item.type, at: new Date(item.at).toISOString() })),
});

describe('tracking', () => {
  it('counts the ETA down from the moment the crew set off', () => {
    const onWay = call('on-way', [{ type: 'on-way', at: T0 }]);
    expect(liveEta(onWay, base, T0)).toBe(total);
    expect(liveEta(onWay, base, minutes(total / 2))).toBe(Math.ceil(total / 2));
    // Late crew: never 0 ("—") until it reports the arrival.
    expect(liveEta(onWay, base, minutes(total + 10))).toBe(1);
  });

  it('keeps the whole drive before the crew leaves, and no ETA after the arrival', () => {
    expect(liveEta(call('accepted', []), base, minutes(30))).toBe(total);
    expect(liveEta(call('arrived', [{ type: 'on-way', at: T0 }]), base, minutes(1))).toBeNull();
  });

  it('restarts the drive when another crew is assigned on the way', () => {
    const swapped = call('on-way', [
      { type: 'on-way', at: T0 },
      { type: 'assigned', at: minutes(5) },
    ]);
    expect(legOf(swapped, base, null)?.startAt).toBe(minutes(5));
    expect(liveEta(swapped, base, minutes(5))).toBe(total);
  });

  it('moves the crew base → incident → hospital', () => {
    const onWay = call('on-way', [{ type: 'on-way', at: T0 }]);
    expect(livePosition(base, onWay, hospital, T0)).toEqual(base);
    const half = livePosition(base, onWay, hospital, minutes(total / 2));
    expect(half.lat).toBeCloseTo((base.lat + incident.lat) / 2, 4);
    expect(half.lng).toBeCloseTo((base.lng + incident.lng) / 2, 4);
    expect(livePosition(base, onWay, hospital, minutes(total + 1))).toEqual(incident);

    expect(livePosition(base, call('hosp-request', []), hospital, T0)).toEqual(incident);
    const transporting = call('transporting', [{ type: 'transporting', at: T0 }]);
    expect(livePosition(base, transporting, hospital, minutes(60))).toEqual(hospital);
    expect(livePosition(base, null, hospital, T0)).toEqual(base);
  });
});

describe('map coordinates', () => {
  it('gives calls the same x/y as the frontend demo map (inverse of toLatLng)', () => {
    expect(toXY(toLatLng({ x: 46, y: 60 }))).toEqual({ x: 46, y: 60 });
    expect(toXY(toLatLng({ x: 12.5, y: 87.3 }))).toEqual({ x: 12.5, y: 87.3 });
    expect(toXY({ lat: null, lng: null })).toEqual({ x: null, y: null });
  });
});

describe('family map', () => {
  const unit = { id: 'TTY-07', ...base } as unknown as Ambulance;
  const gov = { id: 'gov-1', short: 'Respublika', ...hospital } as unknown as Hospital;
  const row = (status: string, events: Array<{ type: string; at: number }>) =>
    ({
      id: 'sos-1', symptom: 'Sinə ağrısı', status, outcome: null, cancelled: false, ambulanceId: 'TTY-07', hospitalId: 'gov-1',
      location: 'Ev', ...incident, createdAt: new Date(T0), updatedAt: new Date(T0),
      events: events.map((item) => ({ type: item.type, at: new Date(item.at).toISOString() })),
    }) as unknown as Call;

  it('moves the crew towards the patient by the clock when the location is shared', () => {
    const view = toFamilyCall(row('on-way', [{ type: 'on-way', at: T0 }]), gov, unit, true, minutes(total / 2));
    expect(view.unit!.lat).toBeCloseTo((base.lat + incident.lat) / 2, 4);
    const transporting = toFamilyCall(row('transporting', [{ type: 'transporting', at: T0 }]), gov, unit, true, minutes(60));
    expect(transporting.unit).toEqual(hospital);
  });

  it('never gives the patient away through the crew when the location is not shared', () => {
    const view = toFamilyCall(row('on-way', [{ type: 'on-way', at: T0 }]), gov, unit, false, minutes(total / 2));
    expect(view.patient).toBeNull();
    expect(view.unit).toEqual(base);
  });
});

describe('real-time delivery', () => {
  const sos = {
    id: 'sos-1',
    userId: 'u-1',
    dispatcherId: 'd-1',
    source: 'app',
    status: 'on-way',
    ambulanceId: 'TTY-07',
    notes: [{ id: 'n1' }],
    events: [{ type: 'on-way' }],
  };
  const message = { channel: 'calls' as const, type: 'call.upserted', call: sos };
  const listener = (id: string, role: 'user' | 'dispatcher' | 'manager' | 'admin' | 'crew', extra: Partial<{ desk: 'app' | 'phone'; unitId: string }> = {}) => ({
    id,
    role,
    desk: extra.desk ?? null,
    unitId: extra.unitId ?? null,
  });

  it('sends calls only to the people who may see them', () => {
    expect(deliver(listener('m-1', 'manager'), message)).not.toBeNull();
    expect(deliver(listener('d-1', 'dispatcher', { desk: 'app' }), message)).not.toBeNull();
    expect(deliver(listener('d-2', 'dispatcher', { desk: 'app' }), message)).toBeNull();
    expect(deliver(listener('c-1', 'crew', { unitId: 'TTY-07' }), message)).not.toBeNull();
    expect(deliver(listener('c-2', 'crew', { unitId: 'TTY-03' }), message)).toBeNull();
    expect(deliver(listener('a-1', 'admin'), message)).toBeNull();
    expect(deliver(listener('u-2', 'user'), message)).toBeNull();
  });

  it('gives the citizen their call without the dispatcher notes', () => {
    const out = deliver(listener('u-1', 'user'), message) as { call: { notes: unknown[] } };
    expect(out.call.notes).toEqual([]);
  });

  it('tells the other dispatchers of the desk when a waiting call is taken', () => {
    const taken = { ...message, call: { ...sos, status: 'accepted', events: [{ type: 'accepted' }] } };
    expect(deliver(listener('d-2', 'dispatcher', { desk: 'app' }), taken)).not.toBeNull();
    expect(deliver(listener('d-3', 'dispatcher', { desk: 'phone' }), taken)).toBeNull();
  });

  it('sends personal messages only to userIds, without the list', () => {
    const note = { channel: 'notifications' as const, type: 'notification.created', notification: {}, userIds: ['u-1'] };
    expect(deliver(listener('u-1', 'user'), note)).toEqual({ channel: 'notifications', type: 'notification.created', notification: {} });
    expect(deliver(listener('u-2', 'user'), note)).toBeNull();
  });

  it('sends crew positions to everyone who works the calls, not to citizens', () => {
    const unit = { channel: 'units' as const, type: 'unit.updated', ambulance: {} };
    expect(deliver(listener('d-1', 'dispatcher', { desk: 'app' }), unit)).not.toBeNull();
    expect(deliver(listener('u-1', 'user'), unit)).toBeNull();
  });
});
