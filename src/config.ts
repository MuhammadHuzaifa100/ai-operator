// One config file for the whole app: model names, limits, retries, cost cap.
// Keep this file free of imports — client components read plain values from it.

function envNum(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

// Must match the vector(1536) column in src/db/schema.ts and the embedding model.
export const EMBEDDING_DIMS = 1536;

export const config = {
  // --- AI provider (OpenAI-compatible) ---
  aiApiKey: process.env.AI_API_KEY?.trim() ?? '',
  aiBaseUrl: process.env.AI_BASE_URL?.trim() || undefined,
  // Optional. Gemini's OpenAI-compatible API maps this to its thinking level ("minimal", "low", ...).
  aiReasoningEffort: process.env.AI_REASONING_EFFORT?.trim() || undefined,
  model: process.env.AI_MODEL?.trim() || 'gpt-4.1-mini',
  fallbackModel: process.env.AI_FALLBACK_MODEL?.trim() || 'gpt-4.1-nano',
  embedModel: process.env.AI_EMBED_MODEL?.trim() || 'text-embedding-3-small',
  embeddingDims: EMBEDDING_DIMS,
  temperature: envNum('AI_TEMPERATURE', 0.1),
  maxOutputTokens: envNum('AI_MAX_OUTPUT_TOKENS', 1400),

  // --- Prompt files (names in /prompts without .md) ---
  prompts: {
    answer: 'answer.v1',
    extract: 'extract.v2',
    plan: 'plan.v1',
    summarise: 'summarise.v1',
    write: 'write.v2',
  },

  // --- Retrieval ---
  chunkSizeTokens: 800,
  chunkOverlapTokens: 120,
  topK: 6,
  minScore: envNum('RETRIEVAL_MIN_SCORE', 0.35),

  // --- Extraction ---
  maxExtractChars: 24000,

  // --- Retry / fallback ---
  maxRetries: 1,

  // --- Workflow ---
  maxSteps: 5,
  maxPlanAttempts: 5, // hard stop for the native tool loop inside one model call
  maxToolChars: 14000, // per document when read_document runs
  maxMaterialChars: 28000, // total material passed to summarise / write

  // --- Uploads ---
  maxFileBytes: 10 * 1024 * 1024,

  // --- Guest mode (no account) ---
  guestTrialLimit: envNum('GUEST_TRIAL_LIMIT', 30),

  // --- Cost ---
  dailyCapUsd: envNum('DAILY_COST_CAP_USD', 2),
  globalDailyCapUsd: envNum('GLOBAL_DAILY_COST_CAP_USD', 10),
} as const;

export type AppConfig = typeof config;
