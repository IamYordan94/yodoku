// GetTheApp.tsx — the website's pointers to the Yodoku app for Android.
// The button is a real link only once the app is public (APP_ON_PLAY in utils/appLink.ts);
// before that it reads "Coming soon to Google Play" and goes nowhere.

import { APP_ON_PLAY, PLAY_STORE_URL } from '../utils/appLink';

const ink = '#141414';

/** "Get it on Google Play", or the coming-soon label while the app is not public yet. */
export function PlayButton({ compact = false }: { compact?: boolean }) {
  const base = {
    display: 'inline-block',
    width: '100%',
    textAlign: 'center' as const,
    textDecoration: 'none',
    border: `2.5px solid ${ink}`,
    borderRadius: '10px',
    padding: compact ? '10px 14px' : '13px 16px',
    fontWeight: 800,
    fontSize: compact ? 14 : 15,
    color: ink,
    fontFamily: 'inherit',
    boxSizing: 'border-box' as const,
  };
  if (!APP_ON_PLAY) {
    return (
      <span data-yk-app="soon" style={{ ...base, background: '#f6f3ec', borderStyle: 'dashed' }}>
        Coming soon to Google Play
      </span>
    );
  }
  return (
    <a
      data-yk-app="play"
      href={PLAY_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      style={{ ...base, background: '#d9f24b', boxShadow: `4px 4px 0 ${ink}` }}
    >
      Get it on Google Play
    </a>
  );
}

/** What a locked past day says on the website (lock card and calendar sheet). */
export function AppOnlyText({ game }: { game?: string }) {
  return (
    <>
      <h2 style={{ margin: '10px 0 6px', fontSize: 19, fontWeight: 800 }}>Past days are in the Yodoku app</h2>
      <p style={{ color: 'rgba(20,20,20,0.7)', fontSize: 14, margin: '0 0 18px' }}>
        On the website you can play today&rsquo;s {game ? `${game} puzzle` : 'puzzles'}. The Yodoku app for
        Android has the last 7 days free, and Yodoku Full opens every past day of all seven games.
      </p>
    </>
  );
}

/** Small band for the website's home page. */
export function AppBand() {
  return (
    <section
      aria-label="Yodoku app"
      data-yk-app-band=""
      style={{
        margin: '18px auto 0',
        maxWidth: 560,
        background: '#ffffff',
        border: `2.5px solid ${ink}`,
        borderRadius: '14px',
        boxShadow: `5px 5px 0 ${ink}`,
        padding: '14px 16px',
        color: ink,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '10px 16px',
      }}
    >
      <p style={{ margin: 0, flex: '1 1 220px', fontSize: 14, fontWeight: 700, lineHeight: 1.4 }}>
        Want yesterday&rsquo;s puzzles too? Every past day is in the Yodoku app for Android.
      </p>
      <div style={{ flex: '1 1 180px' }}>
        <PlayButton compact />
      </div>
    </section>
  );
}

/** After a finished game on the website, once the app is public. */
export function AfterGameApp() {
  if (!APP_ON_PLAY) return null;
  return (
    <div data-yk-app-after="" style={{ marginTop: 14, textAlign: 'center', color: ink }}>
      <p style={{ margin: '0 0 8px', fontSize: 13.5, fontWeight: 700 }}>
        Play the last 7 days free in the Yodoku app.
      </p>
      <PlayButton compact />
    </div>
  );
}
