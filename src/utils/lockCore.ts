// lockCore.ts — which past days are locked, on the website and in the Android app.
//
// Nothing in here touches the browser or React: the clock and the signals are
// handed in, so scripts/test-full.mjs can test every rule.
//
// THE RULE (decided 2026-12-17)
//   Website: only today's puzzle opens. Every earlier day is in the Yodoku app.
//   Android app: today and the 7 days before it are free; Yodoku Full (the
//   Google Play purchase, utils/fullCore.ts) opens every past day.

/** In the app, today and this many days before it are free for everyone. */
export const FREE_ARCHIVE_DAYS = 7;

/** Whole days from `dateStr` to `today` (both YYYY-MM-DD). Negative for a day still to come. */
export function daysBetween(dateStr: string, today: string): number {
  const ms = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((ms(today) - ms(dateStr)) / 86_400_000);
}

export interface LockSignals {
  /** Running inside the Android app. */
  native: boolean;
  /** This phone has Yodoku Full (the Google Play purchase in the app). */
  full: boolean;
}

/**
 * True when this visitor may not open that day's puzzle.
 * Website: every day before today. App: older than the free days, unless Yodoku Full.
 */
export function isLockedDay(dateStr: string, today: string, s: LockSignals): boolean {
  const back = daysBetween(dateStr, today);
  if (s.native) return !s.full && back > FREE_ARCHIVE_DAYS;
  return back > 0;
}
