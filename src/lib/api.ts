import { getSessionUser, type SessionUser } from '@/lib/auth';

export function ok(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function fail(message: string, status = 400, code?: string): Response {
  return Response.json({ error: message, code }, { status });
}

/** Returns the signed-in user, or null. Route handlers return 401 when it is null. */
export async function currentUser(): Promise<SessionUser | null> {
  return getSessionUser();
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
