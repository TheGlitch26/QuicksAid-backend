// Sign-in, sign-up and passwords (API.md → "Sessiya"). Behaviour and texts follow mockApi.js.
import type { AppContext } from '../../context.js';
import type { User } from '../../generated/prisma/client.js';
import { Prisma } from '../../generated/prisma/client.js';
import { burnVerify, hashSecret, MIN_PASSWORD_LENGTH, verifySecret } from '../../auth/password.js';
import type { SessionMeta } from '../../auth/sessions.js';
import { toSessionUser } from '../../domain/users.js';
import { hasOpenWork } from '../../domain/workload.js';
import { ApiError, badRequest, conflict, forbidden, notFound, tooMany, unauthorized } from '../../lib/errors.js';
import { ageFrom, isValidFin, isValidSerial, maskFin, normalizeFin, normalizeSerial, placeholderIdPhoto } from '../../lib/identity.js';
import { newId } from '../../lib/ids.js';
import { formatPhone, maskPhone, normalizePhone } from '../../lib/phone.js';
import { T } from '../../lib/texts.js';

export const IDENTITY_TTL_MS = 10 * 60_000;

export type LoginRole = 'user' | 'dispatcher' | 'admin' | 'crew';

export interface LoginInput {
  identifier: string;
  password: string;
  role: LoginRole;
  desk?: string | null | undefined;
  code?: string | null | undefined;
}

type LoginResult = { token: string; user: ReturnType<typeof toSessionUser> } | { otpRequired: true; phone: string };

const minLength = (password: string) => {
  if (password.length < MIN_PASSWORD_LENGTH) throw badRequest(T.passwordTooShort);
};

export function createAuthService(ctx: AppContext) {
  const { db, sessions, otp, limits } = ctx;

  async function issue(user: User, meta: SessionMeta) {
    const token = await sessions.start(user, meta);
    const unit = user.unitId ? await db.ambulance.findUnique({ where: { id: user.unitId } }) : null;
    return { token, user: toSessionUser(user, unit) };
  }

  // ——— Login ———

  async function loginCitizen({ identifier, password }: LoginInput, meta: SessionMeta): Promise<LoginResult> {
    const phoneKey = normalizePhone(identifier);
    const limitKey = `user:${phoneKey ?? identifier.trim()}`;
    if (!limits.login.hit(limitKey)) throw tooMany();

    const user = phoneKey ? await db.user.findUnique({ where: { citizenPhone: phoneKey } }) : null;
    const ok = user ? await verifySecret(user.passwordHash, password) : await burnVerify(password);
    if (!user || !ok) throw unauthorized(T.wrongCitizenCredentials, 'wrong_credentials');
    if (user.status === 'blocked') throw forbidden(T.accountBlocked, 'blocked');

    limits.login.reset(limitKey);
    const updated = await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return issue(updated, meta);
  }

  // Desk chosen on the login screen must match the account (API.md). A pending desk change is applied first
  // when the dispatcher has no open work. Returns the up-to-date user.
  async function checkDesk(user: User, desk: string | null | undefined): Promise<User> {
    if (desk !== 'app' && desk !== 'phone' && desk !== 'manager') throw badRequest(T.deskRequired, 'desk_required');
    if (user.role === 'manager') {
      if (desk !== 'manager') throw forbidden(T.deskManagerAccount, 'wrong_desk');
      return user;
    }
    if (desk === 'manager') throw forbidden(T.deskNotManager, 'wrong_desk');

    let current = user;
    if (user.pendingDesk && !(await hasOpenWork(db, user.id))) {
      current = await db.user.update({ where: { id: user.id }, data: { desk: user.pendingDesk, pendingDesk: null } });
    }
    if (current.desk !== desk) throw forbidden(current.desk === 'phone' ? T.deskPhone : T.deskApp, 'wrong_desk');
    return current;
  }

  async function loginStaff(input: LoginInput, meta: SessionMeta): Promise<LoginResult> {
    const login = input.identifier.trim().toUpperCase();
    const limitKey = `staff:${login}`;
    if (!limits.login.hit(limitKey)) throw tooMany();

    // "Dispatcher" sign-in accepts dispatcher and manager accounts; the account decides which panel opens.
    const roles = input.role === 'dispatcher' ? ['dispatcher', 'manager'] : ['admin'];
    const found = await db.user.findUnique({ where: { login } });
    const user = found && roles.includes(found.role) ? found : null;
    const ok = user ? await verifySecret(user.passwordHash, input.password) : await burnVerify(input.password);
    if (!user || !ok) throw unauthorized(T.wrongStaffCredentials, 'wrong_credentials');
    if (user.status === 'blocked') throw forbidden(T.accountBlocked, 'blocked');

    let current = user;
    if (input.role === 'dispatcher') current = await checkDesk(user, input.desk);

    // Admin: second step with a 6-digit code sent to the work phone.
    if (current.role === 'admin') {
      if (!input.code) {
        // Keyed by account (not phone): resend limits apply per admin.
        await otp.send({ purpose: 'staff_login', phoneKey: current.id, sendTo: current.phone, userId: current.id });
        return { otpRequired: true, phone: maskPhone(current.phone) };
      }
      await otp.check({ purpose: 'staff_login', userId: current.id, code: String(input.code).trim(), consume: true });
    }

    limits.login.reset(limitKey);
    const updated = await db.user.update({
      where: { id: current.id },
      data: { lastLoginAt: new Date(), presence: current.role === 'admin' ? 'offline' : 'ready' },
    });
    return issue(updated, meta);
  }

  // Crew tablet (API.md → "Ekipaj planşeti"): the unit code and the tablet password, no SMS code (the tablet stays
  // in the vehicle). A vehicle that is not on the line (in service) cannot sign in.
  async function loginCrew(input: LoginInput, meta: SessionMeta): Promise<LoginResult> {
    const code = input.identifier.trim().toUpperCase();
    const limitKey = `crew:${code}`;
    if (!limits.login.hit(limitKey)) throw tooMany();

    const found = await db.user.findUnique({ where: { login: code }, include: { unit: true } });
    const user = found?.role === 'crew' && found.unit ? found : null;
    const ok = user ? await verifySecret(user.passwordHash, input.password) : await burnVerify(input.password);
    if (!user || !ok) throw unauthorized(T.wrongCrewCredentials, 'wrong_credentials');
    if (user.status === 'blocked') throw forbidden(T.accountBlocked, 'blocked');
    if (user.unit!.status !== 'available') throw forbidden(T.crewOutOfService, 'unit_out_of_service');

    limits.login.reset(limitKey);
    const updated = await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return issue(updated, meta);
  }

  async function login(input: LoginInput, meta: SessionMeta): Promise<LoginResult> {
    if (input.role === 'user') return loginCitizen(input, meta);
    if (input.role === 'crew') return loginCrew(input, meta);
    return loginStaff(input, meta);
  }

  // ——— Citizen sign-up: identity → SMS code → account ———

  async function verifyIdentity(input: { method: 'sima' | 'id'; fin: string; serial?: string | null | undefined }, ip: string) {
    if (input.method === 'sima') throw new ApiError(503, T.simaUnavailable, 'sima_unavailable');
    if (!limits.identity.hit(`ip:${ip}`)) throw tooMany();

    const fin = normalizeFin(input.fin);
    if (!isValidFin(fin)) throw badRequest(T.invalidFin, 'invalid_fin');
    const serial = normalizeSerial(input.serial ?? '');
    if (!isValidSerial(serial)) throw badRequest(T.invalidSerial, 'invalid_serial');

    const person = await db.registryPerson.findUnique({ where: { fin } });
    if (!person) throw notFound(T.personNotFound, 'person_not_found');
    if (person.serial && person.serial !== serial) throw badRequest(T.invalidSerial, 'invalid_serial');
    if (await db.profile.findUnique({ where: { fin }, select: { userId: true } })) throw conflict(T.finTaken, 'fin_taken');

    const name = `${person.firstName} ${person.lastName}`;
    const photo = person.photo ?? placeholderIdPhoto(name);
    const check = await db.identityCheck.create({
      data: {
        id: newId('idv', 16),
        method: 'id',
        fin,
        serial,
        name,
        birthDate: person.birthDate,
        gender: person.gender,
        photo,
        expiresAt: new Date(Date.now() + IDENTITY_TTL_MS),
      },
    });
    // CONTRACT.md → Identity
    return { token: check.id, method: check.method, name, birthDate: person.birthDate, age: ageFrom(person.birthDate), gender: person.gender, photo, finMasked: maskFin(fin) };
  }

  async function requestOtp(phone: string) {
    const phoneKey = normalizePhone(phone);
    if (!phoneKey) throw badRequest(T.invalidPhone, 'invalid_phone');
    // Sent whether or not an account exists, so the answer does not reveal registered numbers.
    await otp.send({ purpose: 'phone', phoneKey, sendTo: formatPhone(phoneKey) });
    return { sent: true as const };
  }

  async function verifyOtp(phone: string, code: string) {
    const phoneKey = normalizePhone(phone);
    if (!phoneKey) throw badRequest(T.invalidPhone, 'invalid_phone');
    await otp.check({ purpose: 'phone', phoneKey, code: code.trim(), consume: false });
    return { verified: true as const };
  }

  async function register(input: { identityToken: string; phone: string; password: string }, meta: SessionMeta) {
    minLength(input.password);
    const phoneKey = normalizePhone(input.phone);
    if (!phoneKey) throw badRequest(T.invalidPhone, 'invalid_phone');

    const check = await db.identityCheck.findUnique({ where: { id: input.identityToken } });
    if (!check || check.usedAt || check.expiresAt <= new Date()) throw badRequest(T.identityNotFound, 'identity_not_found');

    const verified = await otp.findVerified(phoneKey);
    if (!verified) throw badRequest(T.phoneNotVerified, 'phone_not_verified');

    if (await db.user.findUnique({ where: { citizenPhone: phoneKey }, select: { id: true } })) throw conflict(T.phoneTaken, 'phone_taken');
    if (await db.profile.findUnique({ where: { fin: check.fin }, select: { userId: true } })) throw conflict(T.finTaken, 'fin_taken');

    const passwordHash = await hashSecret(input.password);
    const id = newId('u');
    try {
      const user = await db.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: { id, role: 'user', name: check.name, phone: formatPhone(phoneKey), citizenPhone: phoneKey, passwordHash, lastLoginAt: new Date() },
        });
        await tx.profile.create({
          data: {
            userId: id,
            name: check.name,
            birthDate: check.birthDate,
            gender: check.gender,
            fin: check.fin,
            serial: check.serial,
            idPhoto: check.photo,
            verifiedVia: check.method,
            verifiedAt: new Date(),
          },
        });
        await tx.identityCheck.update({ where: { id: check.id }, data: { usedAt: new Date() } });
        await tx.otpCode.update({ where: { id: verified.id }, data: { consumedAt: new Date() } });
        return created;
      });
      return issue(user, meta);
    } catch (error) {
      // Two sign-ups racing for the same phone or FIN.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const fields = String((error.meta as { target?: unknown } | undefined)?.target ?? '');
        throw conflict(fields.includes('fin') ? T.finTaken : T.phoneTaken, fields.includes('fin') ? 'fin_taken' : 'phone_taken');
      }
      throw error;
    }
  }

  // ——— Passwords ———

  async function resetPassword(input: { phone: string; code: string; password: string }) {
    minLength(input.password);
    const phoneKey = normalizePhone(input.phone);
    if (!phoneKey) throw badRequest(T.invalidPhone, 'invalid_phone');
    // The same code was already checked by /auth/otp/verify; here it is checked again and used up.
    await otp.check({ purpose: 'phone', phoneKey, code: input.code.trim(), consume: true });

    const user = await db.user.findUnique({ where: { citizenPhone: phoneKey } });
    if (!user) throw notFound(T.wrongCitizenCredentials, 'account_not_found');
    await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashSecret(input.password) } });
    await sessions.revokeAll(user.id); // signed-in devices must log in with the new password
    return { ok: true as const };
  }

  async function changePassword(userId: string, sessionId: string, input: { current: string; next: string }) {
    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user) throw unauthorized(T.sessionNotFound);
    // A tablet is shared by everyone on the vehicle: only the admin sets its password.
    if (user.role === 'crew') throw forbidden(T.noPermission, 'crew_password_admin_only');
    if (!(await verifySecret(user.passwordHash, input.current))) throw badRequest(T.wrongCurrentPassword, 'wrong_password');
    if (input.current === input.next) throw badRequest(T.samePassword, 'same_password');
    minLength(input.next);

    const updated = await db.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashSecret(input.next), mustChangePassword: false, status: user.status === 'invited' ? 'active' : user.status },
    });
    await sessions.revokeAll(user.id, sessionId);
    // The frontend expects the User itself (mockApi + CONTRACT.md), not { user }.
    return toSessionUser(updated);
  }

  async function logout(userId: string, sessionId: string) {
    await sessions.revoke(sessionId);
    await db.user.updateMany({ where: { id: userId, role: { in: ['dispatcher', 'manager'] } }, data: { presence: 'offline' } });
    return { ok: true as const };
  }

  return { login, verifyIdentity, requestOtp, verifyOtp, register, resetPassword, changePassword, logout };
}

export type AuthService = ReturnType<typeof createAuthService>;
