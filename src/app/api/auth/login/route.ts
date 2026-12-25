import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { users } from '@/db/schema';
import { errorMessage, fail, ok, readJson } from '@/lib/api';
import { isValidEmail, setSessionCookie, verifyPassword } from '@/lib/auth';
import { claimGuestData, clearGuestCookie, getGuestCookieForClaim } from '@/lib/guest';
import { isGuestEmail } from '@/lib/trial';
import { clientKey, rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const rl = rateLimit(`login:${clientKey(req)}`, 10, 15 * 60 * 1000);
  if (!rl.ok) return fail('Too many sign-in attempts. Try again in 15 minutes.', 429);
  const body = await readJson(req);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!isValidEmail(email) || isGuestEmail(email) || !password) return fail('Enter your email and password.');

  try {
    const db = getDb();
    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const user = rows[0];
    const passwordOk = user ? await verifyPassword(password, user.passwordHash) : false;
    if (!user || !passwordOk) {
      return fail('Email or password is incorrect.', 401);
    }
    await setSessionCookie(user.id);
    try {
      await claimGuestData(await getGuestCookieForClaim(), user.id);
    } catch (claimError) {
      console.error('[auth] could not move guest data to the account:', claimError);
    }
    await clearGuestCookie();
    return ok({ ok: true, email: user.email });
  } catch (e) {
    return fail(errorMessage(e), 500);
  }
}
