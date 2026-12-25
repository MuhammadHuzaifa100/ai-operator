'use client';

import { useState } from 'react';

/** Thumbs up / down on a run. Saves to the feedback table. */
export function Thumbs({ runId, initial = null }: { runId: string; initial?: number | null }) {
  const [rating, setRating] = useState<number | null>(initial);
  const [busy, setBusy] = useState(false);

  async function vote(value: 1 | -1) {
    if (busy) return;
    const prev = rating;
    setRating(value);
    setBusy(true);
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId, rating: value }),
      });
      if (!res.ok) setRating(prev);
    } catch {
      setRating(prev);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="thumbs">
      <button
        type="button"
        className={`up${rating === 1 ? ' on' : ''}`}
        aria-label="Thumbs up"
        title="This was correct"
        onClick={() => vote(1)}
      >
        ▲
      </button>
      <button
        type="button"
        className={`down${rating === -1 ? ' on' : ''}`}
        aria-label="Thumbs down"
        title="This was wrong"
        onClick={() => vote(-1)}
      >
        ▼
      </button>
    </span>
  );
}
