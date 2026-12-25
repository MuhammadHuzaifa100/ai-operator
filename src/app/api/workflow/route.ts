import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { jobs } from '@/db/schema';
import { runWorkflow } from '@/ai/run';
import { currentActor, ensureActor, errorMessage, fail, loginRequired, readJson, trialBlocked } from '@/lib/api';
import { truncate } from '@/lib/format';
import { ndjsonStream } from '@/lib/stream';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Plan and run a multi-step job. Streams: job → step/plan/delta/tool* → done | error. */
export async function POST(req: Request) {
  const actor = await ensureActor();
  if (!actor) return fail('Not signed in.', 401);
  if (await trialBlocked(actor)) return loginRequired();
  const user = actor.user;
  const body = await readJson(req);
  const goal = typeof body.goal === 'string' ? body.goal.trim() : '';
  const documentIds = Array.isArray(body.documentIds)
    ? body.documentIds.filter((x): x is string => typeof x === 'string')
    : [];

  if (!goal) return fail('Describe the goal first.', 400);
  if (goal.length > 1000) return fail('Keep the goal under 1000 characters.', 400);
  if (documentIds.length === 0) return fail('Pick at least one document for this job.', 400);

  const db = getDb();
  return ndjsonStream(async (emit) => {
    let jobId: string | null = null;
    try {
      const [job] = await db
        .insert(jobs)
        .values({
          userId: user.id,
          type: 'workflow',
          status: 'running',
          goal,
          title: truncate(goal, 80),
        })
        .returning({ id: jobs.id });
      jobId = job.id;
      emit({ type: 'job', jobId });
      await runWorkflow({
        userId: user.id,
        jobId,
        goal,
        documentIds,
        emit: (e) => emit(e),
      });
    } catch (e) {
      const message = errorMessage(e);
      if (jobId) {
        await db
          .update(jobs)
          .set({ status: 'failed', error: message, finishedAt: new Date() })
          .where(eq(jobs.id, jobId));
      }
      emit({ type: 'error', message, jobId });
    }
  });
}
