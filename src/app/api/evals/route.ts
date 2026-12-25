import { currentUser, fail } from '@/lib/api';
import { userFacingError } from '@/lib/errors';
import { runEvalSet } from '@/evals/run';
import { ndjsonStream } from '@/lib/stream';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Run the fixed 20-sample test set. Streams: start → progress* → done | error. */
export async function POST() {
  const user = await currentUser();
  if (!user) return fail('Not signed in.', 401);

  return ndjsonStream(async (emit) => {
    emit({ type: 'start', total: 20 });
    try {
      const row = await runEvalSet({
        userId: user.id,
        onProgress: (p) => emit({ type: 'progress', ...p }),
      });
      emit({ type: 'done', eval: row });
    } catch (e) {
      emit({ type: 'error', message: userFacingError(e).message });
    }
  });
}
