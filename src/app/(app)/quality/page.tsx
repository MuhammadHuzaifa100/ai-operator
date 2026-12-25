import { desc, eq } from 'drizzle-orm';
import { formatUsd } from '@/ai/cost';
import { ErrorPanel } from '@/components/ErrorPanel';
import { QualityRunner } from '@/components/quality/QualityRunner';
import { RefreshButton } from '@/components/RefreshButton';
import { SignInNotice } from '@/components/SignInNotice';
import { config } from '@/config';
import { getDb } from '@/db';
import { evals, type EvalFailure } from '@/db/schema';
import { loadExtractionSamples, loadQuestionSamples } from '@/evals/run';
import { errorMessage } from '@/lib/api';
import { fmtDate, fmtMs } from '@/lib/format';
import { getPageActor } from '@/lib/guest';

export const dynamic = 'force-dynamic';

export default async function QualityPage() {
  const actor = await getPageActor().catch(() => null);
  if (!actor) return <SignInNotice title="Quality" />;
  const user = actor.user;

  let evalRows: (typeof evals.$inferSelect)[];
  try {
    evalRows = await getDb().select().from(evals).where(eq(evals.userId, user.id)).orderBy(desc(evals.createdAt)).limit(10);
  } catch (e) {
    return <ErrorPanel title="Could not load the Quality page" message={errorMessage(e)} />;
  }

  const latest = evalRows[0] ?? null;
  const failures: EvalFailure[] = latest && Array.isArray(latest.failures) ? latest.failures : [];
  const totalSamples = 20;
  let questions: { id: string; name: string; question: string }[] = [];
  let extractions: { id: string; name: string; schema: string; file: string }[] = [];
  try {
    questions = loadQuestionSamples().map((q) => ({ id: q.id, name: q.name, question: q.question }));
    extractions = loadExtractionSamples().map((e) => ({ id: e.id, name: e.name, schema: e.schema, file: e.file }));
  } catch {
    // test set files are missing: the runner shows the error
  }
  const pctScore = latest ? Math.round((latest.passed / Math.max(1, latest.total)) * 100) : null;

  return (
    <>
      <div className="hero">
        <div>
          <div className="label" style={{ marginBottom: 10 }}>
            quality / fixed test set
          </div>
          <h1>A score, not a vibe.</h1>
          <p className="sub">
            The same {totalSamples} samples run through the same code as the app: 10 questions with known answers from
            the sample documents, and 10 extraction files with hand-written fields. Failures are listed by name.
          </p>
        </div>
        <div className="hero-actions">
          <RefreshButton />
        </div>
      </div>

      <div className="grid grid-even" style={{ marginBottom: 16 }}>
        <section className="card">
          <div className="head">
            <h2>Latest score</h2>
            <span className="tag">{latest ? latest.name : 'no run yet'}</span>
          </div>
          {latest ? (
            <>
              <div className="score-big">
                {latest.passed}
                <small> / {latest.total}</small>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
                <span className="badge badge-ok">{pctScore}% passed</span>
                <span className="badge badge-fail">{failures.length} failure{failures.length === 1 ? '' : 's'}</span>
                <span className="mono muted" style={{ fontSize: 11 }}>
                  {fmtDate(latest.createdAt)}
                </span>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <tbody>
                    <tr>
                      <td className="muted">Correct samples</td>
                      <td className="num num-r">
                        {latest.passed} / {latest.total}
                      </td>
                    </tr>
                    <tr>
                      <td className="muted">Avg latency per job</td>
                      <td className="num num-r">{fmtMs(latest.avgLatencyMs)}</td>
                    </tr>
                    <tr>
                      <td className="muted">Avg cost per job</td>
                      <td className="num num-r">{formatUsd(latest.avgCostUsd)}</td>
                    </tr>
                    <tr>
                      <td className="muted">Prompt versions</td>
                      <td className="num num-r">
                        {config.prompts.answer} · {config.prompts.extract}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="empty">
              <b>No eval run yet</b>
              Click “Run the test set” and the score appears here with real numbers: correct count, average latency and
              average cost per job.
            </div>
          )}
        </section>

        <QualityRunner canRun={!actor.isGuest} />
      </div>

      <div className="grid grid-even">
        <section className="card">
          <div className="head">
            <h2>Failures</h2>
            <span className="tag">{latest ? `${failures.length} named` : '—'}</span>
          </div>
          {!latest ? (
            <div className="empty">
              <b>Nothing to list</b>
              Failures from the latest run appear here, one line each.
            </div>
          ) : failures.length === 0 ? (
            <div className="banner ok">All {latest.total} samples passed. There are no failures in this run.</div>
          ) : (
            failures.map((f, i) => (
              <div key={i} className="fail-item">
                <div className="fail-name">
                  <span className="badge badge-fail" style={{ marginRight: 6 }}>
                    {f.kind}
                  </span>
                  {f.name}
                </div>
                <div className="fail-detail">{f.reason}</div>
                {(f.expected || f.got) && (
                  <div className="fail-detail">
                    {f.expected ? `expected: ${f.expected}` : ''}
                    {f.got ? ` · got: ${f.got}` : ''}
                  </div>
                )}
              </div>
            ))
          )}
        </section>

        <div className="stack">
          <section className="card">
            <div className="head">
              <h2>History</h2>
              <span className="tag">{evalRows.length} runs</span>
            </div>
            {evalRows.length === 0 ? (
              <div className="empty" style={{ padding: '18px 14px' }}>
                <b>No history yet</b>
                Each run of the test set is kept here.
              </div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Run</th>
                      <th className="num num-r">Score</th>
                      <th className="num num-r">Avg latency</th>
                      <th className="num num-r">Avg cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {evalRows.map((e) => (
                      <tr key={e.id}>
                        <td>
                          <div>{e.name}</div>
                          <div className="mono muted" style={{ fontSize: 10.5 }}>
                            {fmtDate(e.createdAt)}
                          </div>
                        </td>
                        <td className="num num-r">
                          {e.passed}/{e.total} · {Math.round((e.passed / Math.max(1, e.total)) * 100)}%
                        </td>
                        <td className="num num-r">{fmtMs(e.avgLatencyMs)}</td>
                        <td className="num num-r">{formatUsd(e.avgCostUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <div className="head">
              <h2>The test set</h2>
              <span className="tag">fixed · {questions.length + extractions.length} samples</span>
            </div>
            <details>
              <summary>10 questions (src/evals/questions.jsonl) — known answer + source page</summary>
              <div style={{ marginTop: 10 }}>
                {questions.map((q) => (
                  <div key={q.id} className="prog-item" style={{ alignItems: 'flex-start' }}>
                    <span className="n">{q.id}</span>
                    <span>
                      <b style={{ fontWeight: 560 }}>{q.name}</b>
                      <span className="muted"> — {q.question}</span>
                    </span>
                  </div>
                ))}
              </div>
            </details>
            <div className="divider" />
            <details>
              <summary>10 extraction files (src/evals/extractions.jsonl) — fields written by hand</summary>
              <div style={{ marginTop: 10 }}>
                {extractions.map((e) => (
                  <div key={e.id} className="prog-item">
                    <span className="n">{e.id}</span>
                    <span>
                      <b style={{ fontWeight: 560 }}>{e.file}</b> <span className="muted">· {e.schema} · {e.name}</span>
                    </span>
                  </div>
                ))}
              </div>
            </details>
            <div className="footnote">
              <div>
                pass rule (ask) <b>answer has the expected phrase + cites the right file &amp; page</b>
              </div>
              <div>
                pass rule (extract) <b>every field matches the hand-written value</b>
              </div>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
