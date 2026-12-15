// UpdateNotice.tsx — "new puzzles come with the next update" (Android app only).
//
// The app carries its own copy of the puzzles. When a game has played every new
// one in that copy, older puzzles come back until the app is updated. The home
// page then shows this card and marks the game's own card. The dates come from
// utils/supply.ts, read for this device in utils/appSupply.ts. The website never
// shows it: it gets new puzzles the moment they are published.
//
// The app cannot know whether an update is already waiting in Google Play, so
// the words are true either way and the button only opens the store page.

import { PLAY_STORE_URL } from '../utils/appSupply';
import { gameNames, type SupplyGame } from '../utils/supply';

const mono = "'JetBrains Mono', ui-monospace, monospace";

export default function UpdateNotice({ games }: { games: readonly SupplyGame[] }) {
  if (games.length === 0) return null;

  return (
    <div className="px-4 md:px-6 max-w-[1040px] mx-auto mt-4">
      <div
        role="status"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
          background: 'var(--yodoku-lime)',
          border: '2.5px solid var(--yodoku-ink)',
          borderRadius: '12px',
          boxShadow: '6px 6px 0 var(--yodoku-ink)',
          padding: '12px 16px',
        }}
      >
        <span
          style={{
            display: 'inline-block',
            background: 'var(--yodoku-ink)',
            color: '#f6f3ec',
            fontSize: '11px',
            fontWeight: 800,
            letterSpacing: '0.08em',
            padding: '3px 8px',
            borderRadius: '4px',
            transform: 'rotate(-2deg)',
            fontFamily: mono,
          }}
        >
          UPDATE
        </span>

        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--yodoku-ink)', fontFamily: mono, letterSpacing: '0.02em' }}>
            NEW PUZZLES COME WITH THE NEXT UPDATE
          </div>
          <div style={{ fontSize: '12px', color: 'var(--yodoku-ink)', fontWeight: 600, marginTop: 2 }}>
            This version of the app is running out of new puzzles for {gameNames(games)}, so older ones are coming back.
          </div>
        </div>

        <a
          href={PLAY_STORE_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-haptic
          style={{
            flexShrink: 0,
            background: 'var(--yodoku-ink)',
            color: '#f6f3ec',
            border: '2.5px solid var(--yodoku-ink)',
            borderRadius: '8px',
            padding: '8px 12px',
            fontSize: '12px',
            fontWeight: 800,
            fontFamily: mono,
            textDecoration: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          Check for an update
        </a>
      </div>
    </div>
  );
}
