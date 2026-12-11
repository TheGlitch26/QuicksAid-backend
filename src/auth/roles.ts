// Roles from the contract (CONTRACT.md → Enum: Role).
export const ROLES = ['user', 'dispatcher', 'manager', 'admin', 'crew'] as const;
export type Role = (typeof ROLES)[number];

export const STAFF_ROLES: readonly Role[] = ['dispatcher', 'manager', 'admin'];
export const isStaff = (role: Role) => STAFF_ROLES.includes(role);
/** Everyone who works the calls (staff and crew tablets) sees which crews are busy. */
export const seesUnitWork = (role: Role) => role !== 'user';
