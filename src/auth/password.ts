// Passwords and one-time codes are stored only as argon2id hashes.
import argon2 from 'argon2';
import { randomInt } from 'node:crypto';

export const MIN_PASSWORD_LENGTH = 8; // same as the frontend forms

export const hashSecret = (plain: string) => argon2.hash(plain, { type: argon2.argon2id });

export async function verifySecret(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

// A real hash of a random value: verifying against it takes as long as a real check,
// so "unknown account" and "wrong password" answer in the same time.
let dummyHash: Promise<string> | null = null;
export async function burnVerify(plain: string): Promise<false> {
  dummyHash ??= hashSecret(`dummy-${randomInt(1e9)}`);
  await verifySecret(await dummyHash, plain);
  return false;
}

// No 0/O/1/I/l so it can be read out over the phone.
const READABLE = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

/** Temporary staff password, shown to the admin once: "Tmp-k7Qm2xRp". */
export function temporaryPassword(): string {
  let out = '';
  for (let i = 0; i < 8; i += 1) out += READABLE[randomInt(READABLE.length)];
  return `Tmp-${out}`;
}

/** 6-digit SMS code. */
export const smsCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
