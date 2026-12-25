'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LoginLinks } from '@/components/LoginLinks';
import { readError, readNdjson } from '@/lib/stream';

type EvalEvent =
  | { type: 'start'; total: number }
  | { type: 'progress'; done: number; total: number; name: string; kind: 'ask' | 'extract'; passed: boolean; detail?: string }
  | { type: 'done'; eval: { passed: number; total: number } }
  | { type: 'error'; message: string };

type Item = { name: string; kind: 'ask' | 'extract'; passed: boolean; detail?: string };

export function QualityRunner({ canRun = true }: { canRun?: boolean }) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [total, setTotal] = useState(20);
  const [done, setDone] = useState(0);
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState<string | null>(null);

  async function run() {
    if (running) return;
    setRunning(true);
    setError(null);
    setFinished(null);
    setItems([]);
    setDone(0);
    setTotal(20);
    try {
      const res = await fetch('/api/evals', { method: 'POST' });
      if (!res.ok) {
        setError(await readError(res));
        return;
      }
      await readNdjson<EvalEvent>(res, (ev) => {
        if (ev.type === 'start') {
          setTotal(ev.total);
        } else if (ev.type === 'progress') {
          setDone(ev.done);
          setItems((prev) => [...prev, { name: ev.name, kind: ev.kind, passed: ev.passed, detail: ev.detail }]);
        } else if (ev.type === 'done') {
          setFinished(`${ev.eval.passed} / ${ev.eval.total} passed`);
        } else if (ev.type === 'error') {
          setError(ev.message);
        }
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Network error. Try again.');
    } finally {
      setRunning(false);
      router.refresh();
    }
  }

  const pct = total > 0 ? Math.min(100, (done / total) * 100) : 0;

  return (
    <section className="card">
      <div className="head">
        <h2>Run the test set</h2>
        <span className="tag">costs a few cents · counts toward the daily cap</span>
      </div>
      <p style={{ margin: '0 0 12px', fontSize: 13, color: '#c9c9d4', lineHeight: 1.6 }}>
        This runs 10 ask jobs and 10 extract jobs through the real pipeline, scores them, and saves one row to{' '}
        <span className="mono">evals</span>. Sample files are uploaded once and reused on later runs.
      </p>
      {canRun ? (
        <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={running}>
          {running ? (
            <>
              <span className="spin" /> Running… {done}/{total}
            </>
          ) : (
            'Run the test set (20 samples)'
          )}
        </button>
      ) : (
        <div className="banner">
          <div>
            <b>Sign in to run the test set.</b>
            <div style={{ marginTop: 3 }}>The 20-sample test set runs on your account, not a guest session.</div>
            <LoginLinks />
          </div>
        </div>
      )}

      {(running || done > 0) && (
        <>
          <div className="progress">
            <i style={{ width: `${pct}%` }} />
          </div>
          {finished && !running && (
            <div className="banner ok" style={{ marginBottom: 10 }}>
              Run finished: {finished}. The score card updates above.
            </div>
          )}
          {error && (
            <div className="banner err" style={{ marginBottom: 10 }} role="alert">
              {error}
            </div>
          )}
          <div className="prog-list">
            {items.map((it, i) => (
              <div key={i} className="prog-item">
                <span className="n">{String(i + 1).padStart(2, '0')}</span>
                <span className={it.passed ? 'lime' : 'fail'}>{it.passed ? '✓' : '✗'}</span>
                <span style={{ minWidth: 0 }}>
                  <span>{it.name}</span>
                  {it.detail && <span className="muted"> — {it.detail}</span>}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      {error && !running && done === 0 && (
        <div className="banner err" style={{ marginTop: 12 }} role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
