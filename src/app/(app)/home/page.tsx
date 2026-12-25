import Link from 'next/link';
import { and, desc, eq, gt, gte, ne, sql } from 'drizzle-orm';
import { formatUsd } from '@/ai/cost';
import { CostChart } from '@/components/CostChart';
import { ErrorPanel } from '@/components/ErrorPanel';
import { NewJobMenu } from '@/components/NewJobMenu';
import { RefreshButton } from '@/components/RefreshButton';
import { SignInNotice } from '@/components/SignInNotice';
import { StatusBadge, TypeBadge } from '@/components/StatusBadge';
import { config } from '@/config';
import { getDb } from '@/db';
import { evals, jobs, runs, type EvalFailure } from '@/db/schema';
import { errorMessage } from '@/lib/api';
import { fmtInt, timeAgo, truncate, utcDayKey } from '@/lib/format';
import { getPageActor } from '@/lib/guest';

export const dynamic = 'force-dynamic';

function pct(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return 0;
  return Math.min(100, Math.max(0, (a / b) * 100));
}

async function loadDashboard(userId: string) {
  const db = getDb();
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setUTCHours(0, 0, 0, 0);
  const since = new Date(todayStart);
  since.setUTCDate(since.getUTCDate() - 13);

  const [jobAgg] = await db
    .select({
      total: sql<string>`count(*)`,
      today: sql<string>`count(*) filter (where ${jobs.createdAt} >= ${todayStart})`,
    })
    .from(jobs)
    .where(and(eq(jobs.userId, userId), eq(jobs.isEval, false)));

  const recentRows = await db
    .select({
      id: jobs.id,
      type: jobs.type,
      title: jobs.title,
      status: jobs.status,
      createdAt: jobs.createdAt,
      cost: sql<string>`(select coalesce(sum(${runs.costUsd}), 0) from ${runs} where ${runs.jobId} = ${jobs.id})`,
    })
    .from(jobs)
    .where(and(eq(jobs.userId, userId), eq(jobs.isEval, false)))
    .orderBy(desc(jobs.createdAt))
    .limit(8);

  const [costAgg] = await db
    .select({
      today: sql<string>`coalesce(sum(${runs.costUsd}) filter (where ${runs.createdAt} >= ${todayStart}), 0)`,
    })
    .from(runs)
    .where(eq(runs.userId, userId));

  const [jobCost] = await db
    .select({ total: sql<string>`coalesce(sum(${runs.costUsd}), 0)` })
    .from(runs)
    .innerJoin(jobs, eq(runs.jobId, jobs.id))
    .where(and(eq(jobs.userId, userId), eq(jobs.isEval, false)));

  const latencyRows = await db
    .select({ v: runs.latencyMs })
    .from(runs)
    .where(and(eq(runs.userId, userId), ne(runs.status, 'refused'), gt(runs.latencyMs, 0)))
    .orderBy(desc(runs.createdAt))
    .limit(50);

  const evalRows = await db
    .select()
    .from(evals)
    .where(eq(evals.userId, userId))
    .orderBy(desc(evals.createdAt))
    .limit(1);

  const dailyRows = await db
    .select({
      day: sql<string>`to_char(${runs.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`,
      cost: sql<string>`coalesce(sum(${runs.costUsd}), 0)`,
    })
    .from(runs)
    .where(and(eq(runs.userId, userId), gte(runs.createdAt, since)))
    .groupBy(sql`1`);

  const dailyMap = new Map(dailyRows.map((r) => [r.day, Number(r.cost)]));
  const chart = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(since);
    d.setUTCDate(since.getUTCDate() + i);
    const key = utcDayKey(d);
    return { day: key, cost: dailyMap.get(key) ?? 0 };
  });

  const latencies = latencyRows.map((r) => r.v).sort((a, b) => a - b);
  const p95 = latencies.length ? latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * 0.95) - 1)] : null;

  const jobsTotal = Number(jobAgg?.total ?? 0);
  const jobsToday = Number(jobAgg?.today ?? 0);
  const costToday = Number(costAgg?.today ?? 0);
  const evalRow = evalRows[0] ?? null;

  return {
    jobsTotal,
    jobsToday,
    costToday,
    avgCost: jobsTotal > 0 ? Number(jobCost?.total ?? 0) / jobsTotal : null,
    p95,
    latencyCount: latencies.length,
    recent: recentRows.map((r) => ({ ...r, cost: Number(r.cost), createdAt: r.createdAt.toISOString() })),
    lastEval: evalRow
      ? {
          passed: evalRow.passed,
          total: evalRow.total,
          failures: Array.isArray(evalRow.failures) ? (evalRow.failures as EvalFailure[]).length : 0,
        }
      : null,
    chart,
  };
}

export default async function HomePage() {
  const actor = await getPageActor().catch(() => null);
  if (!actor) return <SignInNotice title="Dashboard" />;
  const user = actor.user;

  let d: Awaited<ReturnType<typeof loadDashboard>>;
  try {
    d = await loadDashboard(user.id);
  } catch (e) {
    return <ErrorPanel title="Could not load the dashboard" message={errorMessage(e)} />;
  }

  const accuracy = d.lastEval ? Math.round((d.lastEval.passed / d.lastEval.total) * 100) : null;

  return (
    <>
      {actor.isGuest && (
        <div className="banner" style={{ marginBottom: 18 }}>
          <span>
            You are trying AI Operator without an account. Your files and jobs stay in this browser until you log in.
          </span>
          <Link href="/login?mode=signup" className="btn btn-sm btn-primary" style={{ marginLeft: 'auto' }}>
            Create free account
          </Link>
          <Link href="/login" className="btn btn-sm">
            Log in
          </Link>
        </div>
      )}
      <div className="hero">
        <div>
          <div className="label" style={{ marginBottom: 10 }}>
            dashboard
          </div>
          <h1>Hand in work. The AI does it.</h1>
          <p className="sub">
            Ask your documents, extract structured data, or hand over a multi-step goal. Every model call is logged with
            its cost, and the Quality page keeps the score honest.
          </p>
        </div>
        <div className="hero-actions">
          <RefreshButton />
          <NewJobMenu />
        </div>
      </div>

      <div className="tiles">
        <div className="tile">
          <div className="label">jobs run</div>
          <div className="v">{fmtInt(d.jobsTotal)}</div>
          <div className="n">{d.jobsToday > 0 ? `+${d.jobsToday} today` : 'none today'}</div>
          <div className="bar">
            <i style={{ width: `${pct(d.jobsToday, Math.max(d.jobsTotal, 1))}%` }} />
          </div>
        </div>
        <div className="tile">
          <div className="label">answer accuracy</div>
          <div className="v">
            {accuracy === null ? (
              '—'
            ) : (
              <>
                {accuracy}
                <small>%</small>
              </>
            )}
          </div>
          <div className="n">
            {d.lastEval ? `${d.lastEval.passed} / ${d.lastEval.total} test samples` : 'run the test set on Quality'}
          </div>
          <div className="bar">
            <i style={{ width: `${accuracy ?? 0}%` }} />
          </div>
        </div>
        <div className="tile">
          <div className="label">avg cost per job</div>
          <div className="v">{d.avgCost === null ? '—' : formatUsd(d.avgCost)}</div>
          <div className="n">
            {formatUsd(d.costToday)} today · cap {formatUsd(config.dailyCapUsd)}
          </div>
          <div className="bar">
            <i className="c" style={{ width: `${pct(d.costToday, config.dailyCapUsd)}%` }} />
          </div>
        </div>
        <div className="tile">
          <div className="label">p95 latency</div>
          <div className="v">
            {d.p95 === null ? (
              '—'
            ) : (
              <>
                {d.p95 < 1000 ? Math.round(d.p95) : (d.p95 / 1000).toFixed(2)}
                <small>{d.p95 < 1000 ? 'ms' : 's'}</small>
              </>
            )}
          </div>
          <div className="n">last {d.latencyCount || 50} calls</div>
          <div className="bar">
            <i className="c" style={{ width: d.p95 === null ? '0%' : `${Math.max(4, pct(d.p95, 5000))}%` }} />
          </div>
        </div>
      </div>

      <div className="grid">
        <section className="card">
          <div className="head">
            <h2>Recent jobs</h2>
            <span className="tag">{d.recent.length > 0 ? `${d.recent.length} latest` : 'none yet'}</span>
          </div>
          {d.recent.length === 0 ? (
            <div className="empty">
              <b>No jobs yet</b>
              Upload a document in Ask, extract fields in Extract, or hand a goal to Workflow.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Title</th>
                    <th>Status</th>
                    <th className="num num-r">Cost</th>
                    <th>When</th>
                  </tr>
                </thead>
                <tbody>
                  {d.recent.map((j) => (
                    <tr key={j.id}>
                      <td>
                        <TypeBadge type={j.type} />
                      </td>
                      <td>
                        <Link href={`/runs?job=${j.id}`} style={{ color: '#EDEDF2' }}>
                          {truncate(j.title || j.type, 64)}
                        </Link>
                      </td>
                      <td>
                        <StatusBadge status={j.status} />
                      </td>
                      <td className="num num-r">{formatUsd(j.cost)}</td>
                      <td className="mono muted nowrap">{timeAgo(j.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="stack">
          <section className="card">
            <div className="head">
              <h2>Cost per day</h2>
              <span className="tag">last 14 days</span>
            </div>
            <CostChart data={d.chart} />
            <div className="footnote">
              <div>
                today <b>{formatUsd(d.costToday)}</b>
              </div>
              <div>
                cap <b>{formatUsd(config.dailyCapUsd)}</b>
              </div>
              <div>
                model <b>{config.model}</b>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="head">
              <h2>The three job types</h2>
              <span className="tag">20 seconds</span>
            </div>
            <div style={{ fontSize: 12.5, color: '#c9c9d4', lineHeight: 1.65 }}>
              <p style={{ margin: '0 0 8px' }}>
                <b className="lime">Ask</b> finds the 6 closest chunks and answers only from them. If the match is weak it
                says “I don’t know” without calling the model.
              </p>
              <p style={{ margin: '0 0 8px' }}>
                <b className="lime">Extract</b> returns strict JSON for a chosen schema, validates it, retries once with
                the error, and never shows a guessed value.
              </p>
              <p style={{ margin: 0 }}>
                <b className="lime">Workflow</b> plans up to 5 steps with a fixed tool list, streams each step, and saves
                the result as a document.
              </p>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
