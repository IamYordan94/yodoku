// ArchiveGate.tsx — stands in front of a game board.
// On the website only today's puzzle opens; an older day shows a card that points
// to the Yodoku app. In the app, a day older than the free days opens with
// Yodoku Full. When the day is locked the board is never started.

import type { ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { isDateStr } from '../utils/calendar';
import { isArchiveUnlocked } from '../utils/monetization';
import { useFullActive } from '../utils/full/useFull';
import { isNativeApp } from '../utils/platform';
import FullOffer from './FullOffer';
import { AppOnlyText, PlayButton } from './GetTheApp';

const button = {
  display: 'inline-block',
  width: '100%',
  textAlign: 'center' as const,
  textDecoration: 'none',
  border: '2.5px solid #141414',
  borderRadius: '10px',
  fontWeight: 800,
  color: '#141414',
};

const card = {
  maxWidth: 430,
  margin: '28px auto',
  background: '#ffffff',
  border: '2.5px solid #141414',
  borderRadius: '16px',
  boxShadow: '8px 8px 0 #141414',
  padding: '24px 22px',
  textAlign: 'center' as const,
  fontFamily: 'Bahnschrift, "Segoe UI", system-ui, sans-serif',
  color: '#141414',
};

/** The app's lock: past days open with Yodoku Full (the Google Play purchase). */
function FullLocked({ todayPath }: { todayPath: string }) {
  return (
    <section aria-label="Locked puzzle" style={card}>
      <div style={{ fontSize: 34, lineHeight: 1.1 }} aria-hidden="true">🔒</div>
      <h2 style={{ margin: '10px 0 6px', fontSize: 19, fontWeight: 800 }}>This day is in Yodoku Full</h2>
      <FullOffer />
      <Link to={todayPath} style={{ ...button, padding: '11px 16px', fontSize: 14, background: 'transparent', marginTop: 10 }}>
        Play today&rsquo;s puzzle
      </Link>
    </section>
  );
}

/** The website's lock: past days are in the app. */
function AppOnlyLocked({ game, todayPath }: { game: string; todayPath: string }) {
  return (
    <section aria-label="Locked puzzle" style={card}>
      <div style={{ fontSize: 34, lineHeight: 1.1 }} aria-hidden="true">🔒</div>
      <AppOnlyText game={game} />
      <PlayButton />
      <Link to={todayPath} style={{ ...button, padding: '11px 16px', fontSize: 14, background: 'transparent', marginTop: 10 }}>
        Play today&rsquo;s puzzle
      </Link>
    </section>
  );
}

export function ArchiveGate({
  game,
  todayPath,
  requested,
  children,
}: {
  /** The game's name as players know it. */
  game: string;
  /** Where today's puzzle of this game lives. */
  todayPath: string;
  /** The day the address asks for, when the page works that out in its own way. */
  requested?: string | null;
  children: ReactNode;
}) {
  const params = useParams();
  const [search] = useSearchParams();
  useFullActive(); // ... and as soon as Yodoku Full is bought
  const asked = requested !== undefined ? requested : (params.date ?? search.get('date'));
  if (isDateStr(asked) && !isArchiveUnlocked(asked)) {
    if (isNativeApp()) return <FullLocked todayPath={todayPath} />;
    return <AppOnlyLocked game={game} todayPath={todayPath} />;
  }
  return <>{children}</>;
}
