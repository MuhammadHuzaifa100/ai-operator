import { and, desc, eq, sql } from 'drizzle-orm';
import { formatUsd, priceFor } from '@/ai/cost';
import { ErrorPanel } from '@/components/ErrorPanel';
import { RefreshButton } from '@/components/RefreshButton';
import { SignInNotice } from '@/components/SignInNotice';
import { config } from '@/config';
import { getDb } from '@/db';
import { runs } from '@/db/schema';
import { errorMessage } from '@/lib/api';
import { fmtInt } from '@/lib/format';
import { getPageActor } from '@/lib/guest';

export const dynamic = 'force-dynamic';

type ModelCard = {
  name: string;
  role: string;
  roleClass: string;
  does: string;
  priceIn: string;
  priceOut: string;
  context: string;
  callsToday: number;
  costToday: number;
  latencies: number[];
};

async function loadModel(name: string, userId: string) {
  const db = getDb();
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);

  const [agg] = await db
    .select({
      callsToday: sql<string>`count(*) filter (where ${runs.createdAt} >= ${todayStart})`,
      costToday: sql<string>`coalesce(sum(${runs.costUsd}) filter (where ${runs.createdAt} >= ${todayStart}), 0)`,
    })
    .from(runs)
    .where(and(eq(runs.userId, userId), eq(runs.model, name)));

  const latRows = await db
    .select({ ms: runs.latencyMs })
    .from(runs)
    .where(and(eq(runs.userId, userId), eq(runs.model, name)))
    .orderBy(desc(runs.createdAt))
    .limit(50);

  return {
    callsToday: Number(agg?.callsToday ?? 0),
    costToday: Number(agg?.costToday ?? 0),
    latencies: latRows.map((r) => r.ms).reverse(),
  };
}

function card(name: string, role: string, roleClass: string, does: string, data: Awaited<ReturnType<typeof loadModel>>): ModelCard {
  const price = priceFor(name);
  return {
    name,
    role,
    roleClass,
    does,
    priceIn: price ? `$${price.in.toFixed(2)}` : 'free / local',
    priceOut: price ? `$${price.out.toFixed(2)}` : '$0',
    context: price?.context ? `${fmtInt(price.context)}` : '—',
    callsToday: data.callsToday,
    costToday: data.costToday,
    latencies: data.latencies,
  };
}

const USAGE: { job: string; model: string; why: string }[] = [
  { job: 'Ask → answer', model: 'main', why: 'Must read six chunks carefully and cite the right one.' },
  { job: 'Extract → fields', model: 'main', why: 'Strict JSON accuracy matters more than speed.' },
  { job: 'Workflow → plan', model: 'main', why: 'One short call; a bad plan wastes every step after it.' },
  { job: 'Workflow → summarise & write', model: 'main', why: 'Has to combine up to five files without losing numbers.' },
  { job: 'Chunk + question embeddings', model: 'embed', why: 'Cheap, fast, and 1536 dimensions for pgvector.' },
  { job: 'Any paid call on a hard error', model: 'fallback', why: 'Only used when the main model returns a provider error, never on a schema miss.' },
];

export default async function ModelsPage() {
  const actor = await getPageActor().catch(() => null);
  if (!actor) return <SignInNotice title="Models" />;
  const user = actor.user;

  let cards: ModelCard[];
  try {
    const [main, fallback, embed] = await Promise.all([
      loadModel(config.model, user.id),
      loadModel(config.fallbackModel, user.id),
      loadModel(config.embedModel, user.id),
    ]);
    cards = [
      card(config.model, 'answers', 'main', 'Answers, extraction, planning, summaries and the final write.', main),
      card(config.fallbackModel, 'fallback', '', 'Takes over only when the main model fails at the provider.', fallback),
      card(config.embedModel, 'retrieval', 'embed', 'Turns chunks and questions into vectors for pgvector search.', embed),
    ];
  } catch (e) {
    return <ErrorPanel title="Could not load the Models page" message={errorMessage(e)} />;
  }

  const totalToday = cards.reduce((n, c) => n + c.costToday, 0);
  const callsToday = cards.reduce((n, c) => n + c.callsToday, 0);
  const maxLat = Math.max(1, ...cards.flatMap((c) => c.latencies));

  return (
    <>
      <div className="hero">
        <div>
          <div className="label" style={{ marginBottom: 10 }}>
            models / what runs and why
          </div>
          <h1>Three models, one price table.</h1>
          <p className="sub">
            Model names, prices and limits all live in config (<span className="mono">src/config.ts</span> and{' '}
            <span className="mono">src/ai/cost.ts</span>). The provider is any OpenAI-compatible endpoint; a local model
            costs $0.
          </p>
        </div>
        <div className="hero-actions">
          <RefreshButton />
        </div>
      </div>

      <div className="models" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: 18 }}>
        {cards.map((c) => (
          <div key={c.name} className="model" style={{ margin: 0 }}>
            <div className="top2">
              <span className="nm2">{c.name}</span>
              <span className={`role ${c.roleClass}`}>{c.role}</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6, lineHeight: 1.5 }}>{c.does}</div>
            <div className="kv">
              <div>
                <b>{c.priceIn}</b>/1M in
              </div>
              <div>
                <b>{c.priceOut}</b>/1M out
              </div>
              <div>
                <b>{c.context}</b>context
              </div>
            </div>
            <div className="kv">
              <div>
                <b>{fmtInt(c.callsToday)}</b>calls today
              </div>
              <div>
                <b>{formatUsd(c.costToday)}</b>cost today
              </div>
              <div>
                <b>{c.latencies.length}</b>recent calls
              </div>
            </div>
            <div className="lat" aria-label={`Latency of the last ${c.latencies.length} calls`}>
              {c.latencies.length === 0 ? (
                <span className="label" style={{ alignSelf: 'center' }}>
                  no calls yet
                </span>
              ) : (
                c.latencies.map((ms, i) => (
                  <i
                    key={i}
                    className={ms >= maxLat * 0.85 ? 'hi' : ''}
                    style={{ height: `${Math.max(6, (ms / maxLat) * 100)}%` }}
                    title={`${ms} ms`}
                  />
                ))
              )}
            </div>
            <div className="label" style={{ marginTop: 8 }}>
              latency · last {c.latencies.length || 50} calls
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-2-1">
        <section className="card">
          <div className="head">
            <h2>Which job uses which model, and why</h2>
            <span className="tag">the one-line version</span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Model</th>
                  <th>Why</th>
                </tr>
              </thead>
              <tbody>
                {USAGE.map((u) => (
                  <tr key={u.job}>
                    <td style={{ fontWeight: 550, whiteSpace: 'nowrap' }}>{u.job}</td>
                    <td>
                      <span className="mono" style={{ fontSize: 11.5 }}>
                        {u.model === 'main' ? config.model : u.model === 'fallback' ? config.fallbackModel : config.embedModel}
                      </span>
                      <div className="label" style={{ marginTop: 3 }}>
                        {u.model}
                      </div>
                    </td>
                    <td style={{ color: '#c9c9d4', fontSize: 12.5 }}>{u.why}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="stack">
          <section className="card">
            <div className="head">
              <h2>Today</h2>
              <span className="tag">all models</span>
            </div>
            <div className="tiles tiles-3" style={{ marginBottom: 0 }}>
              <div className="tile" style={{ padding: '12px 12px 10px' }}>
                <div className="label">calls</div>
                <div className="v" style={{ fontSize: 22 }}>
                  {fmtInt(callsToday)}
                </div>
              </div>
              <div className="tile" style={{ padding: '12px 12px 10px' }}>
                <div className="label">cost</div>
                <div className="v" style={{ fontSize: 22 }}>
                  {formatUsd(totalToday)}
                </div>
              </div>
              <div className="tile" style={{ padding: '12px 12px 10px' }}>
                <div className="label">cap</div>
                <div className="v" style={{ fontSize: 22 }}>
                  {formatUsd(config.dailyCapUsd)}
                </div>
              </div>
            </div>
            <div className="footnote">
              <div>
                endpoint <b>{config.aiBaseUrl ?? 'api.openai.com'}</b>
              </div>
              <div>
                temperature <b>{config.temperature}</b>
              </div>
              <div>
                max output <b>{config.maxOutputTokens} tok</b>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="head">
              <h2>Switching provider</h2>
              <span className="tag">.env.local</span>
            </div>
            <div style={{ fontSize: 12.5, color: '#c9c9d4', lineHeight: 1.7 }}>
              <p style={{ margin: '0 0 8px' }}>
                <b>Hosted:</b> set <span className="mono">AI_API_KEY</span> and keep <span className="mono">AI_BASE_URL</span>{' '}
                empty for OpenAI, or point it at any OpenAI-compatible API.
              </p>
              <p style={{ margin: 0 }}>
                <b>Free:</b> get a Google AI Studio key (Gemini API free tier, no card), then set{' '}
                <span className="mono">AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/</span>,{' '}
                <span className="mono">AI_MODEL=gemini-3.8-flash</span>,{' '}
                <span className="mono">AI_FALLBACK_MODEL=gemini-3.5-flash-lite</span>,{' '}
                <span className="mono">AI_EMBED_MODEL=gemini-embedding-001</span>,{' '}
                <span className="mono">AI_REASONING_EFFORT=minimal</span>. Free-tier content is used to improve Google products.
              </p>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
