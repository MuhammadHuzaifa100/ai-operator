import { and, desc, eq, sql } from 'drizzle-orm';
import { AskView } from '@/components/ask/AskView';
import { ErrorPanel } from '@/components/ErrorPanel';
import { getDb } from '@/db';
import { chunks, documents, jobs } from '@/db/schema';
import { errorMessage } from '@/lib/api';
import { getPageActor } from '@/lib/guest';
import type { AskHistoryItem, AskResultLite, DocLite } from '@/lib/ui-types';

export const dynamic = 'force-dynamic';

export default async function AskPage() {
  const actor = await getPageActor().catch(() => null);
  if (!actor) return <AskView initialDocuments={[]} initialHistory={[]} />;
  const user = actor.user;

  try {
    const db = getDb();
    const docRows = await db
      .select({
        id: documents.id,
        name: documents.name,
        kind: documents.kind,
        status: documents.status,
        size: documents.size,
        error: documents.error,
        isSample: documents.isSample,
        createdAt: documents.createdAt,
        chunkCount: sql<string>`(select count(*) from ${chunks} where ${chunks.documentId} = ${documents.id})`,
      })
      .from(documents)
      .where(and(eq(documents.userId, user.id), eq(documents.isEval, false)))
      .orderBy(desc(documents.createdAt))
      .limit(100);

    const historyRows = await db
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

    const docs: DocLite[] = docRows.map((d) => ({
      id: d.id,
      name: d.name,
      kind: d.kind,
      status: d.status,
      size: d.size,
      error: d.error,
      chunkCount: Number(d.chunkCount),
      isSample: d.isSample,
      createdAt: d.createdAt.toISOString(),
    }));

    const history: AskHistoryItem[] = historyRows.reverse().map((r) => ({
      id: r.id,
      question: r.question,
      status: r.status,
      answer: r.answer,
      result: (r.result as AskResultLite | null) ?? null,
      error: r.error,
      createdAt: r.createdAt.toISOString(),
    }));

    return <AskView initialDocuments={docs} initialHistory={history} />;
  } catch (e) {
    return <ErrorPanel title="Could not load Ask" message={errorMessage(e)} />;
  }
}
