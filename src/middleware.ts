import { NextResponse, type NextRequest } from 'next/server';
import { GUEST_COOKIE, isGuestId } from '@/lib/trial';

const SESSION_COOKIE = 'ao_session';
const GUEST_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

// Give every visitor without a session a guest id, so the app works without login.
export function middleware(req: NextRequest) {
  const session = req.cookies.get(SESSION_COOKIE)?.value;
  const guest = req.cookies.get(GUEST_COOKIE)?.value;
  if (session || isGuestId(guest)) return NextResponse.next();

  const id = crypto.randomUUID();
  const cookie = {
    name: GUEST_COOKIE,
    value: id,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: GUEST_MAX_AGE_SECONDS,
  };
  req.cookies.set(cookie);
  const res = NextResponse.next({ request: { headers: req.headers } });
  res.cookies.set(cookie);
  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
