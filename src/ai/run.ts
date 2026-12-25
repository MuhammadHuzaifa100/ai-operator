// The workflow step loop: plan → run steps one by one → save each step → save the final document.
// Progress is emitted to the caller so the browser can stream it.
import { and, eq, inArray, sql } from 'drizzle-orm';
import { config } from '@/config';
import { getDb } from '@/db';
import { documents, jobs, runs, steps as stepsTable } from '@/db/schema';
import { makeReadDocumentTool, readDocumentText, type DocForTool } from '@/tools/read_document';
import { summariseStep } from '@/tools/summarise';
import { writeDocumentStep } from '@/tools/write_document';
import { ingestDocument } from '@/ingest/pipeline';
import { slugify } from '@/lib/format';
import { createPlan } from './plan';

export type WorkflowEvent =
  | { type: 'step'; index: number; id: string; status: 'running' | 'done' | 'failed'; tool: string; title: string; output?: string; error?: string }
  | { type: 'plan'; steps: { index: number; title: string; tool: string }[]; dropped: { title: string; tool: string; reason: string }[] }
  | { type: 'delta'; index: number; text: string }
  | { type: 'tool'; index: number; name: string; args: unknown; result: string }
  | { type: 'done'; jobId: string; output: string; documentId: string | null; costUsd: number }
  | { type: 'error'; message: string; code?: string };

export async function getJobCostUsd(jobId: string): Promise<number> {
  const rows = await getDb()
    .select({ total: sql<string>`coalesce(sum(${runs.costUsd}), 0)` })
    .from(runs)
    .where(eq(runs.jobId, jobId));
  return Number(rows[0]?.total ?? 0);
}

const MATERIAL_ITEM_CHARS = 7000;

function buildMaterial(materials: string[], notes: string[] = []): string {
  const all = [...materials, ...notes].join('\n\n');
  return all.length > config.maxMaterialChars ? all.slice(0, config.maxMaterialChars) + '\n[truncated]' : all;
}

export async function runWorkflow(opts: {
  userId: string;
  jobId: string;
  goal: string;
  documentIds: string[];
  emit: (e: WorkflowEvent) => void;
}): Promise<void> {
  const db = getDb();
  const { emit, jobId, userId, goal } = opts;

  const finishJob = async (
    status: 'done' | 'failed',
    patch: { output?: string | null; result?: unknown; error?: string | null },
  ) => {
    await db
      .update(jobs)
      .set({
        status,
        output: patch.output ?? null,
        result: patch.result ?? null,
        error: patch.error ?? null,
        finishedAt: new Date(),
      })
      .where(eq(jobs.id, jobId));
  };

  const docs: DocForTool[] = opts.documentIds.length
    ? await db
        .select({ id: documents.id, name: documents.name, text: documents.text })
        .from(documents)
        .where(and(eq(documents.userId, userId), inArray(documents.id, opts.documentIds)))
    : [];

  if (docs.length === 0) {
    const message = 'Select at least one document for this job.';
    await finishJob('failed', { error: message });
    emit({ type: 'error', message });
    return;
  }
  const docMap = new Map(docs.map((d) => [d.id, d]));

  // ----- step 0: plan -----
  const [planRow] = await db
    .insert(stepsTable)
    .values({ jobId, index: 0, title: 'Plan the job', tool: 'plan', status: 'running', startedAt: new Date() })
    .returning();
  emit({ type: 'step', index: 0, id: planRow.id, status: 'running', tool: 'plan', title: 'Plan the job' });

  let plan;
  try {
    const created = await createPlan({
      goal,
      docs: docs.map((d) => ({ id: d.id, name: d.name, preview: (d.text ?? '').trim() })),
      jobId,
      stepId: planRow.id,
      userId,
    });
    plan = created.plan;
    const planSummary = plan.steps.map((s, i) => `${i + 1}. ${s.title} — ${s.tool}`).join('\n');
    const droppedText = plan.dropped.length
      ? `\nDropped: ${plan.dropped.map((d) => `${d.title} (${d.tool}: ${d.reason})`).join('; ')}`
      : '';
    await db
      .update(stepsTable)
      .set({ status: 'done', output: planSummary + droppedText, finishedAt: new Date() })
      .where(eq(stepsTable.id, planRow.id));
    emit({ type: 'step', index: 0, id: planRow.id, status: 'done', tool: 'plan', title: 'Plan the job', output: planSummary });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await db
      .update(stepsTable)
      .set({ status: 'failed', error: message, finishedAt: new Date() })
      .where(eq(stepsTable.id, planRow.id));
    emit({ type: 'step', index: 0, id: planRow.id, status: 'failed', tool: 'plan', title: 'Plan the job', error: message });
    await finishJob('failed', { error: message });
    emit({ type: 'error', message });
    return;
  }

  // ----- planned steps -----
  const plannedRows = await db
    .insert(stepsTable)
    .values(
      plan.steps.map((s, i) => ({
        jobId,
        index: i + 1,
        title: s.title,
        tool: s.tool,
        status: 'idle',
        input: s.input,
      })),
    )
    .returning();
  emit({
    type: 'plan',
    steps: plannedRows.map((r) => ({ index: r.index, title: r.title, tool: r.tool })),
    dropped: plan.dropped,
  });

  const materials: string[] = [];
  const planForResult = plan.steps.map((s) => ({ title: s.title, tool: s.tool }));

  for (let i = 0; i < plan.steps.length; i++) {
    const def = plan.steps[i];
    const row = plannedRows[i];
    await db
      .update(stepsTable)
      .set({ status: 'running', startedAt: new Date(), error: null })
      .where(eq(stepsTable.id, row.id));
    emit({ type: 'step', index: row.index, id: row.id, status: 'running', tool: def.tool, title: row.title });

    try {
      let output = '';
      if (def.tool === 'read_document') {
        const ids = def.input.documentIds.length > 0 ? def.input.documentIds : docs.map((d) => d.id);
        output = ids
          .map((id) => docMap.get(id))
          .filter((d): d is DocForTool => Boolean(d))
          .map((d) => readDocumentText(d))
          .join('\n\n---\n\n');
        if (!output) output = 'No readable text was found in the selected files.';
      } else if (def.tool === 'summarise') {
        const toolReads: string[] = [];
        const res = await summariseStep({
          jobId,
          stepId: row.id,
          userId,
          instruction: def.input.instruction,
          material: buildMaterial(materials),
          tools: [makeReadDocumentTool(docs)],
          stream: (text) => emit({ type: 'delta', index: row.index, text }),
          onToolCall: (info) => {
            const firstLine = info.result.split('\n')[0].slice(0, 200);
            toolReads.push(`[${info.name}: ${firstLine}]`);
            emit({ type: 'tool', index: row.index, name: info.name, args: info.args, result: firstLine });
          },
        });
        output = res.text;
        if (toolReads.length) materials.push(toolReads.join('\n'));
      } else if (def.tool === 'write_document') {
        const res = await writeDocumentStep({
          jobId,
          stepId: row.id,
          userId,
          goal,
          instruction: def.input.instruction,
          material: buildMaterial(materials),
          stream: (text) => emit({ type: 'delta', index: row.index, text }),
        });
        output = res.text;
      }

      output = output.trim();
      await db
        .update(stepsTable)
        .set({ status: 'done', output, finishedAt: new Date() })
        .where(eq(stepsTable.id, row.id));
      emit({ type: 'step', index: row.index, id: row.id, status: 'done', tool: def.tool, title: row.title, output });

      // Each step's output is passed to the next step as material.
      const clipped = output.length > MATERIAL_ITEM_CHARS ? output.slice(0, MATERIAL_ITEM_CHARS) + '\n[truncated]' : output;
      materials.push(`## ${row.title} (${def.tool})\n${clipped}`);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await db
        .update(stepsTable)
        .set({ status: 'failed', error: message, finishedAt: new Date() })
        .where(eq(stepsTable.id, row.id));
      emit({ type: 'step', index: row.index, id: row.id, status: 'failed', tool: def.tool, title: row.title, error: message });
      const costUsd = await getJobCostUsd(jobId);
      await finishJob('failed', { error: message, result: { plan: planForResult, dropped: plan.dropped, costUsd } });
      emit({ type: 'error', message });
      return;
    }
  }

  // The last planned step is always write_document (enforced by sanitizePlan).
  const lastIndex = plannedRows[plannedRows.length - 1]?.index;
  const finalOutput =
    (materials[materials.length - 1] ?? '').replace(/^## [^\n]*\n/, '').trim() ||
    plan.steps[plan.steps.length - 1]?.input.instruction ||
    '';

  // Save the final result as a document, and make it searchable in Ask.
  let finalDocumentId: string | null = null;
  try {
    const docName = `brief-${slugify(goal, 32)}-${jobId.slice(0, 6)}.md`;
    const bytes = Buffer.from(finalOutput, 'utf8');
    const ingested = await ingestDocument({
      userId,
      name: docName,
      mime: 'text/markdown',
      kind: 'markdown',
      bytes,
      jobId,
      knownPages: [{ page: 1, text: finalOutput }],
    });
    finalDocumentId = ingested.documentId;
  } catch (e) {
    console.error('[workflow] could not save the final document:', e);
  }

  const costUsd = await getJobCostUsd(jobId);
  await finishJob('done', {
    output: finalOutput,
    result: { plan: planForResult, dropped: plan.dropped, documentId: finalDocumentId, costUsd, lastStep: lastIndex },
  });
  emit({ type: 'done', jobId, output: finalOutput, documentId: finalDocumentId, costUsd });
}
