// Ask: retrieval + citation-checked answer over the user's documents.
import { config } from '@/config';
import { callModel, logRefusal, type RunMeta } from './client';
import { isWeakMatch } from './guard';
import { retrieveChunks, type RetrievedChunk } from './retrieve';

export type Citation = {
  n: number;
  chunkId: string;
  documentId: string;
  documentName: string;
  page: number | null;
  section: string | null;
  content: string;
  similarity: number;
};

export type AnswerResult = {
  refused: boolean;
  answer: string;
  citations: Citation[];
  run: RunMeta;
  retrievalMs: number;
  bestSimilarity: number | null;
  topChunks: RetrievedChunk[];
};

export const DONT_KNOW = "I don't know. I could not find this in your documents.";

/** Number the chunks [1]..[6] so the model can cite them by id. */
export function buildSourceBlock(found: RetrievedChunk[]): string {
  return found
    .map((c, i) => {
      const where = c.page ? `page ${c.page}` : c.section ? `section: ${c.section}` : `part ${c.index + 1}`;
      return `[${i + 1}] ${c.documentName} (${where})\n${c.content}`;
    })
    .join('\n\n---\n\n');
}

/** Split "answer ... SOURCES: [1], [3]" into the answer text and the cited chunk numbers. */
export function parseAnswer(text: string): { answer: string; sources: number[] } {
  const lines = text.split('\n');
  let sourceLine = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^\s*\**SOURCES\**:/i.test(lines[i])) {
      sourceLine = i;
      break;
    }
  }
  let sources: number[] = [];
  if (sourceLine >= 0) {
    const line = lines[sourceLine];
    const bracketed = [...line.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
    sources = bracketed.length > 0 ? bracketed : [...line.matchAll(/\d+/g)].map((m) => Number(m[0]));
    lines.splice(sourceLine, 1);
  }
  const answer = lines.join('\n').trim();
  if (sources.length === 0) {
    sources = [...answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
  }
  sources = [...new Set(sources)].filter((n) => Number.isFinite(n));
  return { answer, sources };
}

export function isDontKnowAnswer(answer: string): boolean {
  return /^\s*i\s*(don'?t|do not)\s*know\b/i.test(answer.replace(/\*\*/g, '').trim());
}

export async function answerQuestion(opts: {
  userId: string;
  question: string;
  jobId: string;
  stepId: string | null;
  stream?: (text: string) => void;
}): Promise<AnswerResult> {
  const t0 = Date.now();
  const { chunks: found, bestSimilarity } = await retrieveChunks(opts.userId, opts.question, { jobId: opts.jobId });
  const retrievalMs = Date.now() - t0;

  // Guard: weak match → "I don't know" with no model call (saved as a refused run).
  if (isWeakMatch(bestSimilarity)) {
    const run = await logRefusal({
      jobId: opts.jobId,
      stepId: opts.stepId,
      userId: opts.userId,
      promptVersion: config.prompts.answer,
      latencyMs: retrievalMs,
      note: `Weak match: best similarity ${bestSimilarity === null ? 'n/a' : bestSimilarity.toFixed(3)} (threshold ${config.minScore}). Refused without a model call.`,
    });
    return { refused: true, answer: DONT_KNOW, citations: [], run, retrievalMs, bestSimilarity, topChunks: found };
  }

  const userMessage = `Question: ${opts.question}\n\nSource chunks:\n\n${buildSourceBlock(found)}`;
  const res = await callModel({
    promptVersion: config.prompts.answer,
    messages: [{ role: 'user', content: userMessage }],
    stream: opts.stream,
    jobId: opts.jobId,
    stepId: opts.stepId,
    userId: opts.userId,
  });

  const { answer, sources } = parseAnswer(res.text);
  if (isDontKnowAnswer(answer)) {
    return { refused: true, answer: DONT_KNOW, citations: [], run: res.run, retrievalMs, bestSimilarity, topChunks: found };
  }

  // Parse the ids, look them up, keep only the ones that exist.
  const citations: Citation[] = sources
    .filter((n) => n >= 1 && n <= found.length)
    .map((n) => {
      const c = found[n - 1];
      return {
        n,
        chunkId: c.chunkId,
        documentId: c.documentId,
        documentName: c.documentName,
        page: c.page,
        section: c.section,
        content: c.content,
        similarity: c.similarity,
      };
    });

  return { refused: false, answer, citations, run: res.run, retrievalMs, bestSimilarity, topChunks: found };
}
