import { ok } from '@/lib/api';
import { clearSessionCookie } from '@/lib/auth';
import { clearGuestCookie } from '@/lib/guest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  await clearSessionCookie();
  await clearGuestCookie();
  return ok({ ok: true });
}
