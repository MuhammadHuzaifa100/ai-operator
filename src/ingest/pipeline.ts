// Upload → parse → chunk → embed → store. Used by the upload API, the seed script, evals and workflow output.
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { chunks, documents } from '@/db/schema';
import { embedTexts } from '@/ai/embed';
import type { FileKind } from '@/ai/guard';
import { chunkDocument } from './chunk';
import { parsePdf, parseTextFile, type ParsedPage } from './parse';

export type IngestResult = { documentId: string; chunks: number; status: 'ready' | 'failed'; error?: string };

export async function ingestDocument(opts: {
  userId: string;
  name: string;
  mime: string;
  kind: FileKind;
  bytes: Buffer;
  isSample?: boolean;
  isEval?: boolean;
  jobId?: string | null;
  /** Skip parsing: text is already known (used for generated workflow documents). */
  knownPages?: ParsedPage[];
}): Promise<IngestResult> {
  const db = getDb();

  let pages: ParsedPage[] = [];
  let text: string | null = null;
  let parseError: string | null = null;

  if (opts.knownPages) {
    pages = opts.knownPages;
    text = pages.map((p) => p.text).filter(Boolean).join('\n\n');
  } else if (opts.kind === 'pdf') {
    try {
      const parsed = await parsePdf(new Uint8Array(opts.bytes));
      pages = parsed.pages;
      text = parsed.text;
    } catch (e) {
      parseError = `Could not parse the PDF: ${e instanceof Error ? e.message : String(e)}`;
    }
  } else if (opts.kind === 'text' || opts.kind === 'markdown') {
    const parsed = parseTextFile(new Uint8Array(opts.bytes), opts.kind);
    pages = parsed.pages;
    text = parsed.text;
  }
  // images: no text extraction. The bytes are kept for vision extraction.

  const [doc] = await db
    .insert(documents)
    .values({
      userId: opts.userId,
      name: opts.name,
      mime: opts.mime,
      size: opts.bytes.length,
      kind: opts.kind,
      status: 'processing',
      text,
      rawBase64: opts.kind === 'image' ? opts.bytes.toString('base64') : null,
      isSample: opts.isSample ?? false,
      isEval: opts.isEval ?? false,
    })
    .returning({ id: documents.id });
  const documentId = doc.id;

  const markFailed = async (error: string): Promise<IngestResult> => {
    await db.update(documents).set({ status: 'failed', error }).where(eq(documents.id, documentId));
    return { documentId, chunks: 0, status: 'failed', error };
  };

  if (opts.kind === 'image') {
    await db.update(documents).set({ status: 'ready' }).where(eq(documents.id, documentId));
    return { documentId, chunks: 0, status: 'ready' };
  }

  if (parseError) return markFailed(parseError);
  if (!text || !text.trim()) {
    return markFailed('No text was found in this file. Scanned PDFs are not supported.');
  }

  const sourceChunks = chunkDocument(pages, opts.kind);
  if (sourceChunks.length === 0) return markFailed('No text was found in this file.');

  try {
    const vectors = await embedTexts(
      sourceChunks.map((c) => c.content),
      { jobId: opts.jobId ?? null, userId: opts.userId },
    );
    const rows = sourceChunks.map((c, i) => ({
      documentId,
      index: c.index,
      page: c.page,
      section: c.section,
      content: c.content,
      tokens: c.tokens,
      embedding: vectors[i],
    }));
    for (let i = 0; i < rows.length; i += 100) {
      await db.insert(chunks).values(rows.slice(i, i + 100));
    }
    await db.update(documents).set({ status: 'ready', error: null }).where(eq(documents.id, documentId));
    return { documentId, chunks: rows.length, status: 'ready' };
  } catch (e) {
    return markFailed(e instanceof Error ? e.message : String(e));
  }
}
