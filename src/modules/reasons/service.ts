// Call types managed by the manager (API.md → "Çağırış növləri"). Rules and texts follow mockApi.js.
import type { AppContext } from '../../context.js';
import type { Prisma, Reason, Role } from '../../generated/prisma/client.js';
import { OTHER_REASON_ID } from '../../domain/reference.js';
import { toReason } from '../../domain/resources.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';
import { AUDIT, T } from '../../lib/texts.js';
import { OTHER_POSITION } from '../../seed/reference.js';
import { recordAudit } from '../audit/service.js';
import type { Actor } from '../admin/staff.service.js';

const clampPriority = (value: number) => Math.max(1, Math.min(5, Math.round(value) || 3));
const keyOf = (label: string) => label.toLocaleLowerCase('az');

function cleanLabel(raw: string) {
  const label = raw.trim().replace(/\s+/g, ' ');
  if (label.length < 2) throw badRequest(T.reasonNameRequired, 'name_required');
  if (label.length > 60) throw badRequest(T.reasonNameTooLong, 'name_too_long');
  return label;
}

export function createReasonService({ db, events }: AppContext) {
  const publish = (row: Reason) => events.publish({ channel: 'reasons', type: 'reason.upserted', reason: toReason(row) });

  async function labelTaken(label: string, exceptId?: string) {
    const row = await db.reason.findUnique({ where: { labelKey: keyOf(label) }, select: { id: true } });
    return row !== null && row.id !== exceptId;
  }

  /** Citizens and anonymous callers: active types shown in the app. Dispatchers: active. Managers / admins: all. */
  async function list(role: Role | null) {
    const where: Prisma.ReasonWhereInput =
      role === 'manager' || role === 'admin' ? {} : role === 'dispatcher' ? { active: true } : { active: true, citizen: true };
    const rows = await db.reason.findMany({ where, orderBy: { position: 'asc' } });
    return rows.map(toReason);
  }

  async function create(actor: Actor, input: { label: string; redFlag: boolean; priority?: number | null | undefined; citizen?: boolean | undefined }) {
    const label = cleanLabel(input.label);
    if (await labelTaken(label)) throw conflict(T.reasonExists, 'reason_exists');
    const priority = clampPriority(input.priority ?? (input.redFlag ? 5 : 3));
    const citizen = Boolean(input.citizen);

    const last = await db.reason.findFirst({ where: { id: { not: OTHER_REASON_ID } }, orderBy: { position: 'desc' }, select: { position: true } });
    const row = await db.$transaction(async (tx) => {
      const created = await tx.reason.create({
        data: {
          id: newId('rsn'),
          label,
          labelKey: keyOf(label),
          icon: input.redFlag ? 'flag' : 'aid',
          priority,
          redFlag: input.redFlag,
          active: true,
          builtIn: false,
          citizen,
          position: Math.min((last?.position ?? 0) + 1, OTHER_POSITION - 1),
          updatedAt: new Date(),
          updatedByName: actor.name,
        },
      });
      await recordAudit(tx, {
        actor,
        action: AUDIT.reasonAdded,
        target: `${label} (${input.redFlag ? 'qırmızı' : 'sadə'}, prioritet ${priority}${citizen ? ', vətəndaş tətbiqində' : ''})`,
      });
      return created;
    });
    publish(row);
    return toReason(row);
  }

  async function update(
    actor: Actor,
    id: string,
    patch: { label?: string | undefined; redFlag?: boolean | undefined; priority?: number | undefined; active?: boolean | undefined; citizen?: boolean | undefined },
  ) {
    const reason = await db.reason.findUnique({ where: { id } });
    if (!reason) throw notFound(T.reasonNotFound, 'reason_not_found');

    const next = { label: reason.label, redFlag: reason.redFlag, priority: reason.priority, active: reason.active, citizen: reason.citizen };
    if (patch.label !== undefined) {
      // Built-in names are translation keys in the frontend and stay fixed.
      if (reason.builtIn) throw badRequest(T.builtInName, 'builtin_name');
      next.label = cleanLabel(patch.label);
      if (await labelTaken(next.label, id)) throw conflict(T.reasonExists, 'reason_exists');
    }
    if (patch.redFlag !== undefined) next.redFlag = patch.redFlag;
    if (patch.priority !== undefined) next.priority = clampPriority(patch.priority);
    if (patch.active !== undefined) {
      if (id === OTHER_REASON_ID && !patch.active) throw badRequest(T.otherAlwaysActive, 'other_required');
      next.active = patch.active;
    }
    if (patch.citizen !== undefined) {
      if (id === OTHER_REASON_ID && !patch.citizen) throw badRequest(T.otherAlwaysCitizen, 'other_required');
      next.citizen = patch.citizen;
    }

    // Audit text in the mock's words: "Suda boğulma: qırmızı, prioritet 4, deaktiv".
    const changes = [
      next.redFlag !== reason.redFlag && (next.redFlag ? 'qırmızı' : 'sadə'),
      next.priority !== reason.priority && `prioritet ${next.priority}`,
      next.active !== reason.active && (next.active ? 'aktiv' : 'deaktiv'),
      next.citizen !== reason.citizen && (next.citizen ? 'vətəndaş tətbiqinə əlavə edildi' : 'vətəndaş tətbiqindən çıxarıldı'),
      next.label !== reason.label && `ad: ${next.label}`,
    ].filter((item): item is string => Boolean(item));

    const row = await db.$transaction(async (tx) => {
      const updated = await tx.reason.update({
        where: { id },
        data: { ...next, labelKey: keyOf(next.label), updatedAt: new Date(), updatedByName: actor.name },
      });
      if (changes.length) await recordAudit(tx, { actor, action: AUDIT.reasonChanged, target: `${reason.label}: ${changes.join(', ')}` });
      return updated;
    });
    publish(row);
    return toReason(row);
  }

  return { list, create, update };
}
