// The app's bottom tab bar: Today, Past, Stats, More (settings).
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import './app.css';

const ICONS: Record<string, ReactNode> = {
  '/': (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
      <circle cx="12" cy="15" r="1.6" />
    </>
  ),
  '/past': (
    <>
      <path d="M4 12a8 8 0 1 0 2.6-5.9" />
      <path d="M4 4v4.5h4.5M12 8v4.2l3 1.8" />
    </>
  ),
  '/stats': <path d="M5 20V11M12 20V5M19 20v-6" />,
  '/settings': (
    <>
      <circle cx="6" cy="12" r="1.4" />
      <circle cx="12" cy="12" r="1.4" />
      <circle cx="18" cy="12" r="1.4" />
    </>
  ),
};

const TABS: { to: string; label: string }[] = [
  { to: '/', label: 'TODAY' },
  { to: '/past', label: 'PAST' },
  { to: '/stats', label: 'STATS' },
  { to: '/settings', label: 'MORE' },
];

export default function AppTabBar() {
  const { pathname } = useLocation();
  return (
    <nav className="yk-tabbar" data-yk-tabbar aria-label="Main">
      {TABS.map((t) => {
        const active = pathname === t.to;
        return (
          <Link key={t.to} to={t.to} replace className="yk-tab" aria-current={active ? 'page' : undefined}>
            <span className="yk-tab__pill">
              <svg className="yk-app-ic" viewBox="0 0 24 24" aria-hidden="true">{ICONS[t.to]}</svg>
            </span>
            <span className="yk-tab__label">{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
