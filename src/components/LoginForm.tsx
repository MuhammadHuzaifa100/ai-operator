'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { readError } from '@/lib/stream';

export function LoginForm({ initialMode = 'signin' }: { initialMode?: 'signin' | 'signup' }) {
  const router = useRouter();
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/auth/${mode === 'signin' ? 'login' : 'signup'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        setError(await readError(res));
        setBusy(false);
        return;
      }
      router.push('/home');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error. Try again.');
      setBusy(false);
    }
  }

  return (
    <div className="login-card">
      <h2>{mode === 'signin' ? 'Sign in' : 'Create your account'}</h2>
      <p className="hint">
        {mode === 'signin'
          ? 'Use your email and password. One account, one role.'
          : 'Email and a password of at least 8 characters. No email confirmation needed.'}
      </p>

      <div className="seg" style={{ gridTemplateColumns: '1fr 1fr', marginBottom: 18 }}>
        <button
          type="button"
          className={mode === 'signin' ? 'on' : ''}
          onClick={() => {
            setMode('signin');
            setError(null);
          }}
        >
          <div className="seg-title">Sign in</div>
          <div className="seg-desc">I already have an account</div>
        </button>
        <button
          type="button"
          className={mode === 'signup' ? 'on' : ''}
          onClick={() => {
            setMode('signup');
            setError(null);
          }}
        >
          <div className="seg-title">Create account</div>
          <div className="seg-desc">New here, takes one step</div>
        </button>
      </div>

      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            className="input"
            type="email"
            autoComplete="email"
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="login-password">Password</label>
          <input
            id="login-password"
            className="input"
            type="password"
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            required
            minLength={mode === 'signup' ? 8 : 1}
            placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        {error && (
          <div className="banner err" style={{ marginBottom: 14 }} role="alert">
            {error}
          </div>
        )}
        <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '10px 14px' }} disabled={busy}>
          {busy ? (
            <>
              <span className="spin" /> {mode === 'signin' ? 'Signing in…' : 'Creating account…'}
            </>
          ) : mode === 'signin' ? (
            'Sign in'
          ) : (
            'Create account'
          )}
        </button>
      </form>
    </div>
  );
}
