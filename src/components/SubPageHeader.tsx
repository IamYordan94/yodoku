// SubPageHeader.tsx — the dark top bar of a page that hangs off the home screen
// (Settings, Statistics): a way back, then the page's name.

import { Link } from 'react-router-dom';

export default function SubPageHeader({ title }: { title: string }) {
  return (
    <header
      className="px-5 flex items-center gap-3 sticky top-0 z-20"
      style={{ background: 'var(--yodoku-dark)', borderBottom: '3px solid var(--yodoku-ink)', minHeight: '52px' }}
    >
      <Link
        to="/"
        className="text-sm font-semibold yk-tap"
        style={{ color: 'rgba(255,255,255,0.72)', textDecoration: 'none' }}
      >
        ← Hub
      </Link>
      <span style={{ color: 'rgba(255,255,255,0.18)' }}>|</span>
      <h1
        className="text-sm font-black uppercase tracking-widest m-0"
        style={{ color: '#F1EDEA', fontFamily: "'JetBrains Mono', monospace" }}
      >
        {title}
      </h1>
    </header>
  );
}
