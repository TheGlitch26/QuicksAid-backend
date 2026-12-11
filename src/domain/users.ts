// Database rows → the JSON shapes in CONTRACT.md (User, Staff). Password hashes never leave this file's inputs.
import type { Ambulance, User as UserRow } from '../generated/prisma/client.js';

/** CONTRACT.md → User (login response). Citizens carry only id, role, name, phone (same as the mock). */
export function toSessionUser(user: UserRow, unit?: Pick<Ambulance, 'id' | 'provider' | 'service'> | null) {
  if (user.role === 'user') {
    return { id: user.id, role: user.role, name: user.name, phone: user.phone };
  }
  // A crew tablet (API.md → "Ekipaj planşeti"): the vehicle's code is its name.
  if (user.role === 'crew') {
    return { id: user.id, role: user.role, unitId: user.unitId, name: user.name, phone: user.phone, provider: unit?.provider ?? null, service: unit?.service ?? null };
  }
  return {
    id: user.id,
    role: user.role,
    rank: user.role, // legacy field, always equal to role (CONTRACT.md)
    desk: user.desk ?? null,
    pendingDesk: user.pendingDesk ?? null,
    managerId: user.managerId ?? null,
    login: user.login,
    name: user.name,
    phone: user.phone,
    presence: user.presence ?? 'offline',
    mustChangePassword: user.mustChangePassword,
  };
}

/** CONTRACT.md → Staff (admin panel). */
export function toStaff(user: UserRow & { manager?: { name: string } | null }) {
  return {
    id: user.id,
    role: user.role,
    rank: user.role,
    login: user.login ?? '',
    name: user.name,
    phone: user.phone,
    status: user.status,
    presence: user.presence ?? 'offline',
    desk: user.desk ?? null,
    pendingDesk: user.pendingDesk ?? null,
    managerId: user.managerId ?? null,
    managerName: user.manager?.name ?? null,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
  };
}

/** "Səbinə Əhmədova (DSP-0124)" — how the mock names a staff member in the audit log. */
export const staffLabel = (user: { name: string; login: string | null }) => (user.login ? `${user.name} (${user.login})` : user.name);
