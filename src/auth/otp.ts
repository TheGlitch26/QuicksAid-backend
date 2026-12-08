// SMS codes for citizens (sign-up, password reset) and the admin's second login step.
// Rules: 6 digits, valid 5 minutes, 5 wrong tries per code, at most one new code per 30 s and 5 per hour per phone.
import type { Db } from '../db/prisma.js';
import type { OtpCode, OtpPurpose } from '../generated/prisma/client.js';
import { ApiError, tooMany } from '../lib/errors.js';
import { newId } from '../lib/ids.js';
import { createRateLimiter } from '../lib/rate-limit.js';
import { T } from '../lib/texts.js';
import type { SmsSender } from '../services/sms.js';
import { hashSecret, smsCode, verifySecret } from './password.js';

export const OTP_TTL_MS = 5 * 60_000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_MS = 30_000;
/** After /auth/otp/verify the phone counts as confirmed for this long (time to finish sign-up). */
export const PHONE_VERIFIED_FOR_MS = 15 * 60_000;

const wrongCode = () => new ApiError(401, T.wrongCode, 'wrong_code');
const expired = () => new ApiError(401, T.codeExpired, 'code_expired');

export interface OtpService {
  send(input: { purpose: OtpPurpose; phoneKey: string; sendTo: string; userId?: string }): Promise<void>;
  /** Checks a code. `consume` uses it up; otherwise it is only marked verified (citizen two-step flows). */
  check(input: { purpose: OtpPurpose; phoneKey?: string; userId?: string; code: string; consume: boolean }): Promise<OtpCode>;
  /** The phone was confirmed by /auth/otp/verify recently and the code is not used yet. */
  findVerified(phoneKey: string): Promise<OtpCode | null>;
  consume(id: string): Promise<void>;
}

export function createOtpService(db: Db, sms: SmsSender, options: { fixedCode?: string | undefined } = {}): OtpService {
  const hourly = createRateLimiter({ limit: 5, windowMs: 60 * 60_000 });

  return {
    async send({ purpose, phoneKey, sendTo, userId }) {
      const last = await db.otpCode.findFirst({ where: { purpose, phoneKey }, orderBy: { createdAt: 'desc' } });
      if (last && Date.now() - last.createdAt.getTime() < OTP_RESEND_MS) throw tooMany();
      if (!hourly.hit(`${purpose}:${phoneKey}`)) throw tooMany();

      const code = options.fixedCode ?? smsCode();
      // A new code replaces any older unused one.
      await db.otpCode.updateMany({ where: { purpose, phoneKey, consumedAt: null }, data: { consumedAt: new Date() } });
      await db.otpCode.create({
        data: { id: newId('otp'), purpose, phoneKey, userId: userId ?? null, codeHash: await hashSecret(code), expiresAt: new Date(Date.now() + OTP_TTL_MS) },
      });
      await sms.send(sendTo, `RTTTYM təsdiq kodu: ${code}. Kodu heç kimə deməyin.`);
    },

    async check({ purpose, phoneKey, userId, code, consume }) {
      const otp = await db.otpCode.findFirst({
        where: { purpose, consumedAt: null, ...(phoneKey ? { phoneKey } : {}), ...(userId ? { userId } : {}) },
        orderBy: { createdAt: 'desc' },
      });
      if (!otp) throw wrongCode();
      if (otp.expiresAt <= new Date()) throw expired();
      if (otp.attempts >= OTP_MAX_ATTEMPTS) throw tooMany();

      const ok = /^\d{6}$/.test(code) && (await verifySecret(otp.codeHash, code));
      if (!ok) {
        await db.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
        throw wrongCode();
      }
      const now = new Date();
      return db.otpCode.update({ where: { id: otp.id }, data: consume ? { consumedAt: now, verifiedAt: otp.verifiedAt ?? now } : { verifiedAt: now } });
    },

    async findVerified(phoneKey) {
      return db.otpCode.findFirst({
        where: { purpose: 'phone', phoneKey, consumedAt: null, verifiedAt: { gte: new Date(Date.now() - PHONE_VERIFIED_FOR_MS) } },
        orderBy: { createdAt: 'desc' },
      });
    },

    async consume(id) {
      await db.otpCode.update({ where: { id }, data: { consumedAt: new Date() } });
    },
  };
}
