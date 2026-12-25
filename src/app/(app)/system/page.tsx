import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { ErrorPanel } from '@/components/ErrorPanel';
import { RefreshButton } from '@/components/RefreshButton';
import { SignInNotice } from '@/components/SignInNotice';
import { SystemView, type SystemNode } from '@/components/system/SystemView';
import { config } from '@/config';
import { getDb } from '@/db';
import { chunks, documents, jobs, runs } from '@/db/schema';
import { errorMessage } from '@/lib/api';
import { fmtInt } from '@/lib/format';
import { getPageActor } from '@/lib/guest';

export const dynamic = 'force-dynamic';

async function loadSystem(userId: string): Promise<{ nodes: SystemNode[]; runningJobs: number }> {
  const db = getDb();
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);
  const staleLimit = new Date(Date.now() - 15 * 60 * 1000);

  const [docAgg] = await db
    .select({
      total: sql<string>`count(*)`,
      ready: sql<string>`count(*) filter (where ${documents.status} = 'ready')`,
    })
    .from(documents)
    .where(and(eq(documents.userId, userId), eq(documents.isEval, false)));

  const [chunkAgg] = await db
    .select({
      total: sql<string>`count(*)`,
      embedded: sql<string>`count(*) filter (where ${chunks.embedding} is not null)`,
    })
    .from(chunks)
    .innerJoin(documents, eq(chunks.documentId, documents.id))
    .where(eq(documents.userId, userId));

  const [runAgg] = await db
    .select({
      total: sql<string>`count(*)`,
      today: sql<string>`count(*) filter (where ${runs.createdAt} >= ${todayStart})`,
      chatToday: sql<string>`count(*) filter (where ${runs.createdAt} >= ${todayStart} and ${runs.promptVersion} <> 'embed')`,
      refusedToday: sql<string>`count(*) filter (where ${runs.createdAt} >= ${todayStart} and ${runs.status} = 'refused')`,
      errorsToday: sql<string>`count(*) filter (where ${runs.createdAt} >= ${todayStart} and ${runs.status} = 'error')`,
      embedToday: sql<string>`count(*) filter (where ${runs.createdAt} >= ${todayStart} and ${runs.promptVersion} = 'embed')`,
    })
    .from(runs)
    .where(eq(runs.userId, userId));

  const [runningAgg] = await db
    .select({ n: sql<string>`count(*)` })
    .from(jobs)
    .where(and(eq(jobs.userId, userId), eq(jobs.status, 'running'), gte(jobs.createdAt, staleLimit)));

  const runCols = {
    id: runs.id,
    createdAt: runs.createdAt,
    model: runs.model,
    promptVersion: runs.promptVersion,
    status: runs.status,
    latencyMs: runs.latencyMs,
    costUsd: runs.costUsd,
    tokensIn: runs.tokensIn,
    tokensOut: runs.tokensOut,
    error: runs.error,
    jobId: runs.jobId,
  };

  const embedRuns = await db.select(runCols).from(runs).where(and(eq(runs.userId, userId), eq(runs.promptVersion, 'embed'))).orderBy(desc(runs.createdAt)).limit(3);
  const refusedRuns = await db
    .select(runCols)
    .from(runs)
    .where(and(eq(runs.userId, userId), eq(runs.promptVersion, config.prompts.answer), eq(runs.status, 'refused')))
    .orderBy(desc(runs.createdAt))
    .limit(3);
  const chatRuns = await db
    .select(runCols)
    .from(runs)
    .where(
      and(
        eq(runs.userId, userId),
        inArray(runs.promptVersion, [
          config.prompts.answer,
          config.prompts.extract,
          config.prompts.plan,
          config.prompts.summarise,
          config.prompts.write,
        ]),
      ),
    )
    .orderBy(desc(runs.createdAt))
    .limit(3);
  const errorRuns = await db.select(runCols).from(runs).where(and(eq(runs.userId, userId), eq(runs.status, 'error'))).orderBy(desc(runs.createdAt)).limit(3);
  const allRuns = await db.select(runCols).from(runs).where(eq(runs.userId, userId)).orderBy(desc(runs.createdAt)).limit(3);

  const runningJobs = Number(runningAgg?.n ?? 0);
  const live = runningJobs > 0;
  const plain = (r: (typeof allRuns)[number]) => ({ ...r, createdAt: r.createdAt.toISOString() });

  const nodes: SystemNode[] = [
    {
      key: 'upload',
      idx: '01',
      name: 'Upload',
      file: 'src/app/api/documents/route.ts',
      statValue: fmtInt(Number(docAgg?.total ?? 0)),
      statLabel: 'files stored',
      detail:
        'Receives the file, checks the size limit and the allowed types (guard.ts), then hands the bytes to the pipeline. Rejected files never touch the model.',
      live: false,
      runs: [],
    },
    {
      key: 'parse',
      idx: '02',
      name: 'Parse',
      file: 'src/ingest/parse.ts',
      statValue: fmtInt(Number(docAgg?.ready ?? 0)),
      statLabel: 'parsed files',
      detail:
        'unpdf reads a PDF page by page; text and markdown are decoded as UTF-8. Images keep their bytes for vision extraction and get no chunks.',
      live: false,
      runs: [],
    },
    {
      key: 'chunk',
      idx: '03',
      name: 'Chunk',
      file: 'src/ingest/chunk.ts',
      statValue: fmtInt(Number(chunkAgg?.total ?? 0)),
      statLabel: `chunks · ~${config.chunkSizeTokens} tok`,
      detail: `Splits pages into about ${config.chunkSizeTokens} token pieces with ${config.chunkOverlapTokens} tokens of overlap. Each chunk keeps its page (PDF) or section heading (markdown).`,
      live: false,
      runs: [],
    },
    {
      key: 'embed',
      idx: '04',
      name: 'Embed',
      file: 'src/ai/embed.ts',
      statValue: fmtInt(Number(chunkAgg?.embedded ?? 0)),
      statLabel: 'vectors in pgvector',
      detail: `Embeds chunks with ${config.embedModel} and stores the ${config.embeddingDims}-dimension vectors in Postgres. Every embedding call is a row in runs.`,
      live,
      runs: embedRuns.map(plain),
    },
    {
      key: 'retrieve',
      idx: '05',
      name: 'Retrieve',
      file: 'src/ai/retrieve.ts',
      statValue: fmtInt(Number(runAgg?.refusedToday ?? 0)),
      statLabel: 'refused today',
      detail: `Embeds the question and takes the top ${config.topK} chunks by cosine distance. If the best similarity is below ${config.minScore}, the answer is “I don't know” with no model call (logged as refused).`,
      live,
      runs: refusedRuns.map(plain),
    },
    {
      key: 'model',
      idx: '06',
      name: 'Model call',
      file: 'src/ai/client.ts',
      statValue: fmtInt(Number(runAgg?.chatToday ?? 0)),
      statLabel: 'model calls today',
      detail: `One client for every feature. It loads the prompt file, calls ${config.model} (fallback ${config.fallbackModel}), validates, retries once, and writes the run row with tokens, cost and latency.`,
      live,
      runs: chatRuns.map(plain),
    },
    {
      key: 'validate',
      idx: '07',
      name: 'Validate',
      file: 'src/ai/client.ts · zod',
      statValue: fmtInt(Number(runAgg?.errorsToday ?? 0)),
      statLabel: 'failed calls today',
      detail:
        'Structured replies are parsed as JSON and checked with the Zod schema. A bad reply gets one retry with the validation error. A second failure fails the step and shows no guessed values.',
      live,
      runs: errorRuns.map(plain),
    },
    {
      key: 'answer',
      idx: '08',
      name: 'Answer + log',
      file: 'src/ai/run.ts',
      statValue: fmtInt(Number(runAgg?.total ?? 0)),
      statLabel: 'runs stored',
      detail:
        'The result is saved on the job (answer with citations, extracted table, or final document), the workflow output becomes a searchable file, and the run log is complete.',
      live,
      runs: allRuns.map(plain),
    },
  ];

  return { nodes, runningJobs };
}

export default async function SystemPage() {
  const actor = await getPageActor().catch(() => null);
  if (!actor) return <SignInNotice title="System" />;
  const user = actor.user;

  let data: { nodes: SystemNode[]; runningJobs: number };
  try {
    data = await loadSystem(user.id);
  } catch (e) {
    return <ErrorPanel title="Could not load the System page" message={errorMessage(e)} />;
  }

  return (
    <>
      <div className="hero">
        <div>
          <div className="label" style={{ marginBottom: 10 }}>
            system / pipeline
          </div>
          <h1>The engine, end to end.</h1>
          <p className="sub">
            Every model call goes through one path. This page shows the path, the file that owns each step, and live
            counts from the database. Click a stage to see its last runs.
          </p>
        </div>
        <div className="hero-actions">
          <RefreshButton />
        </div>
      </div>

      <SystemView nodes={data.nodes} runningJobs={data.runningJobs} />

      <div className="footnote" style={{ marginTop: 22, borderTop: '1px solid var(--line)', paddingTop: 16, display: 'flex', gap: 22, fontSize: 11.5, color: 'var(--muted)', flexWrap: 'wrap' }}>
        <div>
          stack <b className="mono" style={{ color: 'var(--text)', fontWeight: 500 }}>next.js · typescript · drizzle</b>
        </div>
        <div>
          db <b className="mono" style={{ color: 'var(--text)', fontWeight: 500 }}>neon postgres + pgvector</b>
        </div>
        <div>
          prompts <b className="mono" style={{ color: 'var(--text)', fontWeight: 500 }}>versioned in /prompts</b>
        </div>
        <div>
          guards <b className="mono" style={{ color: 'var(--text)', fontWeight: 500 }}>retry 1 · max {config.maxSteps} steps · 10 MB · cap ${config.dailyCapUsd}</b>
        </div>
      </div>
    </>
  );
}
