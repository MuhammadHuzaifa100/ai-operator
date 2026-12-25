import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { users } from '@/db/schema';
import { errorMessage, fail, ok, readJson } from '@/lib/api';
import { hashPassword, isValidEmail, setSessionCookie } from '@/lib/auth';
import { claimGuestData, clearGuestCookie, getGuestCookieForClaim } from '@/lib/guest';
import { isGuestEmail } from '@/lib/trial';
import { clientKey, rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const rl = rateLimit(`signup:${clientKey(req)}`, 5, 60 * 60 * 1000);
  if (!rl.ok) return fail('Too many sign-up attempts. Try again later.', 429);
  const body = await readJson(req);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!isValidEmail(email) || isGuestEmail(email)) return fail('Enter a valid email address.');
  if (password.length < 8) return fail('The password must be at least 8 characters.');

  try {
    const db = getDb();
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing[0]) return fail('An account with this email already exists. Sign in instead.', 409);
    const passwordHash = await hashPassword(password);
    const [user] = await db
      .insert(users)
      .values({ email, passwordHash })
      .returning({ id: users.id, email: users.email });
    await setSessionCookie(user.id);
    try {
      await claimGuestData(await getGuestCookieForClaim(), user.id);
    } catch (claimError) {
      console.error('[auth] could not move guest data to the new account:', claimError);
    }
    await clearGuestCookie();
    return ok({ ok: true, email: user.email });
  } catch (e) {
    return fail(errorMessage(e), 500);
  }
}
