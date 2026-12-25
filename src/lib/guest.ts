// Guest sessions: a visitor without an account gets a real user row (scoped by user_id like
// everyone else) plus an httpOnly cookie. A guest can use Ask, Extract and Workflow until the
// trial limit is reached; signing up or logging in moves the guest's files and jobs to the account.
import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { eq, sql } from 'drizzle-orm';
import { config } from '@/config';
import { getDb } from '@/db';
import { documents, evals, feedback, jobs, runs, users } from '@/db/schema';
import { getSessionUser, type SessionUser } from '@/lib/auth';
import { GUEST_COOKIE, guestEmail, isGuestId, trialRemaining } from '@/lib/trial';

const GUEST_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export type Actor = { user: SessionUser; isGuest: boolean };

export type TrialState = { used: number; limit: number; remaining: number; blocked: boolean };

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: GUEST_MAX_AGE_SECONDS,
  };
}

async function getGuestCookieId(): Promise<string | null> {
  try {
    const jar = await cookies();
    const value = jar.get(GUEST_COOKIE)?.value;
    return isGuestId(value) ? value : null;
  } catch {
    return null;
  }
}

export async function clearGuestCookie(): Promise<void> {
  try {
    (await cookies()).delete(GUEST_COOKIE);
  } catch {
    // ignore: cookie may be absent
  }
}

async function ensureGuest(id: string): Promise<SessionUser> {
  const db = getDb();
  const existing = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, id)).limit(1);
  if (existing[0]) return existing[0];
  await db
    .insert(users)
    .values({ id, email: guestEmail(id), passwordHash: '!' })
    .onConflictDoNothing();
  const rows = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, id)).limit(1);
  if (!rows[0]) throw new Error('Could not start a guest session.');
  return rows[0];
}

/** Server components: signed-in user, or the guest for this browser (creates the guest row on first visit). */
export async function getPageActor(): Promise<Actor | null> {
  const user = await getSessionUser();
  if (user) return { user, isGuest: false };
  const id = await getGuestCookieId();
  if (!id) return null;
  const guest = await ensureGuest(id);
  return { user: guest, isGuest: true };
}

/** Route handlers: signed-in user, or a guest (creates the cookie too when it is missing). */
export async function requireApiActor(): Promise<Actor | null> {
  const user = await getSessionUser();
  if (user) return { user, isGuest: false };
  let id = await getGuestCookieId();
  if (!id) {
    id = crypto.randomUUID();
    const jar = await cookies();
    jar.set(GUEST_COOKIE, id, cookieOptions());
  }
  const guest = await ensureGuest(id);
  return { user: guest, isGuest: true };
}

/** A try = one uploaded file or one AI job (ask / extract / workflow). */
export async function getTrialState(userId: string): Promise<TrialState> {
  const db = getDb();
  const [jobAgg] = await db.select({ n: sql<string>`count(*)` }).from(jobs).where(eq(jobs.userId, userId));
  const [docAgg] = await db.select({ n: sql<string>`count(*)` }).from(documents).where(eq(documents.userId, userId));
  const used = Number(jobAgg?.n ?? 0) + Number(docAgg?.n ?? 0);
  const limit = config.guestTrialLimit;
  const remaining = trialRemaining(used, limit);
  return { used, limit, remaining, blocked: remaining <= 0 };
}

/** Move a guest's files, jobs, runs and feedback to an account, then delete the guest user. */
export async function claimGuestData(guestId: string | null, userId: string): Promise<void> {
  if (!guestId || guestId === userId) return;
  const db = getDb();
  const guest = await db.select({ id: users.id }).from(users).where(eq(users.id, guestId)).limit(1);
  if (!guest[0]) return;
  await db.transaction(async (tx) => {
    await tx.update(documents).set({ userId }).where(eq(documents.userId, guestId));
    await tx.update(jobs).set({ userId }).where(eq(jobs.userId, guestId));
    await tx.update(runs).set({ userId }).where(eq(runs.userId, guestId));
    await tx.update(feedback).set({ userId }).where(eq(feedback.userId, guestId));
    await tx.update(evals).set({ userId }).where(eq(evals.userId, guestId));
    await tx.delete(users).where(eq(users.id, guestId));
  });
}

export async function getGuestCookieForClaim(): Promise<string | null> {
  return getGuestCookieId();
}
