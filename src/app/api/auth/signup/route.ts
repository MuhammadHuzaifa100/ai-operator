import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { users } from '@/db/schema';
import { errorMessage, fail, ok, readJson } from '@/lib/api';
import { hashPassword, isValidEmail, setSessionCookie } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const body = await readJson(req);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!isValidEmail(email)) return fail('Enter a valid email address.');
  if (password.length < 8) return fail('The password must be at least 8 characters.');

  try {
    const db = getDb();
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing[0]) return fail('An account with this email already exists. Sign in instead.', 409);
    const [user] = await db
      .insert(users)
      .values({ email, passwordHash: hashPassword(password) })
      .returning({ id: users.id, email: users.email });
    await setSessionCookie(user.id);
    return ok({ ok: true, email: user.email });
  } catch (e) {
    return fail(errorMessage(e), 500);
  }
}
