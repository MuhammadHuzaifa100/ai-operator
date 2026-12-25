import Link from 'next/link';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { formatUsd } from '@/ai/cost';
import { config } from '@/config';
import { ErrorPanel } from '@/components/ErrorPanel';
import { RefreshButton } from '@/components/RefreshButton';
import { SignInNotice } from '@/components/SignInNotice';
import { StatusBadge, TypeBadge } from '@/components/StatusBadge';
import { Thumbs } from '@/components/Thumbs';
import { getDb } from '@/db';
import { feedback, jobs, runs, steps as stepsTable } from '@/db/schema';
import { errorMessage } from '@/lib/api';
import { fmtDate, fmtMs, truncate } from '@/lib/format';
import { getPageActor } from '@/lib/guest';

export const dynamic = 'force-dynamic';

async function loadRuns(userId: string, jobFilter: string | null) {
  const db = getDb();
  // Make sure the filtered job belongs to this user; otherwise ignore the filter.
  let safeJobFilter = jobFilter;
  if (jobFilter) {
    const owned = await db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.id, jobFilter), eq(jobs.userId, userId))).limit(1);
    if (!owned[0]) safeJobFilter = null;
  }
  const where = safeJobFilter
    ? and(eq(runs.jobId, safeJobFilter), eq(runs.userId, userId))
    : eq(runs.userId, userId);

  const rows = await db
    .select({
      id: runs.id,
      createdAt: runs.createdAt,
      model: runs.model,
      promptVersion: runs.promptVersion,
      tokensIn: runs.tokensIn,
      tokensOut: runs.tokensOut,
      costUsd: runs.costUsd,
      latencyMs: runs.latencyMs,
      status: runs.status,
      error: runs.error,
      jobId: runs.jobId,
      jobType: jobs.type,
      jobTitle: jobs.title,
      jobIsEval: jobs.isEval,
      stepTitle: stepsTable.title,
      rating: feedback.rating,
    })
    .from(runs)
    .leftJoin(jobs, eq(runs.jobId, jobs.id))
    .leftJoin(stepsTable, eq(runs.stepId, stepsTable.id))
    .leftJoin(feedback, and(eq(feedback.runId, runs.id), eq(feedback.userId, userId)))
    .where(where)
    .orderBy(desc(runs.createdAt))
    .limit(300);

  const [agg] = await db
    .select({
      calls: sql<string>`count(*)`,
      cost: sql<string>`coalesce(sum(${runs.costUsd}), 0)`,
      avgLatency: sql<string>`coalesce(avg(${runs.latencyMs}) filter (where ${runs.status} <> 'refused'), 0)`,
      errors: sql<string>`count(*) filter (where ${runs.status} = 'error')`,
      refused: sql<string>`count(*) filter (where ${runs.status} = 'refused')`,
    })
    .from(runs)
    .where(where);

  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);
  const [todayAgg] = await db
    .select({ cost: sql<string>`coalesce(sum(${runs.costUsd}), 0)` })
    .from(runs)
    .where(and(eq(runs.userId, userId), gte(runs.createdAt, todayStart)));

  const jobOptions = await db
    .select({ id: jobs.id, type: jobs.type, title: jobs.title, isEval: jobs.isEval })
    .from(jobs)
    .where(eq(jobs.userId, userId))
    .orderBy(desc(jobs.createdAt))
    .limit(100);

  return {
    rows: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    calls: Number(agg?.calls ?? 0),
    cost: Number(agg?.cost ?? 0),
    avgLatency: Number(agg?.avgLatency ?? 0),
    errors: Number(agg?.errors ?? 0),
    refused: Number(agg?.refused ?? 0),
    todayCost: Number(todayAgg?.cost ?? 0),
    jobOptions,
  };
}

export default async function RunsPage({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const actor = await getPageActor().catch(() => null);
  if (!actor) return <SignInNotice title="Run log" />;
  const user = actor.user;
  const sp = await searchParams;
  const jobFilter = typeof sp.job === 'string' && sp.job.length > 0 ? sp.job : null;

  let d: Awaited<ReturnType<typeof loadRuns>>;
  try {
    d = await loadRuns(user.id, jobFilter);
  } catch (e) {
    return <ErrorPanel title="Could not load the run log" message={errorMessage(e)} />;
  }

  const capPct = Math.min(100, Math.max(0, (d.todayCost / Math.max(config.dailyCapUsd, 0.0001)) * 100));

  return (
    <>
      <div className="hero">
        <div>
          <div className="label" style={{ marginBottom: 10 }}>
            runs / model call log
          </div>
          <h1>Every model call, with its price.</h1>
          <p className="sub">
            One row per call: job, step, model, prompt version, tokens, cost, latency, status and error. Embedding calls
            and refusals are logged here too. Rate any row with the thumbs.
          </p>
        </div>
        <div className="hero-actions">
          <RefreshButton />
        </div>
      </div>

      <div className="tiles">
        <div className="tile">
          <div className="label">{jobFilter ? 'cost · this job' : 'total cost'}</div>
          <div className="v">{formatUsd(d.cost)}</div>
          <div className="n">{d.calls} calls shown</div>
          <div className="bar">
            <i style={{ width: `${Math.min(100, d.calls > 0 ? Math.max(3, (d.cost / Math.max(d.cost, 0.01)) * 100) : 0)}%` }} />
          </div>
        </div>
        <div className="tile">
          <div className="label">status</div>
          <div className="v">
            {d.calls - d.errors - d.refused}
            <small> ok</small>
          </div>
          <div className="n">
            {d.errors} errors · {d.refused} refused
          </div>
          <div className="bar">
            <i className="c" style={{ width: `${d.calls > 0 ? ((d.calls - d.errors - d.refused) / d.calls) * 100 : 0}%` }} />
          </div>
        </div>
        <div className="tile">
          <div className="label">today vs cap</div>
          <div className="v">{formatUsd(d.todayCost)}</div>
          <div className="n">cap {formatUsd(config.dailyCapUsd)} · resets at midnight UTC</div>
          <div className="bar">
            <i className="c" style={{ width: `${capPct}%` }} />
          </div>
        </div>
        <div className="tile">
          <div className="label">avg latency</div>
          <div className="v">{d.avgLatency > 0 ? fmtMs(d.avgLatency) : '—'}</div>
          <div className="n">model calls without refusals</div>
          <div className="bar">
            <i style={{ width: `${Math.min(100, Math.max(2, (d.avgLatency / 5000) * 100))}%` }} />
          </div>
        </div>
      </div>

      <section className="card">
        <div className="head">
          <h2>Model calls</h2>
          <span className="tag">{d.rows.length} rows{d.rows.length >= 300 ? ' · latest 300' : ''}</span>
        </div>

        <form
          method="get"
          action="/runs"
          style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 16, flexWrap: 'wrap' }}
        >
          <label className="label" htmlFor="run-job-filter">
            Filter by job
          </label>
          <select
            id="run-job-filter"
            name="job"
            defaultValue={jobFilter ?? ''}
            className="select"
            style={{ width: 'auto', minWidth: 260, maxWidth: 480, padding: '7px 10px', fontSize: 12.5 }}
          >
            <option value="">All calls</option>
            {d.jobOptions.map((j) => (
              <option key={j.id} value={j.id}>
                {j.type}
                {j.isEval ? ' (eval)' : ''} · {truncate(j.title || j.id, 48)}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-sm">
            Filter
          </button>
          {jobFilter && (
            <Link href="/runs" className="btn btn-sm btn-ghost">
              Clear filter
            </Link>
          )}
        </form>

        {d.rows.length === 0 ? (
          <div className="empty">
            {jobFilter ? (
              <>
                <b>No calls recorded for this job</b>
                The job may still be running. <Link href="/runs" className="cyan">Show all calls</Link>
              </>
            ) : (
              <>
                <b>No model calls yet</b>
                Run a job in <Link href="/ask" className="cyan">Ask</Link>, <Link href="/extract" className="cyan">Extract</Link> or{' '}
                <Link href="/workflow" className="cyan">Workflow</Link> and every call shows up here with its cost.
              </>
            )}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Job</th>
                  <th>Step</th>
                  <th>Model</th>
                  <th>Prompt</th>
                  <th className="num num-r">Tokens in / out</th>
                  <th className="num num-r">Cost</th>
                  <th className="num num-r">Latency</th>
                  <th>Status</th>
                  <th>Rate</th>
                </tr>
              </thead>
              <tbody>
                {d.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="mono muted nowrap" style={{ fontSize: 11.5 }}>
                      {fmtDate(r.createdAt)}
                    </td>
                    <td>
                      {r.jobId ? (
                        <Link href={`/runs?job=${r.jobId}`} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', maxWidth: 260 }}>
                          <TypeBadge type={r.jobType ?? 'job'} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {truncate(r.jobTitle || 'Untitled job', 40)}
                          </span>
                        </Link>
                      ) : (
                        <span className="badge badge-type">ingest</span>
                      )}
                    </td>
                    <td className="muted" style={{ fontSize: 12 }}>
                      {r.stepTitle ?? (r.promptVersion === 'embed' ? 'ingest' : '—')}
                    </td>
                    <td className="mono" style={{ fontSize: 11.5, wordBreak: 'break-all', maxWidth: 170 }}>
                      {r.model}
                    </td>
                    <td>
                      <span className="mono" style={{ fontSize: 11.5, color: '#c9c9d4' }}>
                        {r.promptVersion}
                      </span>
                    </td>
                    <td className="num num-r">
                      {r.tokensIn} / {r.tokensOut}
                    </td>
                    <td className="num num-r">{formatUsd(r.costUsd)}</td>
                    <td className="num num-r">{fmtMs(r.latencyMs)}</td>
                    <td>
                      <StatusBadge status={r.status} />
                      {r.error && (
                        <div className="muted" style={{ fontSize: 11, marginTop: 3, maxWidth: 220 }} title={r.error}>
                          {truncate(r.error, 70)}
                        </div>
                      )}
                    </td>
                    <td>
                      <Thumbs runId={r.id} initial={r.rating ?? null} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="footnote">
          <div>
            table <b>runs</b>
          </div>
          <div>
            price table <b>src/ai/cost.ts</b>
          </div>
          <div>
            daily cap <b>{formatUsd(config.dailyCapUsd)}</b>
          </div>
          <div>
            models <b>{config.model} · {config.embedModel}</b>
          </div>
        </div>
      </section>
    </>
  );
}
