// Database rows → CONTRACT.md shapes: Hospital, Ambulance, Pharmacy, Reason.
import type { Ambulance, Hospital, Pharmacy, Reason } from '../generated/prisma/client.js';
import { distanceKm, etaMinutes, type LatLng } from './geo.js';
import type { ActiveCall } from './units.js';

const away = (point: LatLng, origin: LatLng) => {
  const distance = distanceKm(origin, point);
  return { distance, eta: etaMinutes(distance) };
};

export function toHospital(row: Hospital, origin: LatLng) {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    short: row.short,
    address: row.address,
    ...away(row, origin),
    emergency: row.emergency,
    freeBeds: row.freeBeds,
    active: row.active,
    lat: row.lat,
    lng: row.lng,
  };
}

/** `activeCall` is added only for staff (undefined → field left out, as for citizens). */
export function toAmbulance(row: Ambulance, activeCall?: ActiveCall | null) {
  return {
    id: row.id,
    provider: row.provider,
    service: row.service,
    type: row.type,
    crew: row.crew,
    phone: row.phone,
    status: row.status,
    lat: row.lat,
    lng: row.lng,
    ...(activeCall !== undefined ? { activeCall } : {}),
  };
}

export function toPharmacy(row: Pharmacy, origin: LatLng) {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    ...away(row, origin),
    hours: row.opensAt && row.closesAt ? { open: row.opensAt, close: row.closesAt } : null,
    lat: row.lat,
    lng: row.lng,
  };
}

export function toReason(row: Reason) {
  return {
    id: row.id,
    label: row.label,
    icon: row.icon,
    priority: row.priority,
    redFlag: row.redFlag,
    active: row.active,
    builtIn: row.builtIn,
    citizen: row.citizen,
    updatedAt: row.updatedAt?.toISOString() ?? null,
    updatedBy: row.updatedByName,
  };
}

export const byDistance = <T extends { distance: number }>(a: T, b: T) => a.distance - b.distance;
