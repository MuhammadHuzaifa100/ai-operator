// Guardrails live here, in code, not in prompts. Each rule is a few lines and has a test.
import { config } from '@/config';

export type GuardCode =
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_TYPE'
  | 'EMPTY_FILE'
  | 'MAX_STEPS'
  | 'DAILY_CAP'
  | 'NO_API_KEY';

export class GuardError extends Error {
  readonly code: GuardCode;
  constructor(code: GuardCode, message: string) {
    super(message);
    this.name = 'GuardError';
    this.code = code;
  }
}

export type FileKind = 'pdf' | 'text' | 'markdown' | 'image';

const BY_EXT: Record<string, { kind: FileKind; mime: string }> = {
  pdf: { kind: 'pdf', mime: 'application/pdf' },
  txt: { kind: 'text', mime: 'text/plain' },
  text: { kind: 'text', mime: 'text/plain' },
  md: { kind: 'markdown', mime: 'text/markdown' },
  markdown: { kind: 'markdown', mime: 'text/markdown' },
  png: { kind: 'image', mime: 'image/png' },
  jpg: { kind: 'image', mime: 'image/jpeg' },
  jpeg: { kind: 'image', mime: 'image/jpeg' },
  webp: { kind: 'image', mime: 'image/webp' },
};

const BY_MIME: Record<string, FileKind> = {
  'application/pdf': 'pdf',
  'text/plain': 'text',
  'text/markdown': 'markdown',
  'text/x-markdown': 'markdown',
  'image/png': 'image',
  'image/jpeg': 'image',
  'image/webp': 'image',
};

export type UploadCheck =
  | { ok: true; kind: FileKind; mime: string }
  | { ok: false; code: 'FILE_TOO_LARGE' | 'UNSUPPORTED_TYPE' | 'EMPTY_FILE'; message: string };

/** Rule 1 and 2: file size limit (10 MB) and allowed types (PDF, text, markdown, PNG, JPEG, WebP). */
export function checkUpload(file: { name: string; type: string; size: number }): UploadCheck {
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, code: 'EMPTY_FILE', message: 'The file is empty.' };
  }
  if (file.size > config.maxFileBytes) {
    const mb = (file.size / 1024 / 1024).toFixed(1);
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: `The file is ${mb} MB. The limit is ${config.maxFileBytes / 1024 / 1024} MB.`,
    };
  }
  const ext = (file.name.split('.').pop() ?? '').toLowerCase();
  const byExt = BY_EXT[ext];
  const byMime = BY_MIME[file.type];
  const kind = byExt?.kind ?? byMime;
  if (!kind) {
    return {
      ok: false,
      code: 'UNSUPPORTED_TYPE',
      message: 'Unsupported file type. Use PDF, plain text, markdown, PNG, JPEG or WebP.',
    };
  }
  return { ok: true, kind, mime: byExt?.mime ?? file.type };
}

/** Rule 3: a job can have at most 5 steps. */
export function checkStepCount(count: number, max: number = config.maxSteps): void {
  if (count > max) {
    throw new GuardError('MAX_STEPS', `A job can have at most ${max} steps (got ${count}).`);
  }
}

/** Rule 5: daily cost cap. Call before every paid model call. scope = 'user' or 'global'. */
export function checkDailyCap(
  todayCostUsd: number,
  capUsd: number = config.dailyCapUsd,
  scope: 'user' | 'global' = 'user',
): void {
  if (todayCostUsd >= capUsd) {
    const label = scope === 'global' ? 'Global daily' : 'Daily';
    throw new GuardError(
      'DAILY_CAP',
      `${label} cost cap reached: $${todayCostUsd.toFixed(2)} of $${capUsd.toFixed(2)} used today. It resets at midnight UTC.`,
    );
  }
}

/** Rule 6: "I don't know" without a model call when the best match is weak. */
export function isWeakMatch(bestSimilarity: number | null, threshold: number = config.minScore): boolean {
  return bestSimilarity === null || bestSimilarity < threshold;
}

/** Rule 4: retry once on failure. attempt is 0-based. */
export function canRetry(attempt: number, maxRetries: number = config.maxRetries): boolean {
  return attempt < maxRetries;
}

/** Fallback model is only used when it is configured and different from the main model. */
export function fallbackModels(model: string, fallback: string = config.fallbackModel): string[] {
  return fallback && fallback !== model ? [model, fallback] : [model];
}
