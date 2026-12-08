// Admin → hospitals and crews (API.md → "Admin"). Every change goes to the audit log; crew changes are
// also published on the `units` channel so dispatcher maps update.
import type { AppContext } from '../../context.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { DEFAULT_ORIGIN, toLatLng } from '../../domain/geo.js';
import { EMERGENCY_LABELS, findService } from '../../domain/reference.js';
import { toAmbulance, toHospital } from '../../domain/resources.js';
import { activeCallsByUnit } from '../../domain/units.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { AUDIT, T } from '../../lib/texts.js';
import { recordAudit } from '../audit/service.js';
import type { Actor } from './staff.service.js';

const UNIT_CODE = /^[A-Z0-9]{1,6}-?[A-Z0-9]{1,6}$/;

export function createResourceAdminService({ db, events }: AppContext) {
  async function updateHospital(actor: Actor, id: string, patch: { emergency?: 'open' | 'limited' | 'closed' | undefined; active?: boolean | undefined; freeBeds?: number | null | undefined }) {
    const hospital = await db.hospital.findUnique({ where: { id } });
    if (!hospital) throw notFound(T.hospitalNotFound, 'hospital_not_found');

    const data: Prisma.HospitalUpdateInput = {};
    const audit: Array<{ action: string; target: string }> = [];
    if (patch.active !== undefined && patch.active !== hospital.active) {
      data.active = patch.active;
      audit.push({ action: patch.active ? AUDIT.hospitalActivated : AUDIT.hospitalDeactivated, target: hospital.short });
    }
    if (patch.emergency !== undefined && patch.emergency !== hospital.emergency) {
      data.emergency = patch.emergency;
      audit.push({ action: AUDIT.emergencyChanged, target: `${hospital.short}: ${EMERGENCY_LABELS[patch.emergency]}` });
    }
    if (patch.freeBeds != null) {
      const beds = Math.max(0, Math.min(999, Math.round(patch.freeBeds)));
      if (beds !== hospital.freeBeds) {
        data.freeBeds = beds;
        audit.push({ action: AUDIT.bedsChanged, target: `${hospital.short}: ${beds}` });
      }
    }

    const row = await db.$transaction(async (tx) => {
      const updated = await tx.hospital.update({ where: { id }, data });
      for (const entry of audit) await recordAudit(tx, { actor, ...entry });
      return updated;
    });
    return toHospital(row, DEFAULT_ORIGIN);
  }

  async function publishUnit(id: string) {
    const row = await db.ambulance.findUnique({ where: { id } });
    if (!row) return;
    const busy = await activeCallsByUnit(db);
    events.publish({ channel: 'units', type: 'unit.updated', ambulance: toAmbulance(row, busy.get(id) ?? null) });
  }

  async function addAmbulance(actor: Actor, input: { id: string; provider: 'government' | 'private'; service: string; type: string; crew: string }) {
    const code = input.id.trim().toUpperCase();
    if (!UNIT_CODE.test(code)) throw badRequest(T.invalidAmbulanceCode, 'invalid_code');
    const service = findService(input.provider, input.service);
    if (!service) throw badRequest(T.invalidService, 'invalid_service');
    const type = input.type.trim();
    const crew = input.crew.trim();
    if (!type || !crew) throw badRequest(T.unitDetailsRequired, 'details_required');
    if (await db.ambulance.findUnique({ where: { id: code }, select: { id: true } })) throw conflict(T.ambulanceExists, 'ambulance_exists');

    // A new crew starts somewhere inside the service area (as in the mock) until its GPS reports in.
    const start = toLatLng({ x: 20 + Math.round(Math.random() * 60), y: 20 + Math.round(Math.random() * 60) });
    const row = await db.$transaction(async (tx) => {
      const created = await tx.ambulance.create({ data: { id: code, provider: input.provider, service: service.id, type, crew, status: 'available', ...start } });
      await recordAudit(tx, { actor, action: AUDIT.unitAdded, target: code });
      return created;
    });
    await publishUnit(code);
    return toAmbulance(row);
  }

  async function updateAmbulance(actor: Actor, id: string, status: 'available' | 'service') {
    const unit = await db.ambulance.findUnique({ where: { id } });
    if (!unit) throw notFound(T.ambulanceNotFound, 'ambulance_not_found');
    if (unit.status === status) return toAmbulance(unit);
    const row = await db.$transaction(async (tx) => {
      const updated = await tx.ambulance.update({ where: { id }, data: { status } });
      await recordAudit(tx, { actor, action: status === 'service' ? AUDIT.unitToService : AUDIT.unitBackInService, target: id });
      return updated;
    });
    await publishUnit(id);
    return toAmbulance(row);
  }

  return { updateHospital, addAmbulance, updateAmbulance };
}
