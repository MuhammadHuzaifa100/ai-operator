import { describe, expect, test } from 'bun:test';
import { safeFilename } from '../src/lib/download';

describe('safeFilename', () => {
  test('keeps letters, digits, dots, dashes and underscores', () => {
    expect(safeFilename('brief-q3-report_2026.md')).toBe('brief-q3-report_2026.md');
  });

  test('replaces unsafe characters and trims dashes', () => {
    expect(safeFilename('..\\/evil name?.md')).toBe('..-evil-name-.md');
    expect(safeFilename('  hello world  ')).toBe('hello-world');
  });

  test('falls back to export when the name is empty or only unsafe characters', () => {
    expect(safeFilename('')).toBe('export');
    expect(safeFilename('///')).toBe('export');
  });

  test('caps the length at 80 characters', () => {
    expect(safeFilename('a'.repeat(200)).length).toBe(80);
  });
});
