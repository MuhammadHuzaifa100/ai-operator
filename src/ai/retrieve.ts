// Retrieval: embed the question, vector-search the user's chunks, return the top K.
import { and, eq, sql } from 'drizzle-orm';
import { config } from '@/config';
import { getDb } from '@/db';
import { chunks, documents } from '@/db/schema';
import { embedTexts } from './embed';

export type RetrievedChunk = {
  chunkId: string;
  documentId: string;
  documentName: string;
  index: number;
  page: number | null;
  section: string | null;
  content: string;
  similarity: number;
};

export async function retrieveChunks(
  userId: string,
  question: string,
  opts: { jobId?: string | null; topK?: number } = {},
): Promise<{ chunks: RetrievedChunk[]; bestSimilarity: number | null }> {
  const topK = opts.topK ?? config.topK;
  const [questionVector] = await embedTexts([question], { jobId: opts.jobId ?? null, userId });
  const literal = `[${questionVector.join(',')}]`;
  const distance = sql<number>`${chunks.embedding} <=> ${literal}::vector`;

  const rows = await getDb()
    .select({
      chunkId: chunks.id,
      documentId: chunks.documentId,
      documentName: documents.name,
      index: chunks.index,
      page: chunks.page,
      section: chunks.section,
      content: chunks.content,
      similarity: sql<number>`1 - (${distance})`,
    })
    .from(chunks)
    .innerJoin(documents, eq(chunks.documentId, documents.id))
    .where(and(eq(documents.userId, userId), sql`${chunks.embedding} is not null`))
    .orderBy(distance)
    .limit(topK);

  const result: RetrievedChunk[] = rows.map((r) => ({
    chunkId: r.chunkId,
    documentId: r.documentId,
    documentName: r.documentName,
    index: r.index,
    page: r.page,
    section: r.section,
    content: r.content,
    similarity: Number(r.similarity),
  }));
  return { chunks: result, bestSimilarity: result.length > 0 ? result[0].similarity : null };
}
