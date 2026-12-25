'use client';

import Link from 'next/link';
import { useState } from 'react';

const ITEMS: { href: string; title: string; desc: string }[] = [
  { href: '/ask', title: 'Ask my documents', desc: 'Questions with cited sources' },
  { href: '/extract', title: 'Extract data', desc: 'Strict JSON table + CSV' },
  { href: '/workflow', title: 'Multi-step job', desc: 'Goal → plan → tools → document' },
];

const itemStyle: React.CSSProperties = {
  display: 'block',
  padding: '9px 10px',
  borderRadius: 8,
  border: '1px solid transparent',
};

export function NewJobMenu() {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: 'relative' }}>
      <button type="button" className="btn btn-primary" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        New job <span aria-hidden>▾</span>
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
            style={{ position: 'fixed', inset: 0, background: 'transparent', border: 0, cursor: 'default', zIndex: 40 }}
          />
          <div
            style={{
              position: 'absolute',
              right: 0,
              top: 'calc(100% + 6px)',
              width: 260,
              background: '#111116',
              border: '1px solid #22222B',
              borderRadius: 12,
              padding: 6,
              zIndex: 41,
              display: 'grid',
              gap: 2,
            }}
          >
            {ITEMS.map((it) => (
              <Link key={it.href} href={it.href} onClick={() => setOpen(false)} style={itemStyle} className="menu-link">
                <div style={{ fontSize: 13, fontWeight: 550 }}>{it.title}</div>
                <div style={{ fontSize: 11.5, color: '#8A8A99' }}>{it.desc}</div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
