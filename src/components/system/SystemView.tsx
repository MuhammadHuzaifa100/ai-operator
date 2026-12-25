'use client';

import Link from 'next/link';
import { useState } from 'react';
import { formatUsd } from '@/ai/cost';
import { fmtInt, fmtMs, timeAgo } from '@/lib/format';

export type NodeRun = {
  id: string;
  createdAt: string;
  model: string;
  promptVersion: string;
  status: string;
  latencyMs: number;
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  error: string | null;
  jobId: string | null;
};

export type SystemNode = {
  key: string;
  idx: string;
  name: string;
  file: string;
  statValue: string;
  statLabel: string;
  detail: string;
  live: boolean;
  runs: NodeRun[];
};

function dotClass(status: string): string {
  if (status === 'ok') return 'st';
  if (status === 'error') return 'st f';
  if (status === 'refused') return 'st w';
  return 'st m';
}

function StatBadge({ n }: { n: number }) {
  if (n <= 0) return null;
  return <span className="badge badge-ok">{n} live job{n === 1 ? '' : 's'}</span>;
}

export function SystemView({ nodes, runningJobs }: { nodes: SystemNode[]; runningJobs: number }) {
  const [selectedKey, setSelectedKey] = useState<string>('model');
  const selected = nodes.find((n) => n.key === selectedKey) ?? nodes[0];

  return (
    <div className="grid">
      <section className="card">
        <div className="head">
          <h2>Pipeline</h2>
          <span className="tag">
            {nodes.length} stages · {runningJobs > 0 ? `${runningJobs} live` : 'idle'}
          </span>
        </div>
        <div className="pipe">
          {nodes.map((n) => (
            <div key={n.key} className={`node${n.live && runningJobs > 0 ? ' live' : ''}${n.key === selected.key ? ' sel' : ''}`}>
              <button type="button" className="row-btn" onClick={() => setSelectedKey(n.key)} aria-pressed={n.key === selected.key}>
                <span className="idx">{n.idx}</span>
                <div style={{ minWidth: 0 }}>
                  <div className="nm">{n.name}</div>
                  <div className="file">{n.file}</div>
                </div>
                <div className="stat">
                  <b>{n.statValue}</b>
                  <span>{n.statLabel}</span>
                </div>
              </button>
            </div>
          ))}
        </div>
      </section>

      <aside className="card side-panel">
        <div className="head">
          <h2>
            {selected.idx} · {selected.name}
          </h2>
          <span className="tag">stage</span>
        </div>
        <div className="file" style={{ marginTop: 0, fontSize: 12 }}>
          {selected.file}
        </div>
        <p style={{ fontSize: 13, color: '#c9c9d4', lineHeight: 1.65, margin: '12px 0 14px' }}>{selected.detail}</p>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
          <span className="mono" style={{ fontSize: 20, fontWeight: 600 }}>
            {selected.statValue}
          </span>
          <span className="muted" style={{ fontSize: 12 }}>
            {selected.statLabel}
          </span>
          <StatBadge n={runningJobs} />
        </div>

        <div className="label" style={{ marginBottom: 6 }}>
          last runs for this stage
        </div>
        {selected.runs.length === 0 ? (
          <div className="empty" style={{ padding: '16px 12px', textAlign: 'left' }}>
            {selected.key === 'upload' || selected.key === 'parse' || selected.key === 'chunk'
              ? 'No model calls happen at this stage. Runs appear from the Embed stage onward.'
              : 'No calls recorded for this stage yet.'}
          </div>
        ) : (
          <div className="log">
            {selected.runs.map((r) => (
              <div key={r.id} className="li">
                <span className={dotClass(r.status)} />
                <span className="t">{r.promptVersion}</span>
                <span className="msg" title={r.error ?? r.model}>
                  {r.model} · {fmtInt(r.tokensIn)}/{fmtInt(r.tokensOut)} tok
                </span>
                <span className="ms">
                  {fmtMs(r.latencyMs)} · {formatUsd(r.costUsd)}
                </span>
              </div>
            ))}
          </div>
        )}
        {selected.runs.some((r) => r.jobId) && (
          <div style={{ marginTop: 12, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {selected.runs
              .filter((r) => r.jobId)
              .slice(0, 1)
              .map((r) => (
                <Link key={r.id} className="btn-link" href={`/runs?job=${r.jobId}`}>
                  Open the latest job in Runs →
                </Link>
              ))}
          </div>
        )}

        <div className="footnote">
          <div>
            latest run <b>{selected.runs[0] ? timeAgo(selected.runs[0].createdAt) : '—'}</b>
          </div>
          <div>
            status <b>{selected.runs[0]?.status ?? '—'}</b>
          </div>
        </div>
      </aside>
    </div>
  );
}
