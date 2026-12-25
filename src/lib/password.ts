// Password hashing with scrypt (node:crypto). No external dependency.
import crypto from 'node:crypto';

const SCRYPT_KEYLEN = 32;

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, (err, derived) => {
      if (err) reject(err);
      else resolve(`${salt.toString('hex')}:${derived.toString('hex')}`);
    });
  });
}

export function verifyPassword(password: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  // scryptSync here is fine: verification is rare and the cost is bounded.
  const got = crypto.scryptSync(password, salt, expected.length);
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

export function hashPasswordSync(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}
