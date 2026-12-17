// monetization.ts — the day lock as the screens use it, and the newsletter switch.
// The rules themselves live in utils/lockCore.ts.

import { getTodayDateStr } from './dailySeed';
import { isNativeApp } from './platform';
import { hasFull } from './fullCore';
import { FREE_ARCHIVE_DAYS, daysBetween, isLockedDay } from './lockCore';

export { FREE_ARCHIVE_DAYS };

const env = (import.meta as unknown as { env?: Record<string, string> }).env ?? {};

// Newsletter signup (Brevo/Resend via /api/subscribe) — the form renders only
// once the provider is connected, so the live site never shows a dead form.
export const NEWSLETTER_ENABLED: boolean = env.VITE_NEWSLETTER_ENABLED === 'true';

/** A `name=1` address switch that only works while developing. */
function devSwitch(name: string): boolean {
  if (!import.meta.env?.DEV) return false;
  return new URLSearchParams(window.location.search).get(name) === '1';
}

/** True when this phone remembers owning Yodoku Full. */
function ownsFull(): boolean {
  try {
    return hasFull(window.localStorage);
  } catch {
    return false;
  }
}

/**
 * True when that day's puzzle is locked for this visitor.
 * While developing, ?openpast=1 opens every day on the website (to test old puzzles).
 */
export function isDayLocked(dateStr: string): boolean {
  const today = getTodayDateStr();
  if (!isNativeApp() && devSwitch('openpast')) return daysBetween(dateStr, today) < 0;
  return isLockedDay(dateStr, today, { native: isNativeApp(), full: ownsFull() });
}

/** True when this visitor may play that day's puzzle. */
export function isArchiveUnlocked(dateStr: string): boolean {
  return !isDayLocked(dateStr);
}
