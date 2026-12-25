// The ONE place that calls a model. Every AI feature goes through callModel().
// It loads the versioned prompt file, calls the model, validates the reply,
// retries once on a bad reply, falls back to the fallback model on a hard error,
// and writes a runs row with tokens, cost, latency and status.
import fs from 'node:fs';
import path from 'node:path';
import OpenAI from 'openai';
import { zodToJsonSchema } from 'zod-to-json-schema';
import type { ZodType, ZodTypeDef } from 'zod';
import { and, eq, gte, sql } from 'drizzle-orm';
import { config } from '@/config';
import { getDb } from '@/db';
import { runs } from '@/db/schema';
import { computeCost, estimateTokens } from './cost';
import { canRetry, checkDailyCap, fallbackModels, GuardError } from './guard';

export type TextPart = { type: 'text'; text: string };
export type ImagePart = { type: 'image_url'; image_url: { url: string; detail?: 'auto' | 'low' | 'high' } };
export type Msg = { role: 'system' | 'user' | 'assistant'; content: string | Array<TextPart | ImagePart> };

export type ToolDef = {
  name: string;
  description: string;
  /** JSON Schema for the arguments object */
  parameters: Record<string, unknown>;
  run: (args: Record<string, unknown>) => Promise<string>;
};

export type RunMeta = {
  id: string | null;
  model: string;
  promptVersion: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  latencyMs: number;
  status: 'ok' | 'error' | 'refused';
  error: string | null;
  retried: boolean;
  usedFallback: boolean;
};

export class AiError extends Error {
  code: string;
  raw?: string;
  run?: RunMeta;
  constructor(code: string, message: string, extra?: { raw?: string; run?: RunMeta }) {
    super(message);
    this.name = 'AiError';
    this.code = code;
    this.raw = extra?.raw;
    this.run = extra?.run;
  }
}

export type CallModelOpts = {
  /** Prompt file name in /prompts without .md, for example "answer.v1". Saved on the run. */
  promptVersion: string;
  messages: Msg[];
  /** Native tool calling. The client runs each tool and feeds the result back to the model. */
  tools?: ToolDef[];
  /** When set, the reply must parse as JSON and pass this Zod schema. */
  schema?: ZodType<unknown, ZodTypeDef, unknown>;
  /** When set, text is streamed to this callback as it arrives. */
  stream?: (text: string) => void;
  onToolCall?: (info: { name: string; args: unknown; result: string }) => void;
  jobId?: string | null;
  stepId?: string | null;
  userId?: string | null;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  schemaName?: string;
};

export type CallModelResult = { text: string; parsed?: unknown; run: RunMeta };

type ApiMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;

// ---------- prompt files ----------

const promptCache = new Map<string, string>();

export function promptPath(version: string): string {
  return path.join(process.cwd(), 'prompts', `${version}.md`);
}

export function loadPrompt(version: string): string {
  if (!/^[a-z0-9_.-]+$/i.test(version)) throw new Error(`Invalid prompt version: ${version}`);
  const useCache = process.env.NODE_ENV === 'production';
  if (useCache && promptCache.has(version)) return promptCache.get(version)!;
  const full = promptPath(version);
  if (!fs.existsSync(full)) throw new Error(`Prompt file not found: prompts/${version}.md`);
  const text = fs.readFileSync(full, 'utf8');
  if (useCache) promptCache.set(version, text);
  return text;
}

function schemaText(schema: ZodType<unknown, ZodTypeDef, unknown>, name: string): string {
  const json = zodToJsonSchema(schema, { name, $refStrategy: 'none', target: 'openAi' }) as Record<string, unknown>;
  const defs = json.definitions as Record<string, Record<string, unknown>> | undefined;
  const root = (defs?.[name] ?? json) as Record<string, unknown>;
  const clean: Record<string, unknown> = { ...root };
  delete clean.$schema;
  delete clean.definitions;
  delete clean.default;
  return JSON.stringify(clean);
}

// ---------- reply parsing ----------

export function parseJsonReply(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  let t = text.trim();
  if (t.startsWith('```')) {
    t = t.replace(/^```[a-zA-Z]*\s*/, '').replace(/```\s*$/, '').trim();
  }
  try {
    return { ok: true, value: JSON.parse(t) };
  } catch {
    // find the outermost JSON object in the reply
  }
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return { ok: true, value: JSON.parse(t.slice(start, end + 1)) };
    } catch (e) {
      return { ok: false, error: `Reply is not valid JSON: ${(e as Error).message}` };
    }
  }
  return { ok: false, error: 'Reply did not contain a JSON object.' };
}

export function validateReply(
  text: string,
  schema: ZodType<unknown, ZodTypeDef, unknown>,
  schemaName: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  const parsed = parseJsonReply(text);
  if (!parsed.ok) return parsed;
  const res = schema.safeParse(parsed.value);
  if (res.success) return { ok: true, value: res.data };
  const issues = res.error.issues
    .slice(0, 6)
    .map((i) => `${i.path.join('.') || schemaName}: ${i.message}`);
  return { ok: false, error: `Schema validation failed: ${issues.join('; ')}` };
}

export function describeError(err: unknown): string {
  if (err instanceof OpenAI.APIError) {
    const status = err.status ?? 'error';
    const msg = (err.error as { message?: string } | undefined)?.message ?? err.message;
    return `Provider error ${status}: ${msg}`;
  }
  if (err instanceof Error) return err.message;
  return String(err);
}

// ---------- client + cost ----------

export function getClient(): OpenAI {
  if (!config.aiApiKey) {
    throw new GuardError(
      'NO_API_KEY',
      'AI_API_KEY is not set. Add a key to .env.local. Free option: Google AI Studio (Gemini API). For another OpenAI-compatible endpoint, also set AI_BASE_URL and the model names.',
    );
  }
  return new OpenAI({
    apiKey: config.aiApiKey,
    baseURL: config.aiBaseUrl,
    maxRetries: 0, // our own retry + fallback logic below
    timeout: 90_000,
  });
}

/** Total USD spent today (UTC). Used by the daily cap and the dashboard. */
export async function getTodayCostUsd(userId?: string | null): Promise<number> {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const conds = [gte(runs.createdAt, start)];
  if (userId) conds.push(eq(runs.userId, userId));
  const rows = await getDb()
    .select({ total: sql<string>`coalesce(sum(${runs.costUsd}), 0)` })
    .from(runs)
    .where(and(...conds));
  return Number(rows[0]?.total ?? 0);
}

type RunInsert = {
  userId: string | null;
  jobId: string | null;
  stepId: string | null;
  model: string;
  promptVersion: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  latencyMs: number;
  status: 'ok' | 'error' | 'refused';
  error: string | null;
  rawOutput: string | null;
};

async function saveRun(v: RunInsert): Promise<string | null> {
  try {
    const [row] = await getDb().insert(runs).values(v as never).returning({ id: runs.id });
    return row?.id ?? null;
  } catch (e) {
    console.error('[runs] could not write run row:', e);
    return null;
  }
}

/** Record a refusal (weak retrieval / "I don't know" guard) as a saved call with zero cost. */
export async function logRefusal(opts: {
  jobId: string | null;
  stepId: string | null;
  userId?: string | null;
  promptVersion: string;
  latencyMs: number;
  note: string;
}): Promise<RunMeta> {
  const model = 'none (retrieval guard)';
  const id = await saveRun({
    userId: opts.userId ?? null,
    jobId: opts.jobId,
    stepId: opts.stepId,
    model,
    promptVersion: opts.promptVersion,
    tokensIn: 0,
    tokensOut: 0,
    costUsd: 0,
    latencyMs: opts.latencyMs,
    status: 'refused',
    error: null,
    rawOutput: opts.note,
  });
  return {
    id,
    model,
    promptVersion: opts.promptVersion,
    tokensIn: 0,
    tokensOut: 0,
    costUsd: 0,
    latencyMs: opts.latencyMs,
    status: 'refused',
    error: null,
    retried: false,
    usedFallback: false,
  };
}

// ---------- the model call ----------

type InvokeOpts = {
  model: string;
  messages: ApiMessage[];
  tools?: ToolDef[];
  stream?: (text: string) => void;
  onToolCall?: (info: { name: string; args: unknown; result: string }) => void;
  temperature: number;
  maxTokens: number;
  json: boolean;
};

async function invoke(client: OpenAI, o: InvokeOpts): Promise<{ text: string; inTok: number; outTok: number }> {
  // Optional provider hint. Gemini's OpenAI-compatible API maps reasoning_effort to its thinking level,
  // which keeps thinking tokens from eating the reply budget.
  // (The SDK type lists only low/medium/high; Gemini also accepts "minimal".)
  const effort: { reasoning_effort?: 'low' | 'medium' | 'high' } = config.aiReasoningEffort
    ? { reasoning_effort: config.aiReasoningEffort as 'low' | 'medium' | 'high' }
    : {};

  // 1. Native tool calling: the model asks for tools, we run them and call again, until it answers with text.
  if (o.tools && o.tools.length > 0) {
    const toolDefs: OpenAI.Chat.Completions.ChatCompletionTool[] = o.tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
    const messages = [...o.messages];
    let inTok = 0;
    let outTok = 0;
    for (let i = 0; i < config.maxPlanAttempts; i++) {
      const r = await client.chat.completions.create({
        model: o.model,
        messages,
        tools: toolDefs,
        tool_choice: 'auto',
        temperature: o.temperature,
        max_tokens: o.maxTokens,
        ...effort,
      });
      inTok += r.usage?.prompt_tokens ?? estimateTokens(JSON.stringify(messages));
      const msg = r.choices[0]?.message;
      if (!msg) throw new Error('The model returned no choices.');
      const calls = msg.tool_calls ?? [];
      if (calls.length === 0) {
        const text = msg.content ?? '';
        outTok += r.usage?.completion_tokens ?? estimateTokens(text);
        if (o.stream && text) o.stream(text);
        return { text, inTok, outTok };
      }
      outTok += r.usage?.completion_tokens ?? 0;
      messages.push({ role: 'assistant', content: msg.content ?? null, tool_calls: calls });
      for (const call of calls) {
        let args: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(call.function.arguments || '{}') as unknown;
          if (parsed && typeof parsed === 'object') args = parsed as Record<string, unknown>;
        } catch {
          args = {};
        }
        const tool = o.tools.find((t) => t.name === call.function.name);
        let result: string;
        if (!tool) result = `Tool error: unknown tool "${call.function.name}".`;
        else {
          try {
            result = await tool.run(args);
          } catch (e) {
            result = `Tool error: ${e instanceof Error ? e.message : String(e)}`;
          }
        }
        o.onToolCall?.({ name: call.function.name, args, result });
        messages.push({ role: 'tool', tool_call_id: call.id, content: result });
      }
    }
    throw new Error('The model kept calling tools after the step limit.');
  }

  // 2. Streaming: text goes to the caller as it arrives.
  if (o.stream) {
    const s = await client.chat.completions.create({
      model: o.model,
      messages: o.messages,
      temperature: o.temperature,
      max_tokens: o.maxTokens,
      stream: true,
      stream_options: { include_usage: true },
      ...(o.json ? { response_format: { type: 'json_object' as const } } : {}),
      ...effort,
    });
    let text = '';
    let inTok = 0;
    let outTok = 0;
    for await (const chunk of s) {
      const delta = chunk.choices?.[0]?.delta?.content;
      if (delta) {
        text += delta;
        o.stream(delta);
      }
      const usage = (chunk as { usage?: { prompt_tokens?: number; completion_tokens?: number } }).usage;
      if (usage) {
        inTok = usage.prompt_tokens ?? inTok;
        outTok = usage.completion_tokens ?? outTok;
      }
    }
    return {
      text,
      inTok: inTok || estimateTokens(JSON.stringify(o.messages)),
      outTok: outTok || estimateTokens(text),
    };
  }

  // 3. Plain call.
  const r = await client.chat.completions.create({
    model: o.model,
    messages: o.messages,
    temperature: o.temperature,
    max_tokens: o.maxTokens,
    ...(o.json ? { response_format: { type: 'json_object' as const } } : {}),
    ...effort,
  });
  const text = r.choices[0]?.message?.content ?? '';
  return {
    text,
    inTok: r.usage?.prompt_tokens ?? estimateTokens(JSON.stringify(o.messages)),
    outTok: r.usage?.completion_tokens ?? estimateTokens(text),
  };
}

export async function callModel(opts: CallModelOpts): Promise<CallModelResult> {
  const started = Date.now();
  const promptVersion = opts.promptVersion;
  const jobId = opts.jobId ?? null;
  const stepId = opts.stepId ?? null;
  const models = fallbackModels(opts.model ?? config.model, config.fallbackModel);
  const maxTokens = opts.maxTokens ?? config.maxOutputTokens;
  const temperature = opts.temperature ?? config.temperature;
  const schemaName = opts.schemaName ?? 'result';

  const systemText =
    loadPrompt(promptVersion) +
    (opts.schema
      ? `\n\nReply with ONLY one JSON object that matches this JSON Schema:\n${schemaText(opts.schema, schemaName)}`
      : '');
  const baseMessages: ApiMessage[] = [
    { role: 'system', content: systemText },
    ...(opts.messages as unknown as ApiMessage[]),
  ];

  let tokensIn = 0;
  let tokensOut = 0;
  let retried = false;
  let usedFallback = false;
  let lastRaw = '';
  let lastError = '';
  let lastErrorKind: 'provider' | 'schema' | 'empty' = 'provider';

  const commit = async (v: {
    status: 'ok' | 'error';
    model: string;
    text: string;
    error?: string | null;
  }): Promise<RunMeta> => {
    const latencyMs = Date.now() - started;
    const costUsd = computeCost(v.model, tokensIn, tokensOut);
    const error = v.error ?? null;
    const id = await saveRun({
      userId: opts.userId ?? null,
      jobId,
      stepId,
      model: v.model,
      promptVersion,
      tokensIn,
      tokensOut,
      costUsd,
      latencyMs,
      status: v.status,
      error,
      rawOutput: v.text ? v.text.slice(0, 20000) : null,
    });
    return {
      id,
      model: v.model,
      promptVersion,
      tokensIn,
      tokensOut,
      costUsd,
      latencyMs,
      status: v.status,
      error,
      retried,
      usedFallback,
    };
  };

  const fail = async (code: string, message: string, model: string): Promise<never> => {
    const meta = await commit({ status: 'error', model, text: lastRaw, error: message });
    throw new AiError(code, message, { raw: lastRaw || undefined, run: meta });
  };

  // Guard: daily cost cap (per user and global), checked before any paid call.
  try {
    checkDailyCap(await getTodayCostUsd(opts.userId ?? null), config.dailyCapUsd, 'user');
  } catch (e) {
    if (e instanceof GuardError) return fail('DAILY_CAP', e.message, models[0]);
    throw e;
  }
  try {
    checkDailyCap(await getTodayCostUsd(null), config.globalDailyCapUsd, 'global');
  } catch (e) {
    if (e instanceof GuardError) return fail('DAILY_CAP', e.message, models[0]);
    throw e;
  }

  // Guard: the provider must be configured.
  let client: OpenAI;
  try {
    client = getClient();
  } catch (e) {
    if (e instanceof GuardError) return fail('NO_API_KEY', e.message, models[0]);
    throw e;
  }

  for (let mi = 0; mi < models.length; mi++) {
    const model = models[mi];
    if (mi > 0) usedFallback = true;
    let messages: ApiMessage[] = [...baseMessages];
    let movedToFallback = false;

    for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
      // Re-check the daily cap right before each paid call to limit concurrent overshoot.
      try {
        checkDailyCap(await getTodayCostUsd(opts.userId ?? null), config.dailyCapUsd, 'user');
      } catch (e) {
        if (e instanceof GuardError) return fail('DAILY_CAP', e.message, model);
        throw e;
      }
      try {
        checkDailyCap(await getTodayCostUsd(null), config.globalDailyCapUsd, 'global');
      } catch (e) {
        if (e instanceof GuardError) return fail('DAILY_CAP', e.message, model);
        throw e;
      }
      let res: { text: string; inTok: number; outTok: number };
      try {
        res = await invoke(client, {
          model,
          messages,
          tools: opts.tools,
          stream: opts.stream,
          onToolCall: opts.onToolCall,
          temperature,
          maxTokens,
          json: Boolean(opts.schema),
        });
      } catch (err) {
        // Hard error: stop retrying this model and move to the fallback model if there is one.
        lastError = describeError(err);
        lastErrorKind = 'provider';
        movedToFallback = true;
        break;
      }

      tokensIn += res.inTok;
      tokensOut += res.outTok;
      lastRaw = res.text;

      if (!opts.schema) {
        if (res.text.trim().length > 0) {
          const meta = await commit({ status: 'ok', model, text: res.text });
          return { text: res.text, run: meta };
        }
        lastError = 'The model returned an empty reply.';
        lastErrorKind = 'empty';
      } else {
        const checked = validateReply(res.text, opts.schema, schemaName);
        if (checked.ok) {
          const meta = await commit({ status: 'ok', model, text: res.text });
          return { text: res.text, parsed: checked.value, run: meta };
        }
        lastError = checked.error;
        lastErrorKind = 'schema';
      }

      // Retry once, and tell the model what was wrong with its last reply.
      if (canRetry(attempt)) {
        retried = true;
        messages = [
          ...baseMessages,
          { role: 'assistant', content: res.text || '(empty reply)' },
          {
            role: 'user',
            content: `Your previous reply was rejected. ${lastError}\nReply again with ${
              opts.schema ? 'ONLY one valid JSON object that matches the JSON Schema' : 'a non-empty answer'
            }. No commentary.`,
          },
        ];
      }
    }

    // A schema failure after retry is a final failure for that model: do not burn more calls on the fallback.
    // A hard provider error moves on to the fallback model.
    if (!movedToFallback) break;
  }

  const finalModel = usedFallback ? models[models.length - 1] : models[0];
  return fail(
    lastErrorKind === 'schema' ? 'SCHEMA_INVALID' : 'MODEL_FAILED',
    lastError || 'The model call failed.',
    finalModel,
  );
}
