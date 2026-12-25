'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatUsd } from '@/ai/cost';
import { LoginLinks } from '@/components/LoginLinks';
import { RefreshButton } from '@/components/RefreshButton';
import { StatusBadge } from '@/components/StatusBadge';
import { Thumbs } from '@/components/Thumbs';
import { downloadText } from '@/lib/download';
import { chunkSourceLabel, fmtMs } from '@/lib/format';
import { useDraft } from '@/lib/use-draft';
import { readError, readNdjson } from '@/lib/stream';
import type { AskHistoryItem, CitationLite, DocLite, RunEventAsk } from '@/lib/ui-types';

type Message = {
  id: string;
  question: string;
  answer: string;
  refused: boolean;
  citations: CitationLite[];
  runId: string | null;
  costUsd: number | null;
  error: string | null;
  loginRequired?: boolean;
  pending: boolean;
  model: string | null;
  promptVersion: string | null;
  latencyMs: number | null;
};

function fromHistory(h: AskHistoryItem): Message {
  const r = h.result ?? {};
  return {
    id: h.id,
    question: h.question,
    answer: h.answer ?? '',
    refused: Boolean(r.refused),
    citations: Array.isArray(r.citations) ? r.citations : [],
    runId: r.runId ?? null,
    costUsd: typeof r.runCostUsd === 'number' ? r.runCostUsd : null,
    error: h.error,
    pending: false,
    model: r.model ?? null,
    promptVersion: r.promptVersion ?? null,
    latencyMs: null,
  };
}

const SUGGESTIONS = [
  'What was the on-time delivery rate in Q3 2025?',
  'What is the total amount due on invoice INV-2048?',
  'Which certification did Ayesha Khan earn in 2023?',
];

export function AskView({
  initialDocuments,
  initialHistory,
}: {
  initialDocuments: DocLite[];
  initialHistory: AskHistoryItem[];
}) {
  const router = useRouter();
  const [docs, setDocs] = useState<DocLite[]>(initialDocuments);
  const [messages, setMessages] = useState<Message[]>(() => initialHistory.map(fromHistory));
  const [question, setQuestion] = useDraft('ao_draft_ask');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [bannerLogin, setBannerLogin] = useState(false);
  const [selected, setSelected] = useState<CitationLite | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const stickRef = useRef(true);
  const coarseRef = useRef(false);

  useEffect(() => {
    setDocs(initialDocuments);
  }, [initialDocuments]);

  useEffect(() => {
    coarseRef.current = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  }, []);

  // Grow the input with its content (up to the CSS max-height), including a restored draft.
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [question]);

  // Follow new output only when the reader is at the bottom; never yank them while they scroll up.
  useEffect(() => {
    const el = chatRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function onChatScroll() {
    const el = chatRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  function exportThread() {
    if (messages.length === 0) return;
    const lines: string[] = ['# AI Operator thread', ''];
    for (const m of messages) {
      lines.push('## Question', '', m.question, '', '### Answer', '');
      lines.push(m.answer || (m.pending ? '(still running)' : m.error ? `(error: ${m.error})` : '(no answer)'), '');
      if (m.citations.length > 0) {
        lines.push(`Sources: ${m.citations.map((c) => `[${c.n}] ${chunkSourceLabel(c)}`).join(', ')}`, '');
      }
    }
    downloadText('ai-operator-thread.md', lines.join('\n'), 'text/markdown;charset=utf-8');
  }

  const readyDocs = docs.filter((d) => d.status === 'ready' && d.kind !== 'image');

  async function upload(file: File) {
    setBanner(null);
    setBannerLogin(false);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/documents', { method: 'POST', body: fd });
      if (!res.ok) {
        setBannerLogin(res.status === 401);
        setBanner(await readError(res));
        return;
      }
      router.refresh();
    } catch (e) {
      setBanner(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function ask(text?: string) {
    const q = (text ?? question).trim();
    if (!q || busy) return;
    setBanner(null);
    setQuestion('');
    stickRef.current = true;
    setBusy(true);
    const tempId = `tmp-${Date.now()}`;
    setMessages((m) => [
      ...m,
      {
        id: tempId,
        question: q,
        answer: '',
        refused: false,
        citations: [],
        runId: null,
        costUsd: null,
        error: null,
        pending: true,
        model: null,
        promptVersion: null,
        latencyMs: null,
      },
    ]);
    const patch = (fn: (m: Message) => Message) => setMessages((list) => list.map((m) => (m.id === tempId ? fn(m) : m)));

    try {
      const res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      if (!res.ok) {
        const message = await readError(res);
        patch((m) => ({ ...m, pending: false, error: message, loginRequired: res.status === 401 }));
        return;
      }
      await readNdjson<RunEventAsk>(res, (ev) => {
        if (ev.type === 'delta') {
          patch((m) => ({ ...m, answer: m.answer + ev.text }));
        } else if (ev.type === 'done') {
          patch((m) => ({
            ...m,
            id: ev.jobId,
            answer: ev.answer,
            citations: ev.citations,
            refused: ev.refused,
            runId: ev.runId,
            costUsd: ev.costUsd,
            pending: false,
            model: ev.model,
            promptVersion: ev.promptVersion,
            latencyMs: ev.latencyMs,
          }));
        } else if (ev.type === 'error') {
          patch((m) => ({ ...m, pending: false, error: ev.message }));
        }
      });
    } catch (e) {
      const base = e instanceof Error ? e.message : 'Network error.';
      patch((m) => ({
        ...m,
        pending: false,
        error: `${base} The job may still finish on the server — click Refresh to check.`,
      }));
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  return (
    <>
      <div className="hero">
        <div>
          <div className="label" style={{ marginBottom: 10 }}>
            ask / documents
          </div>
          <h1>Ask your documents.</h1>
          <p className="sub">
            Answers come only from your files. Each one cites the exact chunk it used; click a source to read it. If the
            documents do not contain the answer, the app says so instead of guessing.
          </p>
        </div>
        <div className="hero-actions">
          <RefreshButton />
        </div>
      </div>

      <div className="ask-grid">
        {/* ---------- files ---------- */}
        <section className="card">
          <div className="head">
            <h2>Files</h2>
            <span className="tag">{docs.length}</span>
          </div>
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            accept=".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
            }}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ width: '100%', marginBottom: 12 }}
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? (
              <>
                <span className="spin" /> Reading & embedding…
              </>
            ) : (
              '+ Upload file'
            )}
          </button>

          {banner && (
            <div className="banner err" style={{ marginBottom: 10 }}>
              <div>
                {banner}
                {bannerLogin && <LoginLinks />}
              </div>
            </div>
          )}

          {docs.length === 0 ? (
            <div className="empty" style={{ padding: '18px 12px' }}>
              <b>No files yet</b>
              Upload a PDF, text or markdown file to start.
            </div>
          ) : (
            docs.map((d) => (
              <div key={d.id} className="doc-item">
                <div className="doc-name">{d.name}</div>
                <div className="doc-meta">
                  <span>{d.kind}</span>
                  {d.kind !== 'image' && <span>{d.chunkCount} chunks</span>}
                  <StatusBadge status={d.status} />
                </div>
                {d.status === 'failed' && d.error && <div style={{ fontSize: 11, color: '#ffb5a5' }}>{d.error}</div>}
                {d.kind === 'image' && <div style={{ fontSize: 11, color: '#8A8A99' }}>Images cannot be searched. Use Extract.</div>}
              </div>
            ))
          )}
          <div className="label" style={{ marginTop: 12, lineHeight: 1.7 }}>
            pdf · text · markdown
            <br />
            10 MB max
          </div>
        </section>

        {/* ---------- chat ---------- */}
        <section className="card">
          <div className="head">
            <h2>Thread</h2>
            <span className="tag">{readyDocs.length} searchable files</span>
            {messages.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={exportThread}
                title="Download this thread as Markdown"
              >
                Download .md
              </button>
            )}
          </div>

          <div
            className="chat"
            ref={chatRef}
            onScroll={onChatScroll}
            role="log"
            aria-live="polite"
            aria-label="Conversation"
          >
            {messages.length === 0 && (
              <div className="empty" style={{ textAlign: 'left' }}>
                <b>Ask a question about your files</b>
                {readyDocs.length === 0 ? (
                  <span>Upload a file on the left first. The three sample files are a good start.</span>
                ) : (
                  <div className="suggestions" style={{ marginTop: 10 }}>
                    {SUGGESTIONS.map((s) => (
                      <button key={s} type="button" className="suggest" onClick={() => void ask(s)} disabled={busy}>
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id}>
                <div className="msg-row user">
                  <div className="bubble">{m.question}</div>
                </div>
                <div className="msg-row" style={{ marginTop: 8 }}>
                  <div className={`bubble${m.refused ? ' refused' : ''}`} style={{ maxWidth: '94%' }}>
                    {m.pending && !m.answer && (
                      <span className="muted">
                        <span className="spin" style={{ marginRight: 8 }} />
                        Searching your documents…
                      </span>
                    )}
                    {m.answer}
                    {m.pending && m.answer && <span className="muted">▍</span>}
                    {m.error && (
                      <div className="banner err" style={{ marginTop: 8 }}>
                        <div>
                          {m.error}
                          {m.loginRequired && <LoginLinks />}
                        </div>
                      </div>
                    )}
                    {!m.pending && m.citations.length > 0 && (
                      <div className="chips">
                        {m.citations.map((c) => (
                          <button
                            key={c.chunkId}
                            type="button"
                            className={`chip${selected?.chunkId === c.chunkId ? ' on' : ''}`}
                            onClick={() => setSelected(c)}
                            title="Open this source chunk"
                          >
                            [{c.n}] {chunkSourceLabel(c)}
                          </button>
                        ))}
                      </div>
                    )}
                    {!m.pending && (m.model || m.runId) && (
                      <div className="meta">
                        {m.model && <span>{m.model}</span>}
                        {m.promptVersion && <span>{m.promptVersion}</span>}
                        {m.costUsd !== null && <span>{formatUsd(m.costUsd)}</span>}
                        {m.latencyMs !== null && <span>{fmtMs(m.latencyMs)}</span>}
                        {m.refused && <span>refused</span>}
                        {m.runId && <Thumbs runId={m.runId} />}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void ask();
            }}
          >
            <textarea
              ref={taRef}
              className="textarea"
              placeholder={readyDocs.length === 0 ? 'Upload a file first, then ask…' : 'Ask a question about your files…'}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                // Desktop: Enter sends, Shift+Enter adds a line. Touch keyboards and IME input: Enter adds a line.
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !coarseRef.current) {
                  e.preventDefault();
                  void ask();
                }
              }}
              disabled={busy}
              aria-label="Your question"
            />
            <button type="submit" className="btn btn-primary" disabled={busy || !question.trim()}>
              {busy ? <span className="spin" /> : 'Ask'}
            </button>
          </form>
          <div className="label" style={{ marginTop: 8 }}>
            enter sends on desktop · shift+enter adds a line · enter adds a line on phones
          </div>
        </section>

        {/* ---------- source side panel ---------- */}
        <aside className="card side-panel">
          <div className="head">
            <h2>Source</h2>
            <span className="tag">{selected ? 'chunk' : 'pick a chip'}</span>
          </div>
          {selected ? (
            <>
              <div style={{ fontSize: 13, fontWeight: 560, wordBreak: 'break-word' }}>{selected.documentName}</div>
              <div className="label" style={{ margin: '6px 0 10px', lineHeight: 1.7 }}>
                {chunkSourceLabel(selected)}
                <br />
                similarity {selected.similarity.toFixed(3)} · chunk {selected.n}
              </div>
              <div className="chunk-box">{selected.content}</div>
              <button type="button" className="btn btn-sm btn-ghost" style={{ marginTop: 10 }} onClick={() => setSelected(null)}>
                Close
              </button>
            </>
          ) : (
            <div className="empty" style={{ padding: '20px 14px' }}>
              <b>No source open</b>
              Click a source chip on an answer to read the exact chunk it used.
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
