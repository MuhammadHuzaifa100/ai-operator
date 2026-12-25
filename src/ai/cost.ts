// Token → dollars. Pure functions, safe to import in the browser.

export type ModelPrice = {
  /** USD per 1M input tokens */
  in: number;
  /** USD per 1M output tokens */
  out: number;
  /** context window in tokens, null when unknown */
  context: number | null;
};

// Price table. Unknown models (for example local Ollama models) cost nothing.
export const PRICE_TABLE: Record<string, ModelPrice> = {
  'gpt-4.1': { in: 2.0, out: 8.0, context: 1_047_576 },
  'gpt-4.1-mini': { in: 0.4, out: 1.6, context: 1_047_576 },
  'gpt-4.1-nano': { in: 0.1, out: 0.4, context: 1_047_576 },
  'gpt-4o': { in: 2.5, out: 10.0, context: 128_000 },
  'gpt-4o-mini': { in: 0.15, out: 0.6, context: 128_000 },
  'text-embedding-3-small': { in: 0.02, out: 0, context: 8_191 },
  'text-embedding-3-large': { in: 0.13, out: 0, context: 8_191 },
  'gemini-2.5-flash': { in: 0.3, out: 2.5, context: 1_048_576 },
  'gemini-2.5-flash-lite': { in: 0.1, out: 0.4, context: 1_048_576 },
  'gemini-embedding-001': { in: 0.15, out: 0, context: 2_048 },
};

const KEYS_LONGEST_FIRST = Object.keys(PRICE_TABLE).sort((a, b) => b.length - a.length);

/** Look up a price by exact name, then by prefix/contains (dated snapshots like "gpt-4.1-mini-2025-04-14"). */
export function priceFor(model: string): ModelPrice | null {
  if (!model) return null;
  const m = model.toLowerCase();
  if (PRICE_TABLE[m]) return PRICE_TABLE[m];
  const hit = KEYS_LONGEST_FIRST.find((k) => m.startsWith(k + '-') || m.startsWith(k + ':') || m.includes(k));
  return hit ? PRICE_TABLE[hit] : null;
}

/** Compute USD cost from token counts. Rounded to 6 decimals (a micro-dollar). */
export function computeCost(model: string, tokensIn: number, tokensOut: number): number {
  const p = priceFor(model);
  if (!p) return 0;
  const cost = (Math.max(0, tokensIn) * p.in + Math.max(0, tokensOut) * p.out) / 1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/** Rough token estimate for providers that do not return usage: about 4 characters per token. */
export function estimateTokens(text: string): number {
  return text.length === 0 ? 0 : Math.ceil(text.length / 4);
}

/** $0.0042 for small numbers, $1.23 for larger ones. */
export function formatUsd(n: number): string {
  if (!Number.isFinite(n)) return '$0.0000';
  const abs = Math.abs(n);
  if (abs === 0) return '$0.0000';
  if (abs >= 1) return `$${n.toFixed(2)}`;
  if (abs >= 0.0001) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(6)}`;
}
