import { getSessionUser, type SessionUser } from '@/lib/auth';
import { getTrialState, readApiActor, requireApiActor, type Actor } from '@/lib/guest';

export function ok(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function fail(message: string, status = 400, code?: string): Response {
  return Response.json({ error: message, code }, { status });
}

/** Returns the signed-in user, or null. */
export async function currentUser(): Promise<SessionUser | null> {
  return getSessionUser();
}

/** Signed-in user or the guest for this browser. Read-only: never creates a guest row. */
export async function currentActor(): Promise<Actor | null> {
  try {
    return await readApiActor();
  } catch (e) {
    console.error('[auth] could not resolve the user:', e);
    return null;
  }
}

/** Same as currentActor, but creates the guest row on the first upload or AI job. */
export async function ensureActor(): Promise<Actor | null> {
  try {
    return await requireApiActor();
  } catch (e) {
    console.error('[auth] could not resolve the user:', e);
    return null;
  }
}

export const LOGIN_REQUIRED_MESSAGE =
  'You have used your free tries. Sign in or create a free account to keep going.';

/** 401 with a code the UI checks, so it can show Sign in / Create account buttons. */
export function loginRequired(message = LOGIN_REQUIRED_MESSAGE): Response {
  return fail(message, 401, 'LOGIN_REQUIRED');
}

/** True when a guest has no free tries left. Signed-in users are never limited here. */
export async function trialBlocked(actor: Actor): Promise<boolean> {
  if (!actor.isGuest) return false;
  const state = await getTrialState(actor.user.id);
  return state.blocked;
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = (await req.json()) as unknown;
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
