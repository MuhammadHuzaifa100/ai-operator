import { AiError } from '@/ai/client';
import { GuardError } from '@/ai/guard';

/** Turn an engine error into a short message that is safe to show in the UI. */
export function userFacingError(e: unknown): { message: string; code?: string } {
  if (e instanceof GuardError) return { message: e.message, code: e.code };
  if (e instanceof AiError) {
    if (e.code === 'SCHEMA_INVALID') {
      return {
        message: 'The model reply did not match the schema, even after one retry. Raw reply saved in Runs.',
        code: e.code,
      };
    }
    return { message: e.message, code: e.code };
  }
  return { message: e instanceof Error ? e.message : String(e), code: undefined };
}
