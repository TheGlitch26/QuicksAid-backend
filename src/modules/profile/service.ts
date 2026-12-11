// The citizen's medical card (API.md → "Tibbi profil və ailə"). In a verified account the name, birth date, ID card and
// ID photo come from the registry and are never changed here; the citizen edits the medical fields, photo and sharing
// switches. An unverified account may set its own birth date. The age is always computed from the birth date.
import type { AppContext } from '../../context.js';
import type { MedicalRecord, Prisma, Profile, User } from '../../generated/prisma/client.js';
import { BLOOD_GROUPS } from '../../domain/reference.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { ageFrom } from '../../lib/identity.js';
import { newId } from '../../lib/ids.js';
import { normalizePhone } from '../../lib/phone.js';
import { AUDIT, T } from '../../lib/texts.js';
import { recordAudit } from '../audit/service.js';
import type { Actor } from '../admin/staff.service.js';

export interface Prescription {
  name: string;
  dose: string;
  instruction?: string;
}

export function toRecord(row: MedicalRecord) {
  return {
    id: row.id,
    title: row.title,
    date: row.date,
    note: row.note,
    doctor: row.doctor,
    specialty: row.specialty,
    hospital: row.hospital,
    prescription: row.prescription as unknown as Prescription[],
  };
}

/** CONTRACT.md → Profile. Only ever sent to its owner (it carries the full ID card). */
export function toProfile(profile: Profile, user: Pick<User, 'phone'>, records: MedicalRecord[]) {
  return {
    userId: profile.userId,
    name: profile.name,
    age: ageFrom(profile.birthDate),
    birthDate: profile.birthDate,
    verified: profile.verifiedVia && profile.verifiedAt ? { method: profile.verifiedVia, at: profile.verifiedAt.toISOString() } : null,
    idCard: profile.serial ? { fin: profile.fin, serial: profile.serial } : null,
    idPhoto: profile.idPhoto,
    photo: profile.photo,
    phone: user.phone,
    blood: profile.blood,
    allergies: profile.allergies,
    conditions: profile.conditions,
    permanentMedications: profile.permanentMedications,
    notes: profile.notes,
    shareLocation: profile.shareLocation,
    shareMedical: profile.shareMedical,
    records: records.map(toRecord),
  };
}

export interface ProfilePatch {
  birthDate?: string | null | undefined;
  photo?: string | null | undefined;
  phone?: string | undefined;
  blood?: string | undefined;
  allergies?: string | undefined;
  conditions?: string | undefined;
  permanentMedications?: string | undefined;
  notes?: string | undefined;
  shareLocation?: boolean | undefined;
  shareMedical?: boolean | undefined;
}

// The frontend makes a square JPEG from the picked file (canvas.toDataURL). Real uploads come later (PLAN.md → Later).
const PHOTO = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const MAX_PHOTO_CHARS = 1_400_000; // ≈ 1 MB of image

function checkPhoto(photo: string | null) {
  if (photo === null || photo === '') return null;
  if (photo.length > MAX_PHOTO_CHARS || !PHOTO.test(photo)) throw badRequest(T.invalidPhoto, 'invalid_photo');
  return photo;
}

function checkBlood(raw: string) {
  const blood = raw.trim().replace(/-$/, '−');
  if (blood !== '' && !(BLOOD_GROUPS as readonly string[]).includes(blood)) throw badRequest(T.invalidBlood, 'invalid_blood');
  return blood;
}

export function createProfileService({ db }: AppContext) {
  async function load(userId: string) {
    const [profile, user, records] = await Promise.all([
      db.profile.findUnique({ where: { userId } }),
      db.user.findUnique({ where: { id: userId }, select: { phone: true, citizenPhone: true } }),
      db.medicalRecord.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
    ]);
    if (!profile || !user) throw notFound();
    return { profile, user, records };
  }

  async function get(userId: string) {
    const { profile, user, records } = await load(userId);
    return toProfile(profile, user, records);
  }

  /** Registry fields in the request (name, age, idCard, …) are ignored, as in the mock; so is birthDate once verified. */
  async function update(userId: string, patch: ProfilePatch) {
    const { profile, user } = await load(userId);
    // The phone number is how the citizen signs in: changing it needs a code sent to the new number (not yet).
    if (patch.phone !== undefined && normalizePhone(patch.phone) !== user.citizenPhone) throw badRequest(T.phoneLocked, 'phone_locked');

    const data: Prisma.ProfileUpdateInput = {};
    if (patch.birthDate !== undefined && !profile.verifiedVia) {
      const birthDate = patch.birthDate?.trim() || null;
      if (birthDate && ageFrom(birthDate) === null) throw badRequest(T.invalidBirthDate, 'invalid_birth_date');
      data.birthDate = birthDate;
    }
    if (patch.photo !== undefined) data.photo = checkPhoto(patch.photo);
    if (patch.blood !== undefined) data.blood = checkBlood(patch.blood);
    for (const key of ['allergies', 'conditions', 'permanentMedications', 'notes'] as const) {
      if (patch[key] !== undefined) data[key] = patch[key].trim();
    }
    if (patch.shareLocation !== undefined) data.shareLocation = patch.shareLocation;
    if (patch.shareMedical !== undefined) data.shareMedical = patch.shareMedical;

    await db.profile.update({ where: { userId }, data });
    return get(userId);
  }

  /** Stand-in for the hospital integration: the admin adds a record to a citizen's card. */
  async function addRecord(
    actor: Actor,
    input: { userId: string; title: string; date: string; note?: string | undefined; doctor?: string | undefined; specialty?: string | undefined; hospital?: string | undefined; prescription?: Prescription[] | undefined },
  ) {
    const owner = await db.profile.findUnique({ where: { userId: input.userId }, select: { name: true } });
    if (!owner) throw notFound();
    await db.$transaction(async (tx) => {
      await tx.medicalRecord.create({
        data: {
          id: newId('rec'),
          userId: input.userId,
          title: input.title.trim(),
          date: input.date,
          note: input.note?.trim() ?? '',
          doctor: input.doctor?.trim() ?? '',
          specialty: input.specialty?.trim() ?? '',
          hospital: input.hospital?.trim() ?? '',
          prescription: (input.prescription ?? []) as unknown as Prisma.InputJsonValue,
        },
      });
      await recordAudit(tx, { actor, action: AUDIT.recordAdded, target: `${owner.name}: ${input.title.trim()}` });
    });
    return get(input.userId);
  }

  return { get, update, addRecord };
}
