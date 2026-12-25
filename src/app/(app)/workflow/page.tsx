import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { ErrorPanel } from '@/components/ErrorPanel';
import { WorkflowView } from '@/components/workflow/WorkflowView';
import { getDb } from '@/db';
import { documents, jobs, runs, steps as stepsTable } from '@/db/schema';
import { errorMessage } from '@/lib/api';
import { getPageActor } from '@/lib/guest';
import type { DocLite } from '@/lib/ui-types';

export const dynamic = 'force-dynamic';

export type PastStep = {
  index: number;
  title: string;
  tool: string;
  status: string;
  output: string | null;
  error: string | null;
};

export type PastWorkflowJob = {
  id: string;
  title: string;
  goal: string;
  status: string;
  output: string | null;
  error: string | null;
  createdAt: string;
  steps: PastStep[];
  documentId: string | null;
  costUsd: number;
};

export default async function WorkflowPage() {
  const actor = await getPageActor().catch(() => null);
  if (!actor) return <WorkflowView documents={[]} past={[]} />;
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
        createdAt: documents.createdAt,
      })
      .from(documents)
      .where(and(eq(documents.userId, user.id), eq(documents.isEval, false)))
      .orderBy(desc(documents.createdAt))
      .limit(100);

    const docs: DocLite[] = docRows
      .filter((d) => d.status === 'ready' && d.kind !== 'image')
      .map((d) => ({
        id: d.id,
        name: d.name,
        kind: d.kind,
        status: d.status,
        size: d.size,
        error: d.error,
        chunkCount: 0,
        createdAt: d.createdAt.toISOString(),
      }));

    const jobRows = await db
      .select({
        id: jobs.id,
        title: jobs.title,
        goal: jobs.goal,
        status: jobs.status,
        output: jobs.output,
        error: jobs.error,
        result: jobs.result,
        createdAt: jobs.createdAt,
        cost: sql<string>`(select coalesce(sum(${runs.costUsd}), 0) from ${runs} where ${runs.jobId} = ${jobs.id})`,
      })
      .from(jobs)
      .where(and(eq(jobs.userId, user.id), eq(jobs.type, 'workflow'), eq(jobs.isEval, false)))
      .orderBy(desc(jobs.createdAt))
      .limit(8);

    const stepRows = jobRows.length
      ? await db
          .select({
            jobId: stepsTable.jobId,
            index: stepsTable.index,
            title: stepsTable.title,
            tool: stepsTable.tool,
            status: stepsTable.status,
            output: stepsTable.output,
            error: stepsTable.error,
          })
          .from(stepsTable)
          .where(
            inArray(
              stepsTable.jobId,
              jobRows.map((j) => j.id),
            ),
          )
          .orderBy(stepsTable.index)
      : [];

    const past: PastWorkflowJob[] = jobRows.map((j) => {
      const result = (j.result ?? null) as { documentId?: string | null } | null;
      return {
        id: j.id,
        title: j.title || j.goal,
        goal: j.goal,
        status: j.status,
        output: j.output,
        error: j.error,
        createdAt: j.createdAt.toISOString(),
        costUsd: Number(j.cost),
        documentId: result?.documentId ?? null,
        steps: stepRows
          .filter((s) => s.jobId === j.id)
          .map((s) => ({ index: s.index, title: s.title, tool: s.tool, status: s.status, output: s.output, error: s.error })),
      };
    });

    return <WorkflowView documents={docs} past={past} />;
  } catch (e) {
    return <ErrorPanel title="Could not load Workflow" message={errorMessage(e)} />;
  }
}
