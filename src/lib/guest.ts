// Guest sessions: a visitor without an account gets an httpOnly cookie (ao_guest) with a UUID.
// The guest user row is created only on the first upload or AI job, never on page views.
// A cookie id is accepted only when the matching row is a guest row (email guest-<id>@guest.local);
// it can never resolve to a real account. Signing up or logging in moves the guest's data to the account.
import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { and, eq, sql } from 'drizzle-orm';
import { config } from '@/config';
import { getDb } from '@/db';
import { documents, evals, feedback, jobs, runs, users } from '@/db/schema';
import { getSessionUser, type SessionUser } from '@/lib/auth';
import { GUEST_COOKIE, guestEmail, isGuestId, isGuestUserRow, trialRemaining } from '@/lib/trial';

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

type GuestLookup = { status: 'guest'; user: SessionUser } | { status: 'none' } | { status: 'conflict' };

/** Reads the row for a guest cookie id. A row that is not this guest's own row is a conflict, not a login. */
async function lookupGuest(id: string): Promise<GuestLookup> {
  const rows = await getDb()
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) return { status: 'none' };
  if (!isGuestUserRow(id, row)) return { status: 'conflict' };
  return { status: 'guest', user: row };
}

/** Creates the guest row for a fresh id. Returns null if the id belongs to a non-guest row. */
async function createGuest(id: string): Promise<SessionUser | null> {
  const db = getDb();
  await db
    .insert(users)
    .values({ id, email: guestEmail(id), passwordHash: '!' })
    .onConflictDoNothing();
  const rows = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, id)).limit(1);
  const row = rows[0];
  if (!isGuestUserRow(id, row)) return null;
  return row;
}

/**
 * Server components: signed-in user, or the guest for this browser. Never writes to the database:
 * a guest without a row yet gets a synthetic identity that matches no rows, so pages render empty.
 */
export async function getPageActor(): Promise<Actor | null> {
  const user = await getSessionUser();
  if (user) return { user, isGuest: false };
  const id = await getGuestCookieId();
  if (!id) return null;
  const found = await lookupGuest(id);
  if (found.status === 'conflict') return null;
  if (found.status === 'guest') return { user: found.user, isGuest: true };
  return { user: { id, email: guestEmail(id) }, isGuest: true };
}

/** API reads (GET): resolves the actor without creating a guest row. */
export async function readApiActor(): Promise<Actor | null> {
  const user = await getSessionUser();
  if (user) return { user, isGuest: false };
  const id = await getGuestCookieId();
  if (!id) return null;
  const found = await lookupGuest(id);
  if (found.status === 'conflict') return null;
  if (found.status === 'guest') return { user: found.user, isGuest: true };
  return { user: { id, email: guestEmail(id) }, isGuest: true };
}

/** API writes (upload / AI job): creates the guest row on first use. A conflicting cookie gets a fresh guest id. */
export async function requireApiActor(): Promise<Actor | null> {
  const user = await getSessionUser();
  if (user) return { user, isGuest: false };

  let id = await getGuestCookieId();
  if (id) {
    const found = await lookupGuest(id);
    if (found.status === 'guest') return { user: found.user, isGuest: true };
    if (found.status === 'none') {
      const created = await createGuest(id);
      if (created) return { user: created, isGuest: true };
    }
  }

  // No cookie, or the cookie pointed at a real account: start a new guest, never reuse that id.
  id = crypto.randomUUID();
  const jar = await cookies();
  jar.set(GUEST_COOKIE, id, cookieOptions());
  const created = await createGuest(id);
  if (!created) throw new Error('Could not start a guest session.');
  return { user: created, isGuest: true };
}

/**
 * A try = one completed upload or one completed AI job (ask / extract / workflow).
 * Failed jobs and failed uploads do not use a try.
 */
export async function getTrialState(userId: string): Promise<TrialState> {
  const db = getDb();
  const [jobAgg] = await db
    .select({ n: sql<string>`count(*)` })
    .from(jobs)
    .where(and(eq(jobs.userId, userId), eq(jobs.status, 'done'), eq(jobs.isEval, false)));
  const [docAgg] = await db
    .select({ n: sql<string>`count(*)` })
    .from(documents)
    .where(and(eq(documents.userId, userId), eq(documents.status, 'ready'), eq(documents.isEval, false)));
  const used = Number(jobAgg?.n ?? 0) + Number(docAgg?.n ?? 0);
  const limit = config.guestTrialLimit;
  const remaining = trialRemaining(used, limit);
  return { used, limit, remaining, blocked: remaining <= 0 };
}

/** Move a guest's files, jobs, runs and feedback to an account, then delete the guest user. */
export async function claimGuestData(guestId: string | null, userId: string): Promise<void> {
  if (!guestId || guestId === userId) return;
  const db = getDb();
  const guestRows = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, guestId)).limit(1);
  // Only a real guest row can be claimed: never move a real account's data.
  if (!isGuestUserRow(guestId, guestRows[0])) return;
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
