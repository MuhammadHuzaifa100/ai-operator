import { getDb } from '@/db';
import { feedback } from '@/db/schema';
import { currentUser, errorMessage, fail, ok, readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Thumbs up (1) / down (-1) on a run. Clicking the same thumb twice is harmless (upsert). */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return fail('Not signed in.', 401);
  const body = await readJson(req);
  const runId = typeof body.runId === 'string' ? body.runId : '';
  const rating = body.rating === 1 || body.rating === -1 ? body.rating : null;
  if (!runId || rating === null) return fail('Send runId and rating (1 or -1).', 400);

  try {
    await getDb()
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
