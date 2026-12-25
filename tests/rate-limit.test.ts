import { describe, expect, test } from 'bun:test';
import { clientKey, rateLimit, resetRateLimit } from '@/lib/rate-limit';

describe('rate limit: bucket logic', () => {
  test('allows up to the limit then blocks', () => {
    resetRateLimit();
    for (let i = 0; i < 3; i++) {
      const r = rateLimit('k', 3, 60_000);
      expect(r.ok).toBe(true);
    }
    const blocked = rateLimit('k', 3, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.remaining).toBe(0);
  });

  test('separate keys do not share a bucket', () => {
    resetRateLimit();
    for (let i = 0; i < 2; i++) rateLimit('a', 2, 60_000);
    expect(rateLimit('a', 2, 60_000).ok).toBe(false);
    expect(rateLimit('b', 2, 60_000).ok).toBe(true);
  });
});

describe('rate limit: clientKey trusts proxy headers', () => {
  test('prefers x-vercel-forwarded-for over x-forwarded-for', () => {
    const req = new Request('http://x', {
      headers: {
        'x-vercel-forwarded-for': '203.0.113.9',
        'x-forwarded-for': '10.0.0.1',
      },
    });
    expect(clientKey(req)).toBe('203.0.113.9');
  });

  test('uses x-real-ip when no vercel header', () => {
    const req = new Request('http://x', { headers: { 'x-real-ip': '198.51.100.7' } });
    expect(clientKey(req)).toBe('198.51.100.7');
  });

  test('falls back to x-forwarded-for', () => {
    const req = new Request('http://x', { headers: { 'x-forwarded-for': '192.0.2.1, 10.0.0.1' } });
    expect(clientKey(req)).toBe('192.0.2.1');
  });

  test('returns unknown when no IP header', () => {
    const req = new Request('http://x');
    expect(clientKey(req)).toBe('unknown');
  });
});