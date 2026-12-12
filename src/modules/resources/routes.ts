// Read-only resources for every signed-in role: hospitals, crews, pharmacies, address search (CONTRACT.md → Resurslar).
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { caller, guard } from '../../auth/plugin.js';
import { seesUnitWork } from '../../auth/roles.js';
import { DEFAULT_ORIGIN } from '../../domain/geo.js';
import { byDistance, toAmbulance, toHospital, toPharmacy } from '../../domain/resources.js';
import { activeCallsByUnit, liveUnitPositions } from '../../domain/units.js';
import { parse } from '../../lib/validate.js';

// Optional ?lat=&lng= — where distances are measured from. The frontend does not send it yet (DEFAULT_ORIGIN).
const OriginQuery = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});
const SearchQuery = z.object({ q: z.string().max(120).default('') });

export const resourceRoutes: FastifyPluginAsync = async (app) => {
  const { db, geocoder } = app.ctx;
  app.addHook('preHandler', guard('any'));

  const originOf = (query: unknown) => {
    const { lat, lng } = parse(OriginQuery, query);
    return lat !== undefined && lng !== undefined ? { lat, lng } : DEFAULT_ORIGIN;
  };

  // API.md: inactive hospitals only for the admin; sorted by distance.
  app.get('/hospitals', async (request) => {
    const origin = originOf(request.query);
    const rows = await db.hospital.findMany({ where: caller(request).role === 'admin' ? {} : { active: true } });
    return rows.map((row) => toHospital(row, origin)).sort(byDistance);
  });

  // Staff and crew tablets also get activeCall (busy / free, from every dispatcher's calls).
  // lat/lng is where the crew is now (domain/tracking.ts), not its base.
  app.get('/ambulances', async (request) => {
    const base = await db.ambulance.findMany({ orderBy: { id: 'asc' } });
    const positions = await liveUnitPositions(db, base);
    const rows = base.map((row) => ({ ...row, ...(positions.get(row.id) ?? {}) }));
    if (!seesUnitWork(caller(request).role)) return rows.map((row) => toAmbulance(row));
    const busy = await activeCallsByUnit(db);
    return rows.map((row) => toAmbulance(row, busy.get(row.id) ?? null));
  });

  app.get('/pharmacies', async (request) => {
    const origin = originOf(request.query);
    const rows = await db.pharmacy.findMany();
    return rows.map((row) => toPharmacy(row, origin)).sort(byDistance);
  });

  app.get('/geo/search', async (request) => geocoder.search(parse(SearchQuery, request.query).q));
};
