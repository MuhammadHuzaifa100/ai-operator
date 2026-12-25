import { describe, expect, test } from 'bun:test';
import { hashPassword, verifyPassword, verifyPasswordSync } from '@/lib/password';

describe('password: hashing and verification', () => {
  test('hashes and verifies a correct password', async () => {
    const stored = await hashPassword('correct-horse-battery-staple');
    expect(await verifyPassword('correct-horse-battery-staple', stored)).toBe(true);
  });

  test('rejects a wrong password', async () => {
    const stored = await hashPassword('right-password');
    expect(await verifyPassword('wrong-password', stored)).toBe(false);
  });

  test('rejects a malformed stored hash', async () => {
    expect(await verifyPassword('anything', 'not-a-hash')).toBe(false);
    expect(await verifyPassword('anything', '')).toBe(false);
  });

  test('sync verifyPassword agrees with async', async () => {
    const stored = await hashPassword('sync-check');
    expect(verifyPasswordSync('sync-check', stored)).toBe(true);
    expect(verifyPasswordSync('nope', stored)).toBe(false);
  });
});