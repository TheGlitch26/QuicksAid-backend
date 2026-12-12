// Coordinates and distances (WGS84), ported from frontend/src/core/utils/geo.js.

export interface LatLng {
  lat: number;
  lng: number;
}

/** The demo service area: part of Baku, about 11 × 11 km. The mock's x/y percentages map onto it. */
export const BOUNDS = { north: 40.425, south: 40.326, west: 49.8, east: 49.93 };

const EARTH_KM = 6371;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Mock x/y (0–100 % of the demo map) → lat/lng. Only used to port the mock's seed data. */
export function toLatLng({ x, y }: { x: number; y: number }): LatLng {
  return {
    lat: Number((BOUNDS.north - (y / 100) * (BOUNDS.north - BOUNDS.south)).toFixed(5)),
    lng: Number((BOUNDS.west + (x / 100) * (BOUNDS.east - BOUNDS.west)).toFixed(5)),
  };
}

/**
 * lat/lng → the demo map's x/y (0–100 %), the inverse of toLatLng, one decimal (frontend utils/geo.js → toXY).
 * Only for calls: the dispatcher's case panel shows its mini map only when `call.x` is set (CasePanel.jsx),
 * so the server sends x/y next to lat/lng, as the mock does. Never stored.
 */
export function toXY(point: { lat: number | null; lng: number | null }): { x: number | null; y: number | null } {
  if (point.lat === null || point.lng === null) return { x: null, y: null };
  return {
    x: Math.round(((point.lng - BOUNDS.west) / (BOUNDS.east - BOUNDS.west)) * 1000) / 10,
    y: Math.round(((BOUNDS.north - point.lat) / (BOUNDS.north - BOUNDS.south)) * 1000) / 10,
  };
}

/** Great-circle distance in km, one decimal (same as the frontend). */
export function distanceKm(a: LatLng, b: LatLng): number {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return Number((2 * EARTH_KM * Math.asin(Math.sqrt(h))).toFixed(1));
}

/** Rough drive time in minutes for a distance (same rule as the frontend: 2.4 min/km, at least 3). */
export const etaMinutes = (km: number) => Math.max(3, Math.round(km * 2.4));

/**
 * Where distances are measured from when the client does not send its location.
 * The frontend does not send one yet (GET /hospitals has no parameters), so this is the mock's
 * demo user position. Clients may pass ?lat=&lng= to get real distances.
 */
export const DEFAULT_ORIGIN: LatLng = toLatLng({ x: 46, y: 60 });

/** Inside the service area (with a small margin)? Used to reject far-away call locations. */
export function inServiceArea({ lat, lng }: LatLng, marginDeg = 0.05): boolean {
  return lat <= BOUNDS.north + marginDeg && lat >= BOUNDS.south - marginDeg && lng >= BOUNDS.west - marginDeg && lng <= BOUNDS.east + marginDeg;
}
