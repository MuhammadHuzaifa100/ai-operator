import { AiError } from '@/ai/client';
import { GuardError } from '@/ai/guard';
import { isSchemaId, runExtraction } from '@/ai/extract';
import { getDb } from '@/db';
import { jobs, steps as stepsTable } from '@/db/schema';
import { currentActor, ensureActor, errorMessage, fail, loginRequired, ok, readJson, trialBlocked } from '@/lib/api';
import { eq } from 'drizzle-orm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/** Extract strict JSON fields from one document. Never returns guessed values: a failed validation is an error. */
export async function POST(req: Request) {
  const actor = await ensureActor();
  if (!actor) return fail('Not signed in.', 401);
  if (await trialBlocked(actor)) return loginRequired();
  const user = actor.user;
  const body = await readJson(req);
  const documentId = typeof body.documentId === 'string' ? body.documentId : '';
  const schemaId = body.schema;
  if (!documentId) return fail('Choose a file first.', 400);
  if (!isSchemaId(schemaId)) return fail('Choose a schema: invoice, resume or report.', 400);

  const db = getDb();
  let jobId: string | null = null;
  let stepId: string | null = null;
  try {
    const [job] = await db
      .insert(jobs)
      .values({
        userId: user.id,
        type: 'extract',
        status: 'running',
        goal: `${schemaId} · ${documentId}`,
        title: `Extract ${schemaId}`,
      })
      .returning({ id: jobs.id });
    jobId = job.id;
    const [step] = await db
      .insert(stepsTable)
      .values({ jobId, index: 0, title: 'Extract fields', tool: 'extract', status: 'running', startedAt: new Date() })
      .returning({ id: stepsTable.id });
    stepId = step.id;

    const res = await runExtraction({ userId: user.id, documentId, schemaId, jobId, stepId });

    await db
      .update(stepsTable)
      .set({ status: 'done', output: JSON.stringify(res.data), finishedAt: new Date() })
      .where(eq(stepsTable.id, stepId));
    const result = {
      schema: schemaId,
      columns: res.schema.columns,
      rows: res.rows,
      runId: res.run.id,
      documentId,
    };
    await db
      .update(jobs)
      .set({ status: 'done', goal: `${schemaId} · ${res.schema.label}`, title: `Extract ${res.schema.label}`, output: res.raw, result, finishedAt: new Date() })
      .where(eq(jobs.id, jobId));

    return ok({
      ok: true,
      jobId,
      runId: res.run.id,
      schema: schemaId,
      columns: res.schema.columns,
      rows: res.rows,
      costUsd: res.run.costUsd,
      latencyMs: res.run.latencyMs,
      model: res.run.model,
      promptVersion: res.run.promptVersion,
      retried: res.run.retried,
    });
  } catch (e) {
    let message = errorMessage(e);
    let code: string | undefined;
    if (e instanceof AiError) {
      code = e.code;
      if (e.code === 'SCHEMA_INVALID' || e.code === 'MODEL_FAILED') {
        message = 'Could not read this file. The model reply did not match the schema after one retry, so nothing is shown.';
      } else {
        message = e.message;
      }
    } else if (e instanceof GuardError) {
      code = e.code;
      message = e.message;
    }
    if (jobId && stepId) {
      await db
        .update(stepsTable)
        .set({ status: 'failed', error: message, finishedAt: new Date() })
        .where(eq(stepsTable.id, stepId))
        .catch(() => undefined);
      await db
        .update(jobs)
        .set({ status: 'failed', error: message, finishedAt: new Date() })
        .where(eq(jobs.id, jobId))
        .catch(() => undefined);
    }
    return Response.json({ ok: false, error: message, code, jobId }, { status: 422 });
  }
}
