// Parse uploaded files into plain text, page by page (PDF) or as one block (text / markdown).
import { extractText, getDocumentProxy } from 'unpdf';

export type ParsedPage = { page: number; text: string };

export function normalizeText(text: string): string {
  return text
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export async function parsePdf(bytes: Uint8Array): Promise<{ pages: ParsedPage[]; text: string }> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const result = await extractText(pdf, { mergePages: false });
  const pageTexts: string[] = Array.isArray(result.text) ? result.text : [String(result.text)];
  const pages: ParsedPage[] = pageTexts.map((t, i) => ({ page: i + 1, text: normalizeText(t) }));
  return { pages, text: pages.map((p) => p.text).filter(Boolean).join('\n\n') };
}

export function parseTextFile(bytes: Uint8Array, _kind: 'text' | 'markdown'): { pages: ParsedPage[]; text: string } {
  const text = normalizeText(new TextDecoder('utf-8').decode(bytes));
  return { pages: [{ page: 1, text }], text };
}
