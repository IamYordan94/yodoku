// ArchiveGate.tsx — stands in front of a game board.
// A puzzle older than 7 days belongs to the paid library (Yodoku+). When the
// visitor may not open it, the board is never started and this card is shown
// in its place. With selling switched off the gate always lets the board through.

import type { ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { isDateStr } from '../utils/calendar';
import { PLUS_PRICE, isArchiveUnlocked } from '../utils/monetization';
import { usePlusActive } from '../utils/usePlusActive';
import { useFullActive } from '../utils/full/useFull';
import { isNativeApp } from '../utils/platform';
import FullOffer from './FullOffer';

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

function ArchiveLocked({ game, date, todayPath }: { game: string; date: string; todayPath: string }) {
  return (
    <section aria-label="Locked puzzle" style={card}>
      <div style={{ fontSize: 34, lineHeight: 1.1 }} aria-hidden="true">🔒</div>
      <h2 style={{ margin: '10px 0 6px', fontSize: 19, fontWeight: 800 }}>This puzzle is in the library</h2>
      <p style={{ color: 'rgba(20,20,20,0.7)', fontSize: 14, margin: '0 0 18px' }}>
        The {game} puzzle of {date} is older than 7 days. Yodoku+ opens every past puzzle of all
        seven games: one payment of {PLUS_PRICE}, no subscription.
      </p>
      <Link
        to="/plus"
        style={{ ...button, padding: '13px 16px', fontSize: 15, boxShadow: '4px 4px 0 #141414', background: '#d9f24b' }}
      >
        See Yodoku+
      </Link>
      <Link to={todayPath} style={{ ...button, padding: '11px 16px', fontSize: 14, background: 'transparent', marginTop: 10 }}>
        Play today&rsquo;s puzzle
      </Link>
      <p style={{ fontSize: 12.5, color: 'rgba(20,20,20,0.7)', margin: '14px 0 0' }}>
        Already bought it?{' '}
        <Link to="/plus#have" style={{ color: '#141414', fontWeight: 700 }}>
          Open it with your personal link
        </Link>
        .
      </p>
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
  usePlusActive(); // the board appears as soon as a pass is confirmed
  useFullActive(); // ... and as soon as Yodoku Full is bought
  const asked = requested !== undefined ? requested : (params.date ?? search.get('date'));
  if (isDateStr(asked) && !isArchiveUnlocked(asked)) {
    if (isNativeApp()) return <FullLocked todayPath={todayPath} />;
    return <ArchiveLocked game={game} date={asked} todayPath={todayPath} />;
  }
  return <>{children}</>;
}
