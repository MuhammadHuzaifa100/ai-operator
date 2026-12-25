import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { feedback, jobs, runs } from '@/db/schema';
import { currentActor, errorMessage, fail, ok, readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Thumbs up (1) / down (-1) on a run. Clicking the same thumb twice is harmless (upsert). */
export async function POST(req: Request) {
  const actor = await currentActor();
  if (!actor) return fail('Not signed in.', 401);
  const user = actor.user;
  const body = await readJson(req);
  const runId = typeof body.runId === 'string' ? body.runId : '';
  const rating = body.rating === 1 || body.rating === -1 ? body.rating : null;
  if (!runId || rating === null) return fail('Send runId and rating (1 or -1).', 400);

  try {
    const db = getDb();
    const runRows = await db.select({ id: runs.id, userId: runs.userId, jobId: runs.jobId }).from(runs).where(eq(runs.id, runId)).limit(1);
    const run = runRows[0];
    if (!run) return fail('Run not found.', 404);
    let owned = run.userId === user.id;
    if (!owned && run.jobId) {
      const jobRows = await db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.id, run.jobId), eq(jobs.userId, user.id))).limit(1);
      owned = !!jobRows[0];
    }
    if (!owned) return fail('You cannot rate another user\'s run.', 403);

    await db
      .insert(feedback)
      .values({ runId, userId: user.id, rating })
      .onConflictDoUpdate({
        target: [feedback.runId, feedback.userId],
        set: { rating, createdAt: new Date() },
      });
    return ok({ ok: true, runId, rating });
  } catch (e) {
    return fail(errorMessage(e), 500);
  }
}
