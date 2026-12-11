// Admin → staff accounts (API.md → "Admin"). Only admins create accounts; nobody is deleted, only blocked.
import type { AppContext } from '../../context.js';
import { Prisma } from '../../generated/prisma/client.js';
import { hashSecret, temporaryPassword } from '../../auth/password.js';
import { staffLabel, toStaff } from '../../domain/users.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';
import { formatPhone, normalizePhone } from '../../lib/phone.js';
import { AUDIT, T } from '../../lib/texts.js';
import { recordAudit } from '../audit/service.js';

const STAFF_ROLES = ['dispatcher', 'manager', 'admin'] as const;
const withManager = { manager: { select: { name: true } } } as const;
const ROLE_ORDER = { admin: 0, manager: 1, dispatcher: 2, user: 3, crew: 4 } as const;

export interface Actor {
  id: string;
  name: string;
}

export function createStaffService({ db, sessions }: AppContext) {
  async function findMember(id: string) {
    const member = await db.user.findUnique({ where: { id }, include: withManager });
    if (!member || member.role === 'user') throw notFound(T.staffNotFound, 'staff_not_found');
    return member;
  }

  async function checkManager(managerId: string | null | undefined) {
    if (!managerId) return null;
    const manager = await db.user.findUnique({ where: { id: managerId }, select: { id: true, role: true, name: true } });
    if (!manager || manager.role !== 'manager') throw badRequest(T.managerNotFound, 'manager_not_found');
    return manager;
  }

  function cleanPhone(phone: string) {
    const key = normalizePhone(phone);
    if (!key) throw badRequest(T.invalidPhone, 'invalid_phone');
    return formatPhone(key);
  }

  // Next free service ID: DSP-0101… (dispatchers start above 100, as in the mock), MDR-0001…
  async function nextLogin(prefix: 'DSP' | 'MDR') {
    const rows = await db.user.findMany({ where: { login: { startsWith: `${prefix}-` } }, select: { login: true } });
    const numbers = rows.map((row) => Number(row.login?.split('-')[1])).filter(Number.isFinite);
    const next = Math.max(prefix === 'DSP' ? 100 : 0, ...numbers) + 1;
    return `${prefix}-${String(next).padStart(4, '0')}`;
  }

  async function list() {
    const rows = await db.user.findMany({ where: { role: { in: [...STAFF_ROLES] } }, include: withManager });
    rows.sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || (a.login ?? '').localeCompare(b.login ?? ''));
    return rows.map(toStaff);
  }

  async function invite(actor: Actor, input: { name: string; phone: string; role: 'dispatcher' | 'manager'; managerId?: string | null | undefined }) {
    const name = input.name.trim();
    if (!name) throw badRequest(T.nameRequired, 'name_required');
    const phone = cleanPhone(input.phone);
    const isManager = input.role === 'manager';
    const manager = isManager ? null : await checkManager(input.managerId);
    const tempPassword = temporaryPassword();
    const passwordHash = await hashSecret(tempPassword);

    // Two admins inviting at the same moment could pick the same ID: retry on the unique constraint.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const login = await nextLogin(isManager ? 'MDR' : 'DSP');
      try {
        const member = await db.$transaction(async (tx) => {
          const created = await tx.user.create({
            data: {
              id: newId(isManager ? 'mgr' : 'd'),
              role: input.role,
              name,
              phone,
              passwordHash,
              status: 'invited',
              mustChangePassword: true,
              login,
              desk: isManager ? null : 'phone', // new dispatchers start on the calls desk; the manager changes it
              presence: 'offline',
              managerId: manager?.id ?? null,
            },
            include: withManager,
          });
          await recordAudit(tx, { actor, action: isManager ? AUDIT.managerInvited : AUDIT.dispatcherInvited, target: staffLabel(created) });
          return created;
        });
        return { member: toStaff(member), tempPassword };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') continue;
        throw error;
      }
    }
    throw conflict(T.requestFailed);
  }

  async function update(actor: Actor, id: string, patch: { name?: string | undefined; phone?: string | undefined; managerId?: string | null | undefined }) {
    const member = await findMember(id);
    const data: Prisma.UserUpdateInput = {};
    if (patch.name !== undefined) {
      const name = patch.name.trim();
      if (!name) throw badRequest(T.nameRequired, 'name_required');
      data.name = name;
    }
    if (patch.phone !== undefined) data.phone = cleanPhone(patch.phone);

    // The desk is the manager's job (PUT /team/:id/desk); the admin only moves a dispatcher to another team.
    let newManager: { name: string } | null | undefined;
    if (member.role === 'dispatcher' && patch.managerId !== undefined && patch.managerId !== member.managerId) {
      newManager = await checkManager(patch.managerId);
      data.manager = newManager ? { connect: { id: patch.managerId! } } : { disconnect: true };
    }

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.user.update({ where: { id }, data, include: withManager });
      if (newManager !== undefined) {
        await recordAudit(tx, { actor, action: AUDIT.teamChanged, target: `${member.name} → ${newManager?.name ?? '—'}` });
      }
      if (data.name !== undefined || data.phone !== undefined) {
        await recordAudit(tx, { actor, action: AUDIT.accountChanged, target: staffLabel(member) });
      }
      return row;
    });
    return toStaff(updated);
  }

  async function setStatus(actor: Actor, id: string, status: 'active' | 'blocked') {
    const member = await findMember(id);
    if (member.id === actor.id) throw conflict(T.cannotBlockSelf, 'self_block');
    // Unblocking someone who never set their own password puts them back to "invited".
    const next = status === 'blocked' ? 'blocked' : member.mustChangePassword ? 'invited' : 'active';

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id },
        data: { status: next, ...(next === 'blocked' ? { presence: 'offline' as const } : {}) },
        include: withManager,
      });
      await recordAudit(tx, { actor, action: next === 'blocked' ? AUDIT.accountBlocked : AUDIT.accountActivated, target: staffLabel(member) });
      return row;
    });
    if (next === 'blocked') await sessions.revokeAll(id);
    return toStaff(updated);
  }

  async function resetPassword(actor: Actor, id: string) {
    const member = await findMember(id);
    const tempPassword = temporaryPassword();
    const passwordHash = await hashSecret(tempPassword);
    const updated = await db.$transaction(async (tx) => {
      const row = await tx.user.update({ where: { id }, data: { passwordHash, mustChangePassword: true }, include: withManager });
      await recordAudit(tx, { actor, action: AUDIT.passwordReset, target: staffLabel(member) });
      return row;
    });
    await sessions.revokeAll(id);
    return { member: toStaff(updated), tempPassword };
  }

  return { list, invite, update, setStatus, resetPassword };
}
