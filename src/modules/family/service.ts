// Family and emergency contacts (API.md → "Tibbi profil və ailə").
//
// One FamilyMember row joins both sides:
//   owner   — invites someone (POST /family) and shares the invite code; sees it in GET /family
//   linked  — the citizen who entered that code (POST /family/links); sees it in GET /family/links
// The link waits as "requested" until the owner accepts it (POST /family/:id/accept). Codes are only 4 digits,
// so joining never gives access by itself, and attempts are rate-limited.
import type { AppContext } from '../../context.js';
import { currentFamilyCall, type FamilyCall } from '../../domain/familyCall.js';
import type { FamilyMember } from '../../generated/prisma/client.js';
import { badRequest, conflict, notFound, tooMany } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';
import { formatPhone, normalizePhone } from '../../lib/phone.js';
import { NOTE, T } from '../../lib/texts.js';
import { notify } from '../notifications/service.js';

const CODE = /^TTY-\d{4}$/;
export const MAX_MEMBERS = 10;
/** The linked citizen does not see how the owner described them; this neutral word is in the dictionary. */
const LINK_RELATION = 'Yaxın';

export function toFamilyMember(row: FamilyMember) {
  return {
    id: row.id,
    name: row.name,
    relation: row.relation,
    phone: row.phone,
    status: row.status,
    shareLocation: row.shareLocation,
    shareMedical: row.shareMedical,
    inviteCode: row.inviteCode,
  };
}

/** CONTRACT.md → FamilyLink. `call`: the owner's current SOS, only once the link is accepted (domain/familyCall.ts). */
export function toFamilyLink(row: FamilyMember & { owner: { name: string } }, call: FamilyCall | null = null) {
  return {
    id: row.linkId!,
    code: row.inviteCode,
    name: row.owner.name,
    relation: LINK_RELATION,
    status: row.status === 'accepted' ? ('accepted' as const) : ('requested' as const),
    at: (row.linkedAt ?? row.createdAt).toISOString(),
    call: row.status === 'accepted' ? call : null,
  };
}

export function createFamilyService({ db, events, env, limits }: AppContext) {
  async function ownMember(ownerId: string, id: string) {
    const member = await db.familyMember.findFirst({ where: { id, ownerId } });
    if (!member) throw notFound(T.familyMemberNotFound, 'family_member_not_found');
    return member;
  }

  async function freeCode() {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const code = `TTY-${1000 + Math.floor(Math.random() * 9000)}`;
      if (!(await db.familyMember.findUnique({ where: { inviteCode: code }, select: { id: true } }))) return code;
    }
    throw new Error('No free family invite code'); // 9 000 codes in all — see PLAN.md
  }

  async function publishLink(memberId: string) {
    const row = await db.familyMember.findUnique({ where: { id: memberId }, include: { owner: { select: { name: true } } } });
    if (!row?.linkedUserId || !row.linkId) return;
    const call = row.status === 'accepted' ? await currentFamilyCall(db, row.ownerId, row.shareLocation) : null;
    events.publish({ channel: 'family', type: 'link.updated', link: toFamilyLink(row, call), userIds: [row.linkedUserId] });
  }

  async function list(ownerId: string) {
    const rows = await db.familyMember.findMany({ where: { ownerId }, orderBy: { createdAt: 'asc' } });
    return rows.map(toFamilyMember);
  }

  async function invite(ownerId: string, input: { name: string; relation?: string | undefined; phone: string }) {
    const name = input.name.trim().replace(/\s+/g, ' ');
    if (!name) throw badRequest(T.nameRequired, 'name_required');
    if (!input.phone.trim()) throw badRequest(T.phoneRequired, 'phone_required');
    const phone = normalizePhone(input.phone);
    if (!phone) throw badRequest(T.invalidPhone, 'invalid_phone');
    if ((await db.familyMember.count({ where: { ownerId } })) >= MAX_MEMBERS) throw badRequest(T.familyLimit, 'family_limit');

    const row = await db.familyMember.create({
      data: {
        id: newId('f'),
        ownerId,
        name,
        relation: input.relation?.trim() || LINK_RELATION,
        phone: formatPhone(phone),
        inviteCode: await freeCode(),
      },
    });
    return toFamilyMember(row);
  }

  /**
   * The owner confirms. With someone linked, that citizen becomes an emergency contact and is told so.
   * With nobody linked yet this is only the frontend's demo button, allowed with DEV_TOOLS.
   */
  async function accept(ownerId: string, id: string) {
    const member = await ownMember(ownerId, id);
    if (member.status === 'accepted') return toFamilyMember(member);
    if (!member.linkedUserId && !env.DEV_TOOLS) throw badRequest(T.noRequestYet, 'no_request');

    const row = await db.familyMember.update({ where: { id }, data: { status: 'accepted', acceptedAt: new Date() } });
    await notify(db, events, { userId: ownerId, type: 'family', ...NOTE.inviteAccepted, params: { name: member.name } });
    if (member.linkedUserId) {
      const owner = await db.user.findUnique({ where: { id: ownerId }, select: { name: true } });
      await notify(db, events, { userId: member.linkedUserId, type: 'family', ...NOTE.linkApproved, params: { name: owner?.name ?? '' } });
      await publishLink(id);
    }
    return toFamilyMember(row);
  }

  async function update(ownerId: string, id: string, patch: { shareLocation?: boolean | undefined; shareMedical?: boolean | undefined }) {
    await ownMember(ownerId, id);
    const row = await db.familyMember.update({
      where: { id },
      data: {
        ...(patch.shareLocation !== undefined ? { shareLocation: patch.shareLocation } : {}),
        ...(patch.shareMedical !== undefined ? { shareMedical: patch.shareMedical } : {}),
      },
    });
    return toFamilyMember(row);
  }

  async function remove(ownerId: string, id: string) {
    await db.familyMember.deleteMany({ where: { id, ownerId } });
    return { ok: true as const };
  }

  async function links(userId: string) {
    const rows = await db.familyMember.findMany({
      where: { linkedUserId: userId },
      include: { owner: { select: { name: true } } },
      orderBy: { linkedAt: 'asc' },
    });
    return Promise.all(
      rows.map(async (row) => toFamilyLink(row, row.status === 'accepted' ? await currentFamilyCall(db, row.ownerId, row.shareLocation) : null)),
    );
  }

  async function join(userId: string, rawCode: string) {
    const code = rawCode.trim().toUpperCase();
    if (!CODE.test(code)) throw badRequest(T.inviteCodeFormat, 'invalid_code');
    if (!limits.familyJoin.hit(userId)) throw tooMany();

    const member = await db.familyMember.findUnique({ where: { inviteCode: code } });
    if (member?.ownerId === userId) throw badRequest(T.ownInviteCode, 'own_code');
    if (member?.linkedUserId === userId) throw conflict(T.alreadyRequested, 'already_requested');
    // A code someone else already used is reported as unknown: it says nothing about other people.
    if (!member || member.linkedUserId) throw notFound(T.inviteNotFound, 'invite_not_found');
    if (await db.familyMember.findFirst({ where: { ownerId: member.ownerId, linkedUserId: userId }, select: { id: true } })) {
      throw conflict(T.alreadyRequested, 'already_requested');
    }

    // Always back to "pending": the owner confirms who actually joined, even if they had marked the invite accepted.
    const taken = await db.familyMember.updateMany({
      where: { id: member.id, linkedUserId: null },
      data: { linkedUserId: userId, linkId: newId('fl'), linkedAt: new Date(), status: 'pending', acceptedAt: null },
    });
    if (taken.count === 0) throw notFound(T.inviteNotFound, 'invite_not_found');

    const me = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
    await notify(db, events, { userId: member.ownerId, type: 'family', ...NOTE.joinRequested, params: { name: me?.name ?? '' } });
    const row = await db.familyMember.findUniqueOrThrow({ where: { id: member.id }, include: { owner: { select: { name: true } } } });
    return toFamilyLink(row);
  }

  /** The linked citizen leaves: the invite is free again and waits for the owner as before. */
  async function leave(userId: string, linkId: string) {
    await db.familyMember.updateMany({
      where: { linkId, linkedUserId: userId },
      data: { linkedUserId: null, linkId: null, linkedAt: null, status: 'pending', acceptedAt: null },
    });
    return { ok: true as const };
  }

  return { list, invite, accept, update, remove, links, join, leave };
}
