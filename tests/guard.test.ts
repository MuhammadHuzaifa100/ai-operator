import { describe, expect, test } from 'bun:test';
import { config } from '@/config';
import {
  GuardError,
  canRetry,
  checkDailyCap,
  checkStepCount,
  checkUpload,
  fallbackModels,
  isWeakMatch,
} from '@/ai/guard';

describe('guard: file size and type', () => {
  test('accepts PDF, text, markdown and images with the right kind', () => {
    expect(checkUpload({ name: 'a.pdf', type: 'application/pdf', size: 1000 })).toEqual({
      ok: true,
      kind: 'pdf',
      mime: 'application/pdf',
    });
    const txt = checkUpload({ name: 'notes.txt', type: 'text/plain', size: 10 });
    expect(txt.ok && txt.kind).toBe('text');
    const md = checkUpload({ name: 'notes.md', type: '', size: 10 });
    expect(md.ok && md.kind).toBe('markdown');
    const png = checkUpload({ name: 'invoice.png', type: 'image/png', size: 10 });
    expect(png.ok && png.kind).toBe('image');
  });

  test('rejects a file over the 10 MB limit', () => {
    const res = checkUpload({ name: 'big.pdf', type: 'application/pdf', size: config.maxFileBytes + 1 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('FILE_TOO_LARGE');
  });

  test('accepts a file exactly at the limit', () => {
    const res = checkUpload({ name: 'edge.pdf', type: 'application/pdf', size: config.maxFileBytes });
    expect(res.ok).toBe(true);
  });

  test('rejects unsupported types', () => {
    const exe = checkUpload({ name: 'setup.exe', type: 'application/x-msdownload', size: 100 });
    expect(exe.ok).toBe(false);
    if (!exe.ok) expect(exe.code).toBe('UNSUPPORTED_TYPE');
    const zip = checkUpload({ name: 'archive.zip', type: 'application/zip', size: 100 });
    expect(zip.ok).toBe(false);
  });

  test('rejects an empty file', () => {
    const res = checkUpload({ name: 'empty.pdf', type: 'application/pdf', size: 0 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('EMPTY_FILE');
  });
});

describe('guard: step cap', () => {
  test('allows up to 5 steps', () => {
    expect(() => checkStepCount(1)).not.toThrow();
    expect(() => checkStepCount(config.maxSteps)).not.toThrow();
  });

  test('rejects 6 steps', () => {
    expect(() => checkStepCount(config.maxSteps + 1)).toThrow(GuardError);
    try {
      checkStepCount(6);
    } catch (e) {
      expect((e as GuardError).code).toBe('MAX_STEPS');
    }
  });
});

describe('guard: daily cost cap', () => {
  test('allows a call under the cap', () => {
    expect(() => checkDailyCap(0)).not.toThrow();
    expect(() => checkDailyCap(config.dailyCapUsd - 0.01)).not.toThrow();
  });

  test('refuses a call at or over the cap', () => {
    expect(() => checkDailyCap(config.dailyCapUsd)).toThrow(GuardError);
    try {
      checkDailyCap(5, 2);
    } catch (e) {
      expect((e as GuardError).code).toBe('DAILY_CAP');
    }
  });

  test('global scope names the global cap in the message', () => {
    try {
      checkDailyCap(5, 2, 'global');
    } catch (e) {
      expect((e as GuardError).message).toContain('Global daily cost cap');
    }
  });
});

describe('guard: weak match ("I don\'t know" rule)', () => {
  test('no chunks or a low score is a weak match', () => {
    expect(isWeakMatch(null)).toBe(true);
    expect(isWeakMatch(config.minScore - 0.01)).toBe(true);
  });

  test('a score at or above the threshold is strong enough', () => {
    expect(isWeakMatch(config.minScore)).toBe(false);
    expect(isWeakMatch(config.minScore + 0.2)).toBe(false);
  });
});

describe('guard: retry and fallback', () => {
  test('retries once, then stops', () => {
    expect(canRetry(0)).toBe(true);
    expect(canRetry(1)).toBe(false);
    expect(canRetry(0, 0)).toBe(false);
  });

  test('fallback model is only used when it differs from the main model', () => {
    expect(fallbackModels('main-model', 'fallback-model')).toEqual(['main-model', 'fallback-model']);
    expect(fallbackModels('same', 'same')).toEqual(['same']);
    expect(fallbackModels('main-model', '')).toEqual(['main-model']);
  });
});
