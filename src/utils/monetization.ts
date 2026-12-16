// monetization.ts — Yodoku+ (the paid library of past puzzles) and its lock.
//
// HOW IT WORKS
//   Yodoku+ is one payment, with no account. The buyer pays on Stripe's page and
//   comes back with a pass (the id of that payment). /api/pass asks Stripe
//   whether the pass is paid, and this device remembers the answer.
//   Rules: utils/plusCore.ts. Browser side: utils/plusPass.ts. Server: api/pass.js.
//
// THE SWITCH
//   Selling is ON only when the website is built with BOTH
//     VITE_PAID_ENABLED=true   and   VITE_PLUS_CHECKOUT_URL=<the Stripe payment link>
//   (Vercel settings). Without both, nothing is locked, /plus does not exist and
//   the site behaves exactly as it did before Yodoku+. docs/EXECUTION.md has the
//   switch-on steps.
//
// THE RULE
//   Today and the 7 days before it are free for everyone. Older puzzles are the
//   library and open with Yodoku+. The Android app has its own lock: past the
//   free days it opens with Yodoku Full, the Google Play purchase (utils/fullCore.ts).
//
// On your own computer (npm run dev) ?plus=1 pretends to be a buyer and
// ?pluspreview=1 shows the locks. Neither does anything on the live site.

import { getTodayDateStr } from './dailySeed';
import { isNativeApp } from './platform';
import { hasFull } from './fullCore';
import { FREE_ARCHIVE_DAYS, PASS_KEY, PLUS_KEY, daysBetween, isLockedDay, isPassId, sellingOn } from './plusCore';

export { FREE_ARCHIVE_DAYS };

// --- settings from the build (Vercel env; empty = switched off) ---
const env = (import.meta as unknown as { env?: Record<string, string> }).env ?? {};

/** The Stripe payment link the "Get Yodoku+" button opens. */
export const CHECKOUT_URL: string = env.VITE_PLUS_CHECKOUT_URL || '';
/** The one switch for selling: the lock, the /plus page and the links to it. */
export const PAID_ENABLED: boolean = sellingOn(env);
/** The price as shown on the site. The amount charged is the one set in Stripe. */
export const PLUS_PRICE: string = env.VITE_PLUS_PRICE || '€9.99';

// Newsletter signup (Brevo/Resend via /api/subscribe) — the form renders only
// once the provider is connected, so the live site never shows a dead form.
export const NEWSLETTER_ENABLED: boolean = env.VITE_NEWSLETTER_ENABLED === 'true';

/** Fired on `window` when Yodoku+ is switched on or off on this device. */
export const PLUS_CHANGE_EVENT = 'yodoku-plus-change';

/** A `name=1` address switch that only works while developing. */
function devSwitch(name: string): boolean {
  if (!import.meta.env?.DEV) return false;
  return new URLSearchParams(window.location.search).get(name) === '1';
}

/** True when this device has Yodoku+: a pass that the server confirmed. */
export function isPlusActive(): boolean {
  if (devSwitch('plus')) return true;
  if (!PAID_ENABLED) return false;
  try {
    return localStorage.getItem(PLUS_KEY) === '1' && isPassId(localStorage.getItem(PASS_KEY));
  } catch {
    return false;
  }
}

/** True when this phone remembers owning Yodoku Full. */
function ownsFull(): boolean {
  try {
    return hasFull(window.localStorage);
  } catch {
    return false;
  }
}

/** True when that day's puzzle is locked for this visitor (it is in the paid library). */
export function showsPlusHint(dateStr: string): boolean {
  const today = getTodayDateStr();
  if (devSwitch('pluspreview')) return daysBetween(dateStr, today) > FREE_ARCHIVE_DAYS;
  return isLockedDay(dateStr, today, {
    paid: PAID_ENABLED,
    native: isNativeApp(),
    plus: isPlusActive(),
    full: ownsFull(),
  });
}

/** True when this visitor may play that day's puzzle. */
export function isArchiveUnlocked(dateStr: string): boolean {
  return !showsPlusHint(dateStr);
}
