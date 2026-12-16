// adRules.ts — when the Android app may show a full-screen ad.
//
// Pure rules: storage and the clock are handed in, nothing touches the browser
// or the ad plugin. That is what lets scripts/test-full.mjs test every rule.

import type { KeyStore } from './fullCore.ts';

/** A JSON object (see AdLog): what ad breaks happened today. */
export const AD_LOG_KEY = 'yodoku_ad_log';
/** At least this long between two ads (3 minutes). */
export const AD_MIN_GAP_MS = 180_000;
/** At most this many ads per local day. */
export const AD_MAX_PER_DAY = 4;

export interface AdLog {
  /** Local day, YYYY-MM-DD. */
  day: string;
  /** Breaks after a finished game today. */
  breaks: number;
  /** Ads shown today. */
  shown: number;
  /** When the last ad was shown (ms since 1970); 0 = none yet. */
  lastShownAt: number;
}

/** The saved log, or null when there is none or it is unreadable. */
export function readAdLog(storage: KeyStore): AdLog | null {
  try {
    const raw: unknown = JSON.parse(storage.getItem(AD_LOG_KEY) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return null;
    const o = raw as Record<string, unknown>;
    if (typeof o.day !== 'string') return null;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
    const breaks = num(o.breaks);
    const shown = num(o.shown);
    const lastShownAt = num(o.lastShownAt);
    if (breaks === null || shown === null || lastShownAt === null) return null;
    return { day: o.day, breaks, shown, lastShownAt };
  } catch {
    return null;
  }
}

/** Counts one break. A new day starts from zero first. */
export function noteBreak(log: AdLog | null, today: string): AdLog {
  const base: AdLog = log && log.day === today ? log : { day: today, breaks: 0, shown: 0, lastShownAt: 0 };
  return { ...base, breaks: base.breaks + 1 };
}

/** May this break show an ad? (`log` already counts this break.) */
export function mayShowAd(log: AdLog, now: number, full: boolean): boolean {
  if (full) return false;
  if (log.breaks < 2) return false; // the first break of the day is free
  if (log.shown >= AD_MAX_PER_DAY) return false;
  const since = now - log.lastShownAt;
  if (since >= 0 && since < AD_MIN_GAP_MS) return false; // a clock that moved back does not block
  return true;
}

/** Counts one ad shown at `now`. */
export function noteShown(log: AdLog, now: number): AdLog {
  return { ...log, shown: log.shown + 1, lastShownAt: now };
}

/** Saves the log. Never throws. */
export function writeAdLog(storage: KeyStore, log: AdLog): void {
  try {
    storage.setItem(AD_LOG_KEY, JSON.stringify(log));
  } catch {
    // storage refused: the rules just start fresh next time
  }
}
