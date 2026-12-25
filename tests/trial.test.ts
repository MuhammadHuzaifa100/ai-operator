import { describe, expect, test } from 'bun:test';
import { GUEST_COOKIE, guestEmail, isGuestEmail, isGuestId, trialRemaining } from '../src/lib/trial';

describe('guest trial helpers', () => {
  test('cookie name is stable', () => {
    expect(GUEST_COOKIE).toBe('ao_guest');
  });

  test('isGuestId accepts only UUID strings', () => {
    expect(isGuestId('3f6c1a52-7c33-4a4f-9a3e-5f0f5f0a1b2c')).toBe(true);
    expect(isGuestId('not-a-uuid')).toBe(false);
    expect(isGuestId('')).toBe(false);
    expect(isGuestId(null)).toBe(false);
    expect(isGuestId(undefined)).toBe(false);
  });

  test('guestEmail uses the guest domain and is recognised', () => {
    const id = '3f6c1a52-7c33-4a4f-9a3e-5f0f5f0a1b2c';
    const email = guestEmail(id);
    expect(email).toBe(`guest-${id}@guest.local`);
    expect(isGuestEmail(email)).toBe(true);
    expect(isGuestEmail('someone@example.com')).toBe(false);
  });

  test('trialRemaining counts down to zero and never goes negative', () => {
    expect(trialRemaining(0, 30)).toBe(30);
    expect(trialRemaining(29, 30)).toBe(1);
    expect(trialRemaining(30, 30)).toBe(0);
    expect(trialRemaining(45, 30)).toBe(0);
    expect(trialRemaining(-2, 30)).toBe(30);
    expect(trialRemaining(5, 0)).toBe(0);
  });
});
