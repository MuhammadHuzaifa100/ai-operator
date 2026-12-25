'use client';

import { useEffect, useState } from 'react';

/**
 * Keep a text draft in localStorage so a reload, a tab switch or a mobile background kill
 * does not lose a long prompt. Only writes when the user changes the value.
 */
export function useDraft(key: string, initial = ''): [string, (value: string) => void] {
  const [value, setValue] = useState(initial);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(key);
      if (saved !== null) setValue(saved);
    } catch {
      // storage disabled: keep the in-memory value
    }
  }, [key]);

  const setDraft = (next: string) => {
    setValue(next);
    try {
      window.localStorage.setItem(key, next);
    } catch {
      // storage disabled: the draft stays for this page only
    }
  };

  return [value, setDraft];
}
