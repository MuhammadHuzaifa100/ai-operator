// The Quality test set: 10 questions with known answers + 10 extraction files with hand-written fields.
// Runs every sample through the SAME code paths as the app (answerQuestion / runExtraction),
// scores them, and writes one row to `evals`.
import fs from 'node:fs';
import path from 'node:path';
import { and, desc, eq, sql } from 'drizzle-orm';
import { answerQuestion } from '@/ai/answer';
import { EXTRACT_SCHEMAS, isSchemaId, runExtraction, type SchemaId } from '@/ai/extract';
import { checkUpload } from '@/ai/guard';
import { getDb } from '@/db';
import { documents, evals, jobs, runs, steps as stepsTable, type EvalFailure, type EvalRow } from '@/db/schema';
import { ingestDocument } from '@/ingest/pipeline';

export type QuestionSample = {
  id: string;
  name: string;
  document: string;
  question: string;
  /** One phrase, or a list of phrases that must all appear in the answer */
  answer: string | string[];
  source: string;
  page?: number;
};

export type ExtractionSample = {
  id: string;
  name: string;
  schema: SchemaId;
  file: string;
  expected: Record<string, unknown>;
};

export type EvalProgress = {
  done: number;
  total: number;
  name: string;
  kind: 'ask' | 'extract';
  passed: boolean;
  detail?: string;
};

// ---------- text matching (pure functions, unit tested) ----------

export function normalizeText(v: string): string {
  return v
    .toLowerCase()
    .replace(/[*`]/g, '')
    .replace(/,/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isContainsMatcher(v: unknown): v is { contains: string[] } {
  return (
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Array.isArray((v as { contains?: unknown }).contains) &&
    (v as { contains: unknown[] }).contains.every((x) => typeof x === 'string')
  );
}

/**
 * Compare one extracted field with its hand-written expected value.
 * - string: equal after normalisation (case, commas, whitespace)
 * - number: equal within 0.01
 * - null: the model must not have invented a value
 * - { contains: [...] }: every phrase must appear in the value
 * - array of strings: same items, order does not matter
 * - array of objects: same length and order, compared field by field
 */
export function matchField(expected: unknown, got: unknown): boolean {
  if (typeof expected === 'string') {
    if (typeof got !== 'string' && typeof got !== 'number') return false;
    return normalizeText(String(got)) === normalizeText(expected);
  }
  if (expected === null) {
    return got === null || got === undefined || (typeof got === 'string' && got.trim() === '');
  }
  if (typeof expected === 'number') {
    const n = typeof got === 'number' ? got : typeof got === 'string' ? Number(got.replace(/[^0-9.-]/g, '')) : NaN;
    return Number.isFinite(n) && Math.abs(n - expected) < 0.01;
  }
  if (isContainsMatcher(expected)) {
    if (typeof got !== 'string' && typeof got !== 'number') return false;
    const h = normalizeText(String(got));
    return expected.contains.every((term) => h.includes(normalizeText(term)));
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(got)) return false;
    if (expected.every((e) => typeof e === 'string')) {
      if (got.length !== expected.length) return false;
      const g = got.map((x) => (typeof x === 'string' ? normalizeText(x) : `\u0000${JSON.stringify(x)}`)).sort();
      const e = (expected as string[]).map((x) => normalizeText(x)).sort();
      return e.every((x, i) => x === g[i]);
    }
    if (got.length !== expected.length) return false;
    return expected.every((e, i) => matchField(e, got[i]));
  }
  if (expected && typeof expected === 'object') {
    if (!got || typeof got !== 'object' || Array.isArray(got)) return false;
    return Object.entries(expected as Record<string, unknown>).every(([k, v]) =>
      matchField(v, (got as Record<string, unknown>)[k]),
    );
  }
  return false;
}

/** Score one "ask" answer: all expected phrases present AND the cited source (file + page) is right. */
export function scoreAskSample(
  sample: Pick<QuestionSample, 'answer' | 'source' | 'page'>,
  result: { refused: boolean; answer: string; citations: { documentName: string; page: number | null }[] },
): { ok: boolean; reason: string } {
  if (result.refused) return { ok: false, reason: 'answered "I don\'t know"' };
  const phrases = Array.isArray(sample.answer) ? sample.answer : [sample.answer];
  const normalized = normalizeText(result.answer);
  const missing = phrases.filter((p) => !normalized.includes(normalizeText(p)));
  if (missing.length > 0) return { ok: false, reason: `answer is missing: ${missing.join(', ')}` };
  const cited = result.citations.some(
    (c) => c.documentName === sample.source && (sample.page == null || c.page === sample.page),
  );
  if (!cited) {
    return { ok: false, reason: `not cited: expected ${sample.source}${sample.page ? ` page ${sample.page}` : ''}` };
  }
  return { ok: true, reason: '' };
}

// ---------- data loading ----------

function readJsonl<T>(file: string): T[] {
  const full = path.join(process.cwd(), 'src', 'evals', file);
  return fs
    .readFileSync(full, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l) as T);
}

export function loadQuestionSamples(): QuestionSample[] {
  return readJsonl<QuestionSample>('questions.jsonl');
}

export function loadExtractionSamples(): ExtractionSample[] {
  return readJsonl<ExtractionSample>('extractions.jsonl');
}

async function getJobCost(jobId: string): Promise<number> {
  const rows = await getDb()
    .select({ total: sql<string>`coalesce(sum(${runs.costUsd}), 0)` })
    .from(runs)
    .where(eq(runs.jobId, jobId));
  return Number(rows[0]?.total ?? 0);
}

/** Make sure a sample file is ingested for this user (once). Returns the document id. */
async function ensureEvalDocument(userId: string, file: string, subdir: '' | 'extract'): Promise<string> {
  const db = getDb();
  const existing = await db
    .select({ id: documents.id, status: documents.status })
    .from(documents)
    .where(and(eq(documents.userId, userId), eq(documents.name, file), eq(documents.isEval, true)))
    .orderBy(desc(documents.createdAt))
    .limit(1);
  if (existing[0]?.status === 'ready') return existing[0].id;
  if (existing[0]) await db.delete(documents).where(eq(documents.id, existing[0].id));

  const full = path.join(process.cwd(), 'samples', subdir, file);
  if (!fs.existsSync(full)) throw new Error(`Sample file missing: samples/${subdir ? subdir + '/' : ''}${file}`);
  const bytes = fs.readFileSync(full);
  const chk = checkUpload({ name: file, type: '', size: bytes.length });
  if (!chk.ok) throw new Error(`${file}: ${chk.message}`);
  const res = await ingestDocument({
    userId,
    name: file,
    mime: chk.mime,
    kind: chk.kind,
    bytes,
    isEval: true,
  });
  if (res.status !== 'ready') throw new Error(`${file}: ${res.error ?? 'could not be ingested'}`);
  return res.documentId;
}

// ---------- the runner ----------

export async function runEvalSet(opts: {
  userId: string;
  onProgress?: (p: EvalProgress) => void;
}): Promise<EvalRow> {
  const db = getDb();
  const questions = loadQuestionSamples();
  const extractions = loadExtractionSamples().filter((e) => isSchemaId(e.schema));
  const total = questions.length + extractions.length;

  const failures: EvalFailure[] = [];
  let passed = 0;
  let latencySum = 0;
  let costSum = 0;
  let done = 0;

  // Ingest every sample file first so upload time is not counted in the per-job latency.
  const files = new Set<string>([...questions.map((q) => q.document), ...extractions.map((e) => e.file)]);
  for (const file of files) {
    const isExtractOnly = !questions.some((q) => q.document === file);
    await ensureEvalDocument(opts.userId, file, isExtractOnly ? 'extract' : '');
  }

  // ----- the 10 ask samples -----
  for (const q of questions) {
    const t0 = Date.now();
    const [job] = await db
      .insert(jobs)
      .values({
        userId: opts.userId,
        type: 'ask',
        status: 'running',
        goal: q.question,
        title: `Eval · ${q.name}`,
        isEval: true,
      })
      .returning({ id: jobs.id });
    const [step] = await db
      .insert(stepsTable)
      .values({ jobId: job.id, index: 0, title: 'Answer', tool: 'answer', status: 'running', startedAt: new Date() })
      .returning({ id: stepsTable.id });

    let ok = false;
    let reason = '';
    let got = '';
    try {
      const res = await answerQuestion({ userId: opts.userId, question: q.question, jobId: job.id, stepId: step.id });
      got = res.answer;
      const scored = scoreAskSample(q, res);
      ok = scored.ok;
      reason = scored.reason;
      await db
        .update(stepsTable)
        .set({ status: 'done', output: res.answer, finishedAt: new Date() })
        .where(eq(stepsTable.id, step.id));
      await db
        .update(jobs)
        .set({
          status: 'done',
          output: res.answer,
          result: { citations: res.citations, refused: res.refused, runId: res.run.id, bestSimilarity: res.bestSimilarity },
          finishedAt: new Date(),
        })
        .where(eq(jobs.id, job.id));
    } catch (e) {
      reason = `error: ${e instanceof Error ? e.message : String(e)}`;
      await db
        .update(stepsTable)
        .set({ status: 'failed', error: reason, finishedAt: new Date() })
        .where(eq(stepsTable.id, step.id));
      await db
        .update(jobs)
        .set({ status: 'failed', error: reason, finishedAt: new Date() })
        .where(eq(jobs.id, job.id));
    }

    const latency = Date.now() - t0;
    const cost = await getJobCost(job.id);
    latencySum += latency;
    costSum += cost;
    done++;
    if (ok) passed++;
    else {
      failures.push({
        name: `${q.id} · ${q.name}`,
        kind: 'ask',
        reason,
        expected: Array.isArray(q.answer) ? q.answer.join(' … ') : q.answer,
        got: got.slice(0, 400) || '(no answer)',
      });
    }
    opts.onProgress?.({ done, total, name: `${q.id} · ${q.name}`, kind: 'ask', passed: ok, detail: ok ? undefined : reason });
  }

  // ----- the 10 extract samples -----
  for (const e of extractions) {
    const t0 = Date.now();
    const def = EXTRACT_SCHEMAS[e.schema];
    const [job] = await db
      .insert(jobs)
      .values({
        userId: opts.userId,
        type: 'extract',
        status: 'running',
        goal: `${def.label} · ${e.file}`,
        title: `Eval · ${e.name}`,
        isEval: true,
      })
      .returning({ id: jobs.id });
    const [step] = await db
      .insert(stepsTable)
      .values({ jobId: job.id, index: 0, title: 'Extract fields', tool: 'extract', status: 'running', startedAt: new Date() })
      .returning({ id: stepsTable.id });

    let ok = false;
    let reason = '';
    let gotText = '';
    try {
      const docId = await ensureEvalDocument(opts.userId, e.file, 'extract');
      const res = await runExtraction({
        userId: opts.userId,
        documentId: docId,
        schemaId: e.schema,
        jobId: job.id,
        stepId: step.id,
      });
      gotText = res.raw;
      const mismatches: { key: string; expected: unknown; got: unknown }[] = [];
      for (const col of def.columns) {
        const expected = e.expected[col.key] ?? null;
        const got = res.data[col.key] ?? null;
        if (!matchField(expected, got)) mismatches.push({ key: col.key, expected, got });
      }
      if (mismatches.length === 0) {
        ok = true;
      } else {
        reason = `fields differ: ${mismatches.map((m) => m.key).join(', ')}`;
        for (const m of mismatches) {
          failures.push({
            name: `${e.id} · ${m.key}`,
            kind: 'extract',
            reason: `expected ${JSON.stringify(m.expected)}, got ${JSON.stringify(m.got)}`,
            expected: JSON.stringify(m.expected),
            got: JSON.stringify(m.got),
          });
        }
      }
      await db
        .update(stepsTable)
        .set({ status: 'done', output: JSON.stringify(res.data), finishedAt: new Date() })
        .where(eq(stepsTable.id, step.id));
      await db
        .update(jobs)
        .set({
          status: 'done',
          output: JSON.stringify(res.data),
          result: { schema: e.schema, rows: res.rows, runId: res.run.id, file: e.file },
          finishedAt: new Date(),
        })
        .where(eq(jobs.id, job.id));
    } catch (err) {
      reason = `error: ${err instanceof Error ? err.message : String(err)}`;
      await db
        .update(stepsTable)
        .set({ status: 'failed', error: reason, finishedAt: new Date() })
        .where(eq(stepsTable.id, step.id));
      await db
        .update(jobs)
        .set({ status: 'failed', error: reason, finishedAt: new Date() })
        .where(eq(jobs.id, job.id));
      failures.push({ name: `${e.id} · extraction`, kind: 'extract', reason, got: gotText.slice(0, 400) || undefined });
    }

    const latency = Date.now() - t0;
    const cost = await getJobCost(job.id);
    latencySum += latency;
    costSum += cost;
    done++;
    if (ok) passed++;
    opts.onProgress?.({ done, total, name: `${e.id} · ${e.name}`, kind: 'extract', passed: ok, detail: ok ? undefined : reason });
  }

  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const [row] = await db
    .insert(evals)
    .values({
      userId: opts.userId,
      name: `Test set · ${stamp} UTC`,
      total,
      passed,
      avgLatencyMs: Math.round(latencySum / Math.max(1, total)),
      avgCostUsd: costSum / Math.max(1, total),
      failures,
    })
    .returning();

  return row;
}
