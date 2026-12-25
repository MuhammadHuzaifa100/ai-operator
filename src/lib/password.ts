// Password hashing with scrypt (node:crypto). No external dependency.
import crypto from 'node:crypto';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const expected = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 32);
  const got = Buffer.from(hashHex, 'hex');
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}
