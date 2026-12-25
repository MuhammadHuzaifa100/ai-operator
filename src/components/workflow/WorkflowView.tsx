'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatUsd } from '@/ai/cost';
import { LoginLinks } from '@/components/LoginLinks';
import { Markdown } from '@/components/Markdown';
import { RefreshButton } from '@/components/RefreshButton';
import { StatusBadge } from '@/components/StatusBadge';
import { downloadText, safeFilename } from '@/lib/download';
import { fmtDate, timeAgo, truncate } from '@/lib/format';
import { useDraft } from '@/lib/use-draft';
import { readError, readNdjson } from '@/lib/stream';
import type { DocLite } from '@/lib/ui-types';
import type { PastWorkflowJob } from '@/app/(app)/workflow/page';

type WfEvent =
  | { type: 'job'; jobId: string }
  | { type: 'step'; index: number; id: string; status: 'running' | 'done' | 'failed'; tool: string; title: string; output?: string; error?: string }
  | { type: 'plan'; steps: { index: number; title: string; tool: string }[]; dropped: { title: string; tool: string; reason: string }[] }
  | { type: 'delta'; index: number; text: string }
  | { type: 'tool'; index: number; name: string; args: unknown; result: string }
  | { type: 'done'; jobId: string; output: string; documentId: string | null; costUsd: number }
  | { type: 'error'; message: string; code?: string };

type StepStatus = 'idle' | 'running' | 'done' | 'failed';
type LiveStep = {
  index: number;
  title: string;
  tool: string;
  status: StepStatus;
  streamText: string;
  toolNotes: { name: string; args: string; result: string }[];
  note: string;
  error: string;
};

type Final = { jobId: string; output: string; costUsd: number | null; documentId: string | null };

const EXAMPLE_GOALS = [
  'Summarise these 3 files into a one-page brief',
  'Write a short update for my manager combining the invoice and the Q3 report',
  'Compare what the resume and the Q3 operations report say about data work, in half a page',
];

function noteForStep(tool: string, status: StepStatus, output?: string, error?: string): string {
  if (status === 'failed') return '';
  if (status !== 'done' || !output) return '';
  const chars = output.trim().length.toLocaleString();
  if (tool === 'plan') return output;
  if (tool === 'read_document') return `${chars} characters read`;
  if (tool === 'write_document') return 'Final document written — open Result →';
  return `${chars} characters summarised`;
}

function Spin({ status }: { status: StepStatus }) {
  if (status === 'running') return <span className="ico running" aria-hidden />;
  if (status === 'done') return <span className="ico done" aria-hidden>✓</span>;
  if (status === 'failed') return <span className="ico failed" aria-hidden>✕</span>;
  return <span className="ico" aria-hidden />;
}

export function WorkflowView({ documents, past }: { documents: DocLite[]; past: PastWorkflowJob[] }) {
  const router = useRouter();
  const [docs, setDocs] = useState<DocLite[]>(documents);
  const [goal, setGoal] = useDraft('ao_draft_workflow');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<LiveStep[]>([]);
  const [dropped, setDropped] = useState<{ title: string; tool: string; reason: string }[]>([]);
  const [final, setFinal] = useState<Final | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorLogin, setErrorLogin] = useState(false);
  const [viewPast, setViewPast] = useState<PastWorkflowJob | null>(null);

  useEffect(() => {
    setDocs(documents);
    setSelected((prev) => {
      const ids = new Set(documents.map((d) => d.id));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next;
    });
  }, [documents]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function upsert(index: number, patch: Partial<LiveStep> & { title?: string; tool?: string }) {
    setSteps((prev) => {
      const existing = prev.find((s) => s.index === index);
      if (existing) return prev.map((s) => (s.index === index ? { ...s, ...patch } : s));
      const fresh: LiveStep = {
        index,
        title: patch.title ?? `Step ${index + 1}`,
        tool: patch.tool ?? '',
        status: patch.status ?? 'idle',
        streamText: '',
        toolNotes: [],
        note: '',
        error: '',
        ...patch,
      };
      return [...prev, fresh].sort((a, b) => a.index - b.index);
    });
  }

  async function run() {
    const g = goal.trim();
    if (!g || running) return;
    if (selected.size === 0) {
      setError('Pick at least one document for this job.');
      return;
    }
    setRunning(true);
    setError(null);
    setErrorLogin(false);
    setFinal(null);
    setSteps([]);
    setDropped([]);
    setViewPast(null);

    try {
      const res = await fetch('/api/workflow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: g, documentIds: [...selected] }),
      });
      if (!res.ok) {
        setErrorLogin(res.status === 401);
        setError(await readError(res));
        setRunning(false);
        return;
      }
      await readNdjson<WfEvent>(res, (ev) => {
        if (ev.type === 'step') {
          if (ev.status === 'running') {
            upsert(ev.index, { title: ev.title, tool: ev.tool, status: 'running', streamText: '', toolNotes: [], note: '', error: '' });
          } else if (ev.status === 'done') {
            upsert(ev.index, { title: ev.title, tool: ev.tool, status: 'done', note: noteForStep(ev.tool, 'done', ev.output), streamText: '' });
          } else {
            upsert(ev.index, { title: ev.title, tool: ev.tool, status: 'failed', error: ev.error ?? 'Step failed.' });
          }
        } else if (ev.type === 'plan') {
          setDropped(ev.dropped);
          setSteps((prev) => {
            const next = [...prev];
            for (const ps of ev.steps) {
              if (!next.some((s) => s.index === ps.index)) {
                next.push({ index: ps.index, title: ps.title, tool: ps.tool, status: 'idle', streamText: '', toolNotes: [], note: '', error: '' });
              }
            }
            return next.sort((a, b) => a.index - b.index);
          });
        } else if (ev.type === 'delta') {
          setSteps((prev) => prev.map((s) => (s.index === ev.index ? { ...s, streamText: s.streamText + ev.text } : s)));
        } else if (ev.type === 'tool') {
          setSteps((prev) =>
            prev.map((s) =>
              s.index === ev.index
                ? { ...s, toolNotes: [...s.toolNotes, { name: ev.name, args: JSON.stringify(ev.args).slice(0, 90), result: ev.result }] }
                : s,
            ),
          );
        } else if (ev.type === 'done') {
          setFinal({ jobId: ev.jobId, output: ev.output, costUsd: ev.costUsd, documentId: ev.documentId });
        } else if (ev.type === 'error') {
          setError(ev.message);
        }
      });
    } catch (e) {
      const base = e instanceof Error ? e.message : 'Network error.';
      setError(`${base} The job may still finish on the server — click Refresh to check.`);
    } finally {
      setRunning(false);
      router.refresh();
    }
  }

  // What the Steps and Result panels show: the live run, or a past job you opened.
  const showingPast = !running && viewPast !== null;
  const shownSteps: LiveStep[] = showingPast
    ? viewPast!.steps.map((s) => ({
        index: s.index,
        title: s.title,
        tool: s.tool,
        status: s.status as StepStatus,
        streamText: '',
        toolNotes: [],
        note: noteForStep(s.tool, s.status as StepStatus, s.output ?? undefined, s.error ?? undefined),
        error: s.error ?? '',
      }))
    : steps;
  const shownFinal: Final | null = showingPast
    ? viewPast!.output
      ? { jobId: viewPast!.id, output: viewPast!.output, costUsd: viewPast!.costUsd, documentId: viewPast!.documentId }
      : null
    : final;
  const shownError = showingPast ? viewPast!.error : error;

  return (
    <>
      <div className="hero">
        <div>
          <div className="label" style={{ marginBottom: 10 }}>
            workflow / multi-step jobs
          </div>
          <h1>Hand over a goal. Watch it work.</h1>
          <p className="sub">
            The app plans up to 5 steps using a fixed tool list (read_document, summarise, write_document), runs them one
            by one, streams each step and tool call to the screen, and saves the result as a document.
          </p>
        </div>
        <div className="hero-actions">
          <RefreshButton />
        </div>
      </div>

      <div className="wf-grid">
        {/* ---------- left column: form + steps ---------- */}
        <div className="stack">
          <section className="card">
            <div className="head">
              <h2>New job</h2>
              <span className="tag">max 5 steps</span>
            </div>

            <div className="field">
              <label htmlFor="wf-goal">Goal</label>
              <textarea
                id="wf-goal"
                className="textarea"
                placeholder="e.g. Summarise these 3 files into a one-page brief"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                disabled={running}
                maxLength={1000}
              />
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
              {EXAMPLE_GOALS.map((g) => (
                <button key={g} type="button" className="suggest" style={{ fontSize: 11.5 }} onClick={() => setGoal(g)} disabled={running}>
                  {truncate(g, 52)}
                </button>
              ))}
            </div>

            <div className="label" style={{ marginBottom: 8 }}>
              Files ({selected.size} selected)
            </div>
            {docs.length === 0 ? (
              <div className="empty" style={{ marginBottom: 14 }}>
                <b>No readable files yet</b>
                Upload files in <Link href="/ask" className="cyan">Ask</Link> first (PDF, text or markdown), then come back
                to hand over a goal.
              </div>
            ) : (
              <>
                <div className="file-pick">
                  {docs.map((d) => (
                    <label key={d.id}>
                      <input type="checkbox" checked={selected.has(d.id)} onChange={() => toggle(d.id)} disabled={running} />
                      <span style={{ wordBreak: 'break-all' }}>{d.name}</span>
                      <span className="label" style={{ marginLeft: 'auto' }}>
                        {d.kind}
                      </span>
                    </label>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setSelected(new Set(docs.map((d) => d.id)))}
                    disabled={running}
                  >
                    Select all
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSelected(new Set())} disabled={running}>
                    Clear
                  </button>
                </div>
              </>
            )}

            {error && !showingPast && (
              <div className="banner err" style={{ marginBottom: 12 }} role="alert">
                <div>
                  {error}
                  {errorLogin && <LoginLinks />}
                </div>
              </div>
            )}

            <button type="button" className="btn btn-primary" style={{ width: '100%' }} onClick={() => void run()} disabled={running || !goal.trim() || docs.length === 0}>
              {running ? (
                <>
                  <span className="spin" /> Running the plan…
                </>
              ) : (
                'Plan and run'
              )}
            </button>
          </section>

          <section className="card">
            <div className="head">
              <h2>Steps</h2>
              <span className="tag">{showingPast ? 'past run' : running ? 'live' : shownSteps.length > 0 ? 'finished' : 'waiting'}</span>
            </div>

            {showingPast && (
              <div className="banner" style={{ marginBottom: 12 }}>
                <span>Showing a past run from {fmtDate(viewPast!.createdAt)}.</span>
                <button type="button" className="btn btn-sm btn-ghost" style={{ marginLeft: 'auto' }} onClick={() => setViewPast(null)}>
                  Back to live
                </button>
              </div>
            )}

            {shownSteps.length === 0 ? (
              <div className="empty">
                <b>No steps yet</b>
                Each step appears here as it runs: plan → read → summarise → write. Tool names and streamed text show as
                they arrive.
              </div>
            ) : (
              <div className="steps">
                {shownSteps.map((s) => (
                  <div key={s.index} className={`step ${s.status}`}>
                    <div className="step-head">
                      <Spin status={s.status} />
                      <span className="idx">{String(s.index).padStart(2, '0')}</span>
                      <span className="step-title">{s.title}</span>
                      <span className="step-tool">{s.tool}</span>
                      <span className="step-state">{s.status === 'running' ? 'running…' : s.status}</span>
                    </div>
                    {s.toolNotes.length > 0 && (
                      <div>
                        {s.toolNotes.map((t, i) => (
                          <div key={i} className="tool-note">
                            → {t.name}({t.args}) ✓ {t.result}
                          </div>
                        ))}
                      </div>
                    )}
                    {s.streamText && <pre className="stream">{s.streamText}</pre>}
                    {!s.streamText && s.note && (
                      <pre className="stream" style={{ maxHeight: 130 }}>
                        {s.note}
                      </pre>
                    )}
                    {s.error && (
                      <div className="banner err" style={{ marginTop: 8 }}>
                        {s.error}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {dropped.length > 0 && !showingPast && (
              <div className="footnote">
                <div>
                  filtered out: <b>{dropped.map((d) => `${d.tool} (${d.reason})`).join(', ')}</b>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* ---------- right column: result + past jobs ---------- */}
        <div className="stack">
          <section className="card">
            <div className="head">
              <h2>Result</h2>
              <span className="tag">{shownFinal ? 'saved document' : running ? 'working' : 'final document'}</span>
            </div>

            {shownError && !shownFinal && (
              <div className="banner err" style={{ marginBottom: 12 }} role="alert">
                <div>
                  <b>This job failed.</b>
                  <div style={{ marginTop: 3 }}>{shownError}</div>
                </div>
              </div>
            )}

            {running && !shownFinal && (
              <div className="empty">
                <b>
                  <span className="spin" style={{ marginRight: 8 }} />
                  Working through the steps…
                </b>
                Text streams into the step list on the left as the model writes.
              </div>
            )}

            {!running && !shownFinal && !shownError && (
              <div className="empty">
                <b>The final document appears here</b>
                The last step is always write_document. The result is saved to your files, so you can ask questions about
                it in Ask.
              </div>
            )}

            {shownFinal && (
              <>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
                  <span className="badge badge-ok">done</span>
                  {shownFinal.costUsd !== null && <span className="badge">cost {formatUsd(shownFinal.costUsd)}</span>}
                  {shownFinal.documentId && <span className="badge badge-run">saved as a document</span>}
                  <Link href={`/runs?job=${shownFinal.jobId}`} className="btn-link" style={{ marginLeft: 'auto' }}>
                    Open in Runs →
                  </Link>
                  <button
                    type="button"
                    className="btn btn-sm"
                    title="Download the final document as a Markdown file"
                    onClick={() =>
                      downloadText(
                        safeFilename(`brief-${shownFinal.jobId.slice(0, 8)}.md`),
                        shownFinal.output,
                        'text/markdown;charset=utf-8',
                      )
                    }
                  >
                    Download .md
                  </button>
                </div>
                <div className="chunk-box" style={{ maxHeight: 'none', padding: '16px 18px' }}>
                  <Markdown text={shownFinal.output} />
                </div>
              </>
            )}
          </section>

          <section className="card">
            <div className="head">
              <h2>Past jobs</h2>
              <span className="tag">{past.length}</span>
            </div>
            {past.length === 0 ? (
              <div className="empty" style={{ padding: '18px 14px' }}>
                <b>No workflow jobs yet</b>
                Finished jobs are kept here with their steps and result.
              </div>
            ) : (
              past.map((j) => (
                <div key={j.id} className="past-item">
                  <StatusBadge status={j.status} />
                  <div className="past-title" title={j.goal}>
                    {truncate(j.title, 46)}
                  </div>
                  <span className="mono muted nowrap" style={{ fontSize: 11 }}>
                    {formatUsd(j.costUsd)} · {timeAgo(j.createdAt)}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setViewPast(j);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    disabled={running}
                  >
                    Open
                  </button>
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </>
  );
}
