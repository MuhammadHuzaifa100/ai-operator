import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'bun:test';
import { chunkDocument } from '@/ingest/chunk';
import { normalizeText, parsePdf, parseTextFile } from '@/ingest/parse';

describe('parse: text files', () => {
  test('decodes UTF-8 and normalises line endings', () => {
    const bytes = new TextEncoder().encode('Line one\r\nLine two\r\n\r\n\r\n\r\nEnd  here');
    const { pages, text } = parseTextFile(bytes, 'text');
    expect(pages.length).toBe(1);
    expect(text).toBe('Line one\nLine two\n\nEnd here');
  });

  test('normalizeText strips null bytes, trailing spaces and extra blank lines', () => {
    expect(normalizeText('a\u0000b  \n\n\n\n c  ')).toBe('ab\n\n c');
  });
});

describe('parse: sample PDFs', () => {
  const read = (name: string) => new Uint8Array(fs.readFileSync(path.join(process.cwd(), 'samples', name)));

  test('resume.pdf parses into 2 pages with the right text on each page', async () => {
    const parsed = await parsePdf(read('resume.pdf'));
    expect(parsed.pages.length).toBe(2);
    expect(parsed.pages[0].page).toBe(1);
    expect(parsed.pages[0].text).toContain('AYESHA KHAN');
    expect(parsed.pages[0].text).toContain('ayesha.khan@example.com');
    expect(parsed.pages[1].page).toBe(2);
    expect(parsed.pages[1].text).toContain('University of the Punjab');
    expect(parsed.pages[1].text).not.toContain('ayesha.khan@example.com');
  });

  test('q3-ops-report.pdf parses into 3 pages; key metrics are on page 2', async () => {
    const parsed = await parsePdf(read('q3-ops-report.pdf'));
    expect(parsed.pages.length).toBe(3);
    expect(parsed.pages[1].text).toContain('94.2%');
    expect(parsed.pages[2].text).toContain('Karachi');
  });

  test('invoice-2048.pdf keeps the total on page 1', async () => {
    const parsed = await parsePdf(read('invoice-2048.pdf'));
    expect(parsed.pages.length).toBe(1);
    expect(parsed.pages[0].text).toContain('$4,622.40');
    expect(parsed.pages[0].text).toContain('INV-2048');
  });

  test('PDF chunks carry the page they came from', async () => {
    const parsed = await parsePdf(read('q3-ops-report.pdf'));
    const chunks = chunkDocument(parsed.pages, 'pdf');
    expect(chunks.map((c) => c.page)).toEqual([1, 2, 3]);
  });

  test('a non-PDF file passed to parsePdf throws instead of returning garbage', async () => {
    await expect(parsePdf(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow();
  });
});
