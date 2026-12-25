'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

export function RefreshButton({ label = 'Refresh' }: { label?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      className="btn btn-sm btn-ghost"
      onClick={() => startTransition(() => router.refresh())}
      disabled={pending}
      title="Reload this page with fresh data"
    >
      {pending ? <span className="spin" /> : <span aria-hidden>↻</span>}
      {pending ? 'Refreshing…' : label}
    </button>
  );
}
