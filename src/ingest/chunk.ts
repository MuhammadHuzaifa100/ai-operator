// Chunking: about 800 tokens per chunk with ~120 tokens of overlap.
// Token counts are estimated from characters (about 4 characters per token) so chunking needs no tokenizer.
import { config } from '@/config';
import type { ParsedPage } from './parse';

export type SourceChunk = {
  index: number;
  page: number | null;
  section: string | null;
  content: string;
  tokens: number;
};

export function estimateChunkTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

const CHARS_PER_TOKEN = 4;

/** Split markdown into sections at headings so citations can name the section. */
export function splitMarkdownSections(text: string): { section: string | null; text: string }[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: { section: string | null; text: string }[] = [];
  let heading: string | null = null;
  let buf: string[] = [];
  const flush = () => {
    const body = buf.join('\n').trim();
    if (body) out.push({ section: heading, text: body });
    buf = [];
  };
  for (const line of lines) {
    const m = /^(#{1,6})\s+(.*\S)\s*$/.exec(line);
    if (m) {
      flush();
      heading = m[2].trim();
      buf.push(line); // keep the heading line inside the chunk text
    } else {
      buf.push(line);
    }
  }
  flush();
  return out;
}

/**
 * Split text into chunks of about `sizeTokens` tokens with `overlapTokens` of overlap.
 * Chunks break at paragraph boundaries where possible, then at lines / sentences, then hard.
 */
export function chunkText(
  text: string,
  opts: { sizeTokens?: number; overlapTokens?: number } = {},
): string[] {
  const sizeTokens = opts.sizeTokens ?? config.chunkSizeTokens;
  const overlapTokens = opts.overlapTokens ?? config.chunkOverlapTokens;
  const maxChars = sizeTokens * CHARS_PER_TOKEN;
  const overlapChars = Math.min(overlapTokens * CHARS_PER_TOKEN, Math.floor(maxChars / 2));

  const clean = text
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!clean) return [];

  // 1. Break into segments that each fit in one chunk.
  const segments: string[] = [];
  for (const paragraph of clean.split(/\n{2,}/)) {
    const p = paragraph.trim();
    if (!p) continue;
    if (p.length <= maxChars) {
      segments.push(p);
      continue;
    }
    const parts = p.split(/\n|(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
    let buf = '';
    for (const part of parts) {
      if (part.length > maxChars) {
        if (buf) {
          segments.push(buf);
          buf = '';
        }
        for (let i = 0; i < part.length; i += maxChars) segments.push(part.slice(i, i + maxChars));
        continue;
      }
      const candidate = buf ? `${buf} ${part}` : part;
      if (candidate.length > maxChars && buf) {
        segments.push(buf);
        buf = part;
      } else {
        buf = candidate;
      }
    }
    if (buf) segments.push(buf);
  }

  // 2. Pack segments into chunks, carrying a tail of the previous chunk as overlap.
  const chunks: string[] = [];
  let current: string[] = [];
  let currentLen = 0;

  const flush = () => {
    if (current.length === 0) return;
    chunks.push(current.join('\n\n'));
    // Keep the tail segments whose total size fits in the overlap budget.
    const tail: string[] = [];
    let tailLen = 0;
    for (let i = current.length - 1; i >= 0; i--) {
      const segLen = current[i].length + (tail.length > 0 ? 2 : 0);
      if (tailLen + segLen > overlapChars) break;
      tail.unshift(current[i]);
      tailLen += segLen;
    }
    // Never carry the whole chunk forward: that would stall progress.
    if (tail.length === current.length) tail.shift();
    current = tail;
    currentLen = current.join('\n\n').length;
  };

  for (const seg of segments) {
    const addLen = (current.length > 0 ? 2 : 0) + seg.length;
    if (currentLen + addLen > maxChars && current.length > 0) flush();
    current.push(seg);
    currentLen = current.join('\n\n').length;
  }
  if (current.length > 0) chunks.push(current.join('\n\n'));

  return chunks.filter((c) => c.trim().length > 0);
}

/**
 * Turn parsed pages into chunks that remember where they came from:
 * PDF → page number; markdown → section heading; text → none.
 */
export function chunkDocument(
  pages: ParsedPage[],
  kind: 'pdf' | 'text' | 'markdown' | 'image',
  opts: { sizeTokens?: number; overlapTokens?: number } = {},
): SourceChunk[] {
  const out: SourceChunk[] = [];
  if (kind === 'image') return out;

  const add = (content: string, page: number | null, section: string | null) => {
    const tokens = estimateChunkTokens(content);
    if (tokens === 0) return;
    out.push({ index: out.length, page, section, content, tokens });
  };

  if (kind === 'pdf') {
    for (const p of pages) {
      for (const c of chunkText(p.text, opts)) add(c, p.page, null);
    }
  } else if (kind === 'markdown') {
    const full = pages.map((p) => p.text).join('\n\n');
    for (const sec of splitMarkdownSections(full)) {
      for (const c of chunkText(sec.text, opts)) add(c, null, sec.section);
    }
  } else {
    const full = pages.map((p) => p.text).join('\n\n');
    for (const c of chunkText(full, opts)) add(c, null, null);
  }
  return out;
}
