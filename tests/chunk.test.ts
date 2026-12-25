import { describe, expect, test } from 'bun:test';
import { chunkDocument, chunkText, estimateChunkTokens, splitMarkdownSections } from '@/ingest/chunk';

function paragraphs(n: number, wordsPer = 40): string {
  const body = Array.from({ length: wordsPer }, (_, i) => `word${i}`).join(' ');
  return Array.from({ length: n }, (_, i) => `P${i} ${body}`).join('\n\n');
}

describe('chunkText', () => {
  test('empty or whitespace text gives no chunks', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n\n  ')).toEqual([]);
  });

  test('a short text stays in one chunk', () => {
    const out = chunkText('A short note about invoices.');
    expect(out).toEqual(['A short note about invoices.']);
  });

  test('long text splits into chunks of about 800 tokens or less', () => {
    const out = chunkText(paragraphs(60));
    expect(out.length).toBeGreaterThan(2);
    for (const c of out) {
      expect(estimateChunkTokens(c)).toBeLessThanOrEqual(805);
    }
  });

  test('consecutive chunks overlap', () => {
    const out = chunkText(paragraphs(60));
    const tailOfFirst = out[0].slice(-120);
    expect(out[1]).toContain(tailOfFirst);
  });

  test('every chunk is non-empty and covers the first and last paragraph', () => {
    const out = chunkText(paragraphs(40));
    expect(out[0]).toContain('P0 ');
    expect(out[out.length - 1]).toContain('P39 ');
    for (const c of out) expect(c.trim().length).toBeGreaterThan(0);
  });

  test('custom overlap of zero does not repeat text', () => {
    const out = chunkText(paragraphs(30), { sizeTokens: 200, overlapTokens: 0 });
    expect(out.length).toBeGreaterThan(1);
    const firstOfSecond = out[1].split('\n\n')[0];
    expect(out[0]).not.toContain(firstOfSecond);
  });

  test('a single huge paragraph without breaks is hard-split', () => {
    const huge = 'x'.repeat(20000);
    const out = chunkText(huge, { sizeTokens: 100, overlapTokens: 0 });
    expect(out.length).toBeGreaterThanOrEqual(50);
    for (const c of out) expect(c.length).toBeLessThanOrEqual(400);
  });
});

describe('splitMarkdownSections', () => {
  test('tracks the heading above each block', () => {
    const secs = splitMarkdownSections('# Intro\n\nHello there.\n\n## Details\n\nMore text.\n\n## Details\n\nSecond part.');
    expect(secs.map((s) => s.section)).toEqual(['Intro', 'Details', 'Details']);
    expect(secs[0].text).toContain('Hello there.');
    expect(secs[1].text).toContain('More text.');
    expect(secs[2].text).toContain('Second part.');
  });

  test('text before any heading has a null section', () => {
    const secs = splitMarkdownSections('Loose paragraph.\n\n# Title\n\nBody.');
    expect(secs[0].section).toBeNull();
    expect(secs[1].section).toBe('Title');
  });
});

describe('chunkDocument', () => {
  test('PDF pages keep their page number', () => {
    const out = chunkDocument(
      [
        { page: 1, text: 'First page text.' },
        { page: 2, text: 'Second page text.' },
      ],
      'pdf',
    );
    expect(out.length).toBe(2);
    expect(out[0].page).toBe(1);
    expect(out[1].page).toBe(2);
    expect(out.map((c) => c.index)).toEqual([0, 1]);
  });

  test('markdown chunks keep their section heading and have no page', () => {
    const out = chunkDocument([{ page: 1, text: '# Intro\n\nHello.\n\n## Money\n\nTotal is $5.' }], 'markdown');
    expect(out.map((c) => c.section)).toEqual(['Intro', 'Money']);
    expect(out.every((c) => c.page === null)).toBe(true);
  });

  test('plain text has no page and no section', () => {
    const out = chunkDocument([{ page: 1, text: 'Just text.' }], 'text');
    expect(out.length).toBe(1);
    expect(out[0].page).toBeNull();
    expect(out[0].section).toBeNull();
  });

  test('images produce no chunks', () => {
    expect(chunkDocument([{ page: 1, text: 'ignored' }], 'image')).toEqual([]);
  });

  test('token estimates are recorded on each chunk', () => {
    const out = chunkDocument([{ page: 1, text: 'a'.repeat(400) }], 'text');
    expect(out[0].tokens).toBe(100);
  });
});
