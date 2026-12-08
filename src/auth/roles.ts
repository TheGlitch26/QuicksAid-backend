// Roles from the contract (CONTRACT.md → Enum: Role).
export const ROLES = ['user', 'dispatcher', 'manager', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const STAFF_ROLES: readonly Role[] = ['dispatcher', 'manager', 'admin'];
export const isStaff = (role: Role) => STAFF_ROLES.includes(role);
