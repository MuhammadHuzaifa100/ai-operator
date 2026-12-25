import { and, desc, eq, sql } from 'drizzle-orm';
import { answerQuestion } from '@/ai/answer';
import { getDb } from '@/db';
import { jobs, runs, steps as stepsTable } from '@/db/schema';
import { currentActor, ensureActor, errorMessage, fail, loginRequired, ok, readJson, trialBlocked } from '@/lib/api';
import { userFacingError } from '@/lib/errors';
import { truncate } from '@/lib/format';
import { ndjsonStream } from '@/lib/stream';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/** Past ask jobs for the chat thread. */
export async function GET() {
  const actor = await currentActor();
  if (!actor) return fail('Not signed in.', 401);
  const user = actor.user;
  try {
    const rows = await getDb()
      .select({
        id: jobs.id,
        question: jobs.goal,
        status: jobs.status,
        answer: jobs.output,
        result: jobs.result,
        error: jobs.error,
        createdAt: jobs.createdAt,
      })
      .from(jobs)
      .where(and(eq(jobs.userId, user.id), eq(jobs.type, 'ask'), eq(jobs.isEval, false)))
      .orderBy(desc(jobs.createdAt))
      .limit(30);
    return ok({ history: rows.reverse() });
  } catch (e) {
    return fail(errorMessage(e), 500);
  }
}

/** Ask a question. Streams: job → step → delta* → done | error. */
export async function POST(req: Request) {
  const actor = await ensureActor();
  if (!actor) return fail('Not signed in.', 401);
  if (await trialBlocked(actor)) return loginRequired();
  const user = actor.user;
  const body = await readJson(req);
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (!question) return fail('Type a question first.', 400);
  if (question.length > 2000) return fail('The question is too long (2000 characters max).', 400);

  const db = getDb();
  return ndjsonStream(async (emit) => {
    const t0 = Date.now();
    const [job] = await db
      .insert(jobs)
      .values({
        userId: user.id,
        type: 'ask',
        status: 'running',
        goal: question,
        title: truncate(question, 80),
      })
      .returning({ id: jobs.id });
    emit({ type: 'job', jobId: job.id });

    const [retrieveStep] = await db
      .insert(stepsTable)
      .values({ jobId: job.id, index: 0, title: 'Retrieve chunks', tool: 'retrieve', status: 'running', startedAt: new Date() })
      .returning({ id: stepsTable.id });
    const [answerStep] = await db
      .insert(stepsTable)
      .values({ jobId: job.id, index: 1, title: 'Answer with sources', tool: 'answer', status: 'running', startedAt: new Date() })
      .returning({ id: stepsTable.id });

    emit({ type: 'step', index: 0, status: 'running', title: 'Retrieve chunks', tool: 'retrieve' });
    emit({ type: 'step', index: 1, status: 'running', title: 'Answer with sources', tool: 'answer' });

    try {
      const res = await answerQuestion({
        userId: user.id,
        question,
        jobId: job.id,
        stepId: answerStep.id,
        stream: (text) => emit({ type: 'delta', text }),
      });
      const costRows = await db
        .select({ total: sql<string>`coalesce(sum(${runs.costUsd}), 0)` })
        .from(runs)
        .where(eq(runs.jobId, job.id));
      const jobCostUsd = Number(costRows[0]?.total ?? 0);

      await db
        .update(stepsTable)
        .set({
          status: 'done',
          output: `${res.topChunks.length} chunks checked, best similarity ${
            res.bestSimilarity === null ? 'n/a' : res.bestSimilarity.toFixed(3)
          }${res.refused && res.run.status === 'refused' ? ' (below threshold: refused without a model call)' : ''}`,
          finishedAt: new Date(),
        })
        .where(eq(stepsTable.id, retrieveStep.id));
      await db
        .update(stepsTable)
        .set({ status: 'done', output: res.answer, finishedAt: new Date() })
        .where(eq(stepsTable.id, answerStep.id));

      const result = {
        citations: res.citations,
        refused: res.refused,
        runId: res.run.id,
        runCostUsd: res.run.costUsd,
        bestSimilarity: res.bestSimilarity,
        model: res.run.model,
        promptVersion: res.run.promptVersion,
        tokensIn: res.run.tokensIn,
        tokensOut: res.run.tokensOut,
      };
      await db
        .update(jobs)
        .set({ status: 'done', output: res.answer, result, finishedAt: new Date() })
        .where(eq(jobs.id, job.id));

      emit({
        type: 'done',
        jobId: job.id,
        answer: res.answer,
        citations: res.citations,
        refused: res.refused,
        runId: res.run.id,
        costUsd: jobCostUsd,
        runCostUsd: res.run.costUsd,
        latencyMs: Date.now() - t0,
        model: res.run.model,
        promptVersion: res.run.promptVersion,
        retrievalMs: res.retrievalMs,
        bestSimilarity: res.bestSimilarity,
      });
    } catch (e) {
      const { message, code } = userFacingError(e);
      await db
        .update(stepsTable)
        .set({ status: 'failed', error: message, finishedAt: new Date() })
        .where(eq(stepsTable.id, answerStep.id));
      await db
        .update(stepsTable)
        .set({ status: 'failed', error: 'Stopped before retrieval finished.', finishedAt: new Date() })
        .where(eq(stepsTable.id, retrieveStep.id));
      await db
        .update(jobs)
        .set({ status: 'failed', error: message, finishedAt: new Date() })
        .where(eq(jobs.id, job.id));
      emit({ type: 'error', message, code, jobId: job.id });
    }
  });
}
