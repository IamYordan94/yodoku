// monetization.ts — Yodoku+ entitlement + archive gating scaffolding.
//
// STATE (2026-12-12): hidden. The accounts database does not answer, so a buyer
// would pay and get nothing. PLUS_VISIBLE = false hides the page, the link, the
// checkout and sign-in; the code stays here for when accounts work again.
// PAID_ENABLED is a second switch: it locks the older puzzles. Both stay false
// until a real purchase has been tested from payment to unlocked archive.
//
// On your own computer (npm run dev) ?plus=1 simulates a subscriber and
// ?pluspreview=1 shows the locked tiles. Neither does anything on the live site.
//
// Integration points (Phase C): OrderleCalendar, FermiCalendar,
// ChangeByOneCalendar, LetterMixCalendar, WordPoolPreviousGames.

export const PLUS_VISIBLE: boolean = false;
export const PAID_ENABLED = false;
export const FREE_ARCHIVE_DAYS = 7;

// --- deployment config (Vercel env; empty = feature dormant) ---
const env = (import.meta as unknown as { env?: Record<string, string> }).env ?? {};
export const CHECKOUT_URL: string = env.VITE_CHECKOUT_URL || '';
export const SUPABASE_URL: string = env.VITE_SUPABASE_URL || '';
export const SUPABASE_ANON_KEY: string = env.VITE_SUPABASE_ANON_KEY || '';
// Newsletter signup (Brevo/Resend via /api/subscribe) — the form renders only
// once the provider is connected, so the live site never shows a dead form.
export const NEWSLETTER_ENABLED: boolean = env.VITE_NEWSLETTER_ENABLED === 'true';

export function checkoutConfigured(): boolean {
  return PLUS_VISIBLE && Boolean(CHECKOUT_URL);
}
export function accountConfigured(): boolean {
  return PLUS_VISIBLE && Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

const PLUS_KEY = 'yodoku_plus_local'; // temporary until real entitlements land

/**
 * Persist the Yodoku+ answer that /api/entitlement returned.
 * Written by utils/entitlement.ts after a signed-in entitlement check, read by
 * isPlusActive() and by the ad guard (utils/adFree.ts).
 */
export function setPlusState(active: boolean): void {
  try {
    localStorage.setItem(PLUS_KEY, active ? '1' : '0');
  } catch {
    /* storage unavailable — the check simply runs again next visit */
  }
}

/** A `name=1` address switch that only works while developing. */
function devSwitch(name: string): boolean {
  if (!import.meta.env?.DEV) return false;
  return new URLSearchParams(window.location.search).get(name) === '1';
}

/** True when the current visitor has Yodoku+ (or a local/dev override). */
export function isPlusActive(): boolean {
  if (devSwitch('plus')) return true;
  if (!PAID_ENABLED) return false;
  try {
    return localStorage.getItem(PLUS_KEY) === '1';
  } catch {
    return false;
  }
}

/** Days between an ISO date (YYYY-MM-DD, UTC) and today (UTC). Never negative. */
export function daysAgoUtc(dateStr: string): number {
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const d = new Date(dateStr + 'T00:00:00Z');
  const then = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.max(0, Math.round((todayUtc - then) / 86400000));
}

/**
 * Archive policy: today + the last FREE_ARCHIVE_DAYS days are always free.
 * Older days unlock with Yodoku+. Pre-launch (PAID_ENABLED=false): all open.
 */
export function isArchiveUnlocked(dateStr: string): boolean {
  if (!PAID_ENABLED) return true;
  return daysAgoUtc(dateStr) <= FREE_ARCHIVE_DAYS || isPlusActive();
}

/** True when a day should show the lock ("Plus") treatment. */
export function showsPlusHint(dateStr: string): boolean {
  if (daysAgoUtc(dateStr) <= FREE_ARCHIVE_DAYS) return false;
  if (devSwitch('pluspreview')) return true;
  return PAID_ENABLED && !isPlusActive();
}
