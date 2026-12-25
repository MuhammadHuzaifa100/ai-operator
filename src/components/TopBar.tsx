'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';

const NAV: [string, string][] = [
  ['/home', 'Home'],
  ['/ask', 'Ask'],
  ['/extract', 'Extract'],
  ['/workflow', 'Workflow'],
  ['/runs', 'Runs'],
  ['/quality', 'Quality'],
  ['/system', 'System'],
  ['/models', 'Models'],
];

export function TopBar({
  email,
  isGuest,
  trial,
  aiReady,
}: {
  email: string | null;
  isGuest: boolean;
  trial: { remaining: number; limit: number } | null;
  aiReady: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const loggedIn = Boolean(email) && !isGuest;
  const initials = loggedIn && email ? email.replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase() || 'AO' : 'AO';

  async function signOut() {
    if (busy) return;
    setBusy(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network errors: still go to the login page
    }
    router.push('/login');
    router.refresh();
  }

  return (
    <header className="top">
      <Link href={loggedIn ? '/home' : '/'} className="brand">
        <span className="dot" /> AI Operator
      </Link>
      <nav>
        {NAV.map(([href, label]) => (
          <Link key={href} href={href} className={pathname === href || pathname.startsWith(href + '/') ? 'on' : ''}>
            {label}
          </Link>
        ))}
      </nav>
      <div className="right">
        <div
          className="pill"
          title={aiReady ? 'A model provider is configured.' : 'Set AI_API_KEY (or AI_BASE_URL) in .env.local.'}
        >
          <span className={`d${aiReady ? '' : ' off'}`} />
          {aiReady ? 'all systems live' : 'AI key missing'}
        </div>
        {loggedIn ? (
          <>
            <div className="avatar mono" title={email ?? ''}>
              {initials}
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={signOut} disabled={busy}>
              {busy ? '…' : 'Sign out'}
            </button>
          </>
        ) : (
          <>
            {trial && (
              <div
                className="pill"
                title={`${trial.remaining} of ${trial.limit} free tries left without an account.`}
              >
                <span className={`d${trial.remaining > 0 ? '' : ' off'}`} />
                {trial.remaining} free {trial.remaining === 1 ? 'try' : 'tries'} left
              </div>
            )}
            <Link href="/login" className="btn btn-sm btn-ghost">
              Log in
            </Link>
            <Link href="/login?mode=signup" className="btn btn-sm btn-primary">
              Sign up
            </Link>
          </>
        )}
      </div>
    </header>
  );
}
