import Link from 'next/link';

/** Shown when a guest runs out of free tries: two buttons to continue with an account. */
export function LoginLinks() {
  return (
    <span style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
      <Link href="/login" className="btn btn-sm">
        Log in
      </Link>
      <Link href="/login?mode=signup" className="btn btn-sm btn-primary">
        Create free account
      </Link>
    </span>
  );
}
