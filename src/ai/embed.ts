import { config } from '@/config';
import { getDb } from '@/db';
import { runs } from '@/db/schema';
import { computeCost, estimateTokens } from './cost';
import { getClient } from './client';

const BATCH = 64;

/**
 * Embed texts with the configured embedding model.
 * Every call is written to `runs` (prompt_version = "embed") so the Runs page shows embedding cost too.
 */
export async function embedTexts(texts: string[], ctx: { jobId?: string | null; userId?: string | null } = {}): Promise<number[][]> {
  if (texts.length === 0) return [];
  const client = getClient();
  const userId = ctx.userId ?? null;
  const started = Date.now();
  const out: number[][] = [];
  let tokensIn = 0;
  let status: 'ok' | 'error' = 'ok';
  let error: string | null = null;

  try {
    for (let i = 0; i < texts.length; i += BATCH) {
      const batch = texts.slice(i, i + BATCH).map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 8000) || '.');
      // Ask for the size the database column expects. OpenAI's default is 1536; models with other defaults
      // (for example gemini-embedding-001 at 3072) need this to return 1536 numbers.
      const res = await client.embeddings.create({
        model: config.embedModel,
        input: batch,
        dimensions: config.embeddingDims,
      });
      const sorted = [...res.data].sort((a, b) => a.index - b.index);
      for (const d of sorted) out.push(d.embedding as number[]);
      tokensIn += res.usage?.prompt_tokens ?? batch.reduce((n, t) => n + estimateTokens(t), 0);
    }
    if (out.length !== texts.length) {
      throw new Error(`Embedding count mismatch: got ${out.length}, expected ${texts.length}.`);
    }
    for (const v of out) {
      if (v.length !== config.embeddingDims) {
        throw new Error(
          `Embedding size ${v.length} does not match the database vector size ${config.embeddingDims}. Use an embedding model with ${config.embeddingDims} dimensions (default: text-embedding-3-small).`,
        );
      }
    }
    return out;
  } catch (e) {
    status = 'error';
    error = e instanceof Error ? e.message : String(e);
    throw e;
  } finally {
    const latencyMs = Date.now() - started;
    const costUsd = computeCost(config.embedModel, tokensIn, 0);
    try {
      await getDb().insert(runs).values({ userId, jobId: ctx.jobId ?? null, stepId: null, model: config.embedModel, promptVersion: 'embed', tokensIn, tokensOut: 0, costUsd, latencyMs, status, error, rawOutput: null } as never);
    } catch (e) {
      console.error('[runs] could not write embedding run:', e);
    }
  }
}
