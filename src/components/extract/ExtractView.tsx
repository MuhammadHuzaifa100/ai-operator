'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { useRouter } from 'next/navigation';
import { formatUsd } from '@/ai/cost';
import { LoginLinks } from '@/components/LoginLinks';
import { RefreshButton } from '@/components/RefreshButton';
import { StatusBadge } from '@/components/StatusBadge';
import { Thumbs } from '@/components/Thumbs';
import { toCsv } from '@/lib/csv';
import { fmtMs } from '@/lib/format';
import { readError } from '@/lib/stream';
import type { DocLite } from '@/lib/ui-types';

type SchemaOption = { id: string; label: string; description: string };
type ColumnT = { key: string; label: string; type: string };
type RowT = { key: string; label: string; type: string; value: unknown };
type EditRow = { key: string; label: string; type: string; raw: string };

type ExtractResponse = {
  ok?: boolean;
  error?: string;
  code?: string;
  jobId?: string;
  runId?: string;
  columns?: ColumnT[];
  rows?: RowT[];
  costUsd?: number;
  latencyMs?: number;
  model?: string;
  promptVersion?: string;
  retried?: boolean;
};

type Result = {
  jobId: string;
  runId: string;
  schema: string;
  schemaLabel: string;
  fileName: string;
  rows: EditRow[];
  costUsd: number;
  latencyMs: number;
  model: string;
  promptVersion: string;
  retried: boolean;
};

const ACCEPT_EXT = /\.(pdf|txt|md|markdown|png|jpe?g|webp)$/i;
const MAX_BYTES = 10 * 1024 * 1024;

function valueToRaw(type: string, value: unknown): string {
  if (value === null || value === undefined) return '';
  if (type === 'list') return JSON.stringify(value);
  return String(value);
}

function rawToValue(type: string, raw: string): unknown {
  if (type === 'list') {
    try {
      return JSON.parse(raw || '[]');
    } catch {
      return raw;
    }
  }
  if (type === 'number') {
    if (raw.trim() === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return raw;
}

export function ExtractView({
  initialDocuments,
  schemas,
}: {
  initialDocuments: DocLite[];
  schemas: SchemaOption[];
}) {
  const router = useRouter();
  const [docs, setDocs] = useState<DocLite[]>(initialDocuments);
  const [schemaId, setSchemaId] = useState<string>(schemas[0]?.id ?? 'invoice');
  const [docId, setDocId] = useState<string | null>(() => initialDocuments.find((d) => d.status === 'ready')?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [error, setError] = useState<{ message: string; jobId?: string | null; loginRequired?: boolean } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDocs(initialDocuments);
  }, [initialDocuments]);

  const selectedDoc = docs.find((d) => d.id === docId) ?? null;

  async function extract(documentId: string, schema: string, fileName?: string) {
    setBusy(true);
    setBusyLabel('Reading the document and checking every field…');
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentId, schema }),
      });
      const data = (await res.json().catch(() => ({}))) as ExtractResponse;
      if (!res.ok || !data.ok) {
        setError({
          message: data.error ?? `Extraction failed (status ${res.status}).`,
          jobId: data.jobId ?? null,
          loginRequired: res.status === 401 || data.code === 'LOGIN_REQUIRED',
        });
        return;
      }
      const label = schemas.find((s) => s.id === schema)?.label ?? schema;
      setResult({
        jobId: data.jobId ?? '',
        runId: data.runId ?? '',
        schema,
        schemaLabel: label,
        fileName: fileName ?? docs.find((d) => d.id === documentId)?.name ?? 'document',
        rows: (data.rows ?? []).map((r) => ({ key: r.key, label: r.label, type: r.type, raw: valueToRaw(r.type, r.value) })),
        costUsd: data.costUsd ?? 0,
        latencyMs: data.latencyMs ?? 0,
        model: data.model ?? '',
        promptVersion: data.promptVersion ?? '',
        retried: Boolean(data.retried),
      });
      router.refresh();
    } catch (e) {
      setError({ message: e instanceof Error ? e.message : 'Network error. Try again.' });
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  }

  async function uploadAndExtract(file: File) {
    setError(null);
    setResult(null);
    if (!ACCEPT_EXT.test(file.name)) {
      setError({ message: 'Unsupported file type. Use PDF, text, markdown, PNG, JPEG or WebP.' });
      return;
    }
    if (file.size > MAX_BYTES) {
      setError({ message: `The file is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 10 MB.` });
      return;
    }
    setBusy(true);
    setBusyLabel('Uploading the file…');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/documents', { method: 'POST', body: fd });
      if (!res.ok) {
        setError({ message: await readError(res), loginRequired: res.status === 401 });
        setBusy(false);
        setBusyLabel('');
        return;
      }
      const data = (await res.json()) as { documentId: string; name: string };
      setDocId(data.documentId);
      router.refresh();
      await extract(data.documentId, schemaId, data.name);
    } catch (e) {
      setError({ message: e instanceof Error ? e.message : 'Upload failed.' });
      setBusy(false);
      setBusyLabel('');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && !busy) void uploadAndExtract(file);
  }

  function updateRow(key: string, raw: string) {
    setResult((r) => (r ? { ...r, rows: r.rows.map((row) => (row.key === key ? { ...row, raw } : row)) } : r));
  }

  function exportCsv() {
    if (!result) return;
    const csv = toCsv(
      ['Field', 'Value'],
      result.rows.map((r) => [r.label, rawToValue(r.type, r.raw)]),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(result.fileName || 'extraction').replace(/\.[^.]+$/, '')}-${result.schema}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const readyDocs = docs.filter((d) => d.status === 'ready');

  return (
    <>
      <div className="hero">
        <div>
          <div className="label" style={{ marginBottom: 10 }}>
            extract / structured output
          </div>
          <h1>Turn files into clean fields.</h1>
          <p className="sub">
            Drop an invoice, resume or report. The model returns strict JSON for the schema you pick; the reply is
            validated field by field, retried once, and shown as an editable table with CSV export.
          </p>
        </div>
        <div className="hero-actions">
          <RefreshButton />
        </div>
      </div>

      <div className="grid grid-even">
        {/* ---------- input ---------- */}
        <section className="card">
          <div className="head">
            <h2>Input</h2>
            <span className="tag">pdf · image · text</span>
          </div>

          <div className="label" style={{ marginBottom: 8 }}>
            1 · pick a schema
          </div>
          <div className="seg">
            {schemas.map((s) => (
              <button
                key={s.id}
                type="button"
                className={schemaId === s.id ? 'on' : ''}
                onClick={() => setSchemaId(s.id)}
                disabled={busy}
              >
                <div className="seg-title">{s.label}</div>
                <div className="seg-desc">{s.description}</div>
              </button>
            ))}
          </div>

          <div className="label" style={{ marginBottom: 8 }}>
            2 · drop a file or upload
          </div>
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            accept=".pdf,.txt,.md,.markdown,.png,.jpg,.jpeg,.webp,application/pdf,text/plain,text/markdown,image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f && !busy) void uploadAndExtract(f);
            }}
          />
          <div
            className={`dropzone${dragOver ? ' over' : ''}`}
            role="button"
            tabIndex={0}
            onClick={() => !busy && fileRef.current?.click()}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !busy) fileRef.current?.click();
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
          >
            <b>{busy ? busyLabel || 'Working…' : 'Drop a PDF or image here'}</b>
            or click to choose a file · PDF, PNG, JPEG, WebP, text, markdown · 10 MB max
          </div>

          <div className="divider" />

          <div className="label" style={{ marginBottom: 8 }}>
            3 · or use a file you already uploaded
          </div>
          {readyDocs.length === 0 ? (
            <div className="empty" style={{ padding: '16px 12px' }}>
              <b>No ready files yet</b>
              Drop an invoice, resume or report above to get started.
            </div>
          ) : (
            <div style={{ maxHeight: 190, overflowY: 'auto', marginBottom: 12 }}>
              {readyDocs.map((d) => (
                <div key={d.id} className={`doc-item${docId === d.id ? ' selected' : ''}`}>
                  <button type="button" className="pick" onClick={() => setDocId(d.id)} disabled={busy}>
                    <div className="doc-name">{d.name}</div>
                    <div className="doc-meta">
                      <span>{d.kind}</span>
                      <StatusBadge status={d.status} />
                    </div>
                  </button>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%' }}
            disabled={busy || !docId}
            onClick={() => docId && void extract(docId, schemaId)}
          >
            {busy ? (
              <>
                <span className="spin" /> {busyLabel || 'Working…'}
              </>
            ) : (
              `Extract ${schemas.find((s) => s.id === schemaId)?.label.toLowerCase() ?? ''} fields${selectedDoc ? ` from ${selectedDoc.name}` : ''}`
            )}
          </button>

          {error && (
            <div className="banner err" style={{ marginTop: 12 }} role="alert">
              <div>
                <b>{error.loginRequired ? 'Sign in to keep going.' : 'Could not extract this file.'}</b>
                <div style={{ marginTop: 3 }}>{error.message}</div>
                {error.loginRequired && <LoginLinks />}
                {error.jobId && (
                  <div style={{ marginTop: 6 }}>
                    <Link className="btn-link" href={`/runs?job=${error.jobId}`}>
                      Open this job in Runs →
                    </Link>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="label" style={{ marginTop: 12, lineHeight: 1.7 }}>
            images are read with vision · scanned pdfs without a text layer are refused, not guessed
          </div>
        </section>

        {/* ---------- result ---------- */}
        <section className="card">
          <div className="head">
            <h2>Result</h2>
            <span className="tag">{result ? result.schemaLabel : busy ? 'working' : 'editable table'}</span>
          </div>

          {busy && !result && (
            <div className="empty">
              <b>
                <span className="spin" style={{ marginRight: 8 }} />
                {busyLabel || 'Working…'}
              </b>
              One model call, validated against the schema. A second call happens only if the first reply fails validation.
            </div>
          )}

          {!busy && !result && !error && (
            <div className="empty">
              <b>Nothing extracted yet</b>
              Pick a schema, drop a file, and the fields appear here. You can edit every cell before you export CSV.
            </div>
          )}

          {result && (
            <>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
                <button type="button" className="btn btn-sm btn-primary" onClick={exportCsv}>
                  Export CSV
                </button>
                <span className="muted" style={{ fontSize: 12 }}>
                  Was this correct?
                </span>
                {result.runId && <Thumbs runId={result.runId} />}
                <span className="mono muted" style={{ marginLeft: 'auto', fontSize: 11 }}>
                  {result.model} · {result.promptVersion} · {formatUsd(result.costUsd)} · {fmtMs(result.latencyMs)}
                  {result.retried ? ' · retried once' : ''}
                </span>
              </div>

              <div className="table-wrap edit-table">
                <table className="table">
                  <thead>
                    <tr>
                      <th style={{ width: '31%' }}>Field</th>
                      <th>Value (editable)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((row) => (
                      <tr key={row.key}>
                        <td>
                          <div style={{ fontSize: 12.5, fontWeight: 550 }}>{row.label}</div>
                          <div className="label" style={{ marginTop: 2 }}>
                            {row.type}
                          </div>
                        </td>
                        <td>
                          {row.type === 'list' ? (
                            <textarea
                              value={row.raw}
                              onChange={(e) => updateRow(row.key, e.target.value)}
                              spellCheck={false}
                              aria-label={row.label}
                              rows={Math.min(7, Math.max(2, Math.ceil(row.raw.length / 60)))}
                            />
                          ) : (
                            <input
                              value={row.raw}
                              onChange={(e) => updateRow(row.key, e.target.value)}
                              spellCheck={false}
                              aria-label={row.label}
                              placeholder="null (not in the document)"
                            />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="footnote">
                <div>
                  file <b>{result.fileName}</b>
                </div>
                <div>
                  null means the document did not state it
                </div>
                <div>
                  edits stay on this page · export to keep them
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
