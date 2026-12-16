// plusCore.ts — the rules of Yodoku+ (the paid library of past puzzles).
//
// Nothing in here touches the browser, the network or React directly: storage,
// fetch and the clock are handed in. That is what lets scripts/test-plus.mjs
// test every rule. utils/monetization.ts and utils/plusPass.ts plug in the
// real browser.

/** '1' = this device has Yodoku+. The ad guard (index.html, adFree.ts) reads it too. */
export const PLUS_KEY = 'yodoku_plus_local';
/** The buyer's pass: the id Stripe gave their finished checkout. */
export const PASS_KEY = 'yodoku_plus_pass';
/** When the server last confirmed the pass (ms since 1970). */
export const PASS_CHECKED_KEY = 'yodoku_plus_checked';

/** Today and this many days before it are free for everyone. */
export const FREE_ARCHIVE_DAYS = 7;
/** A stored pass is checked again after this long, so a refund ends it. */
export const PASS_RECHECK_MS = 3 * 86_400_000;

/**
 * The switch for selling. It is on only when the website was built with BOTH
 * settings: VITE_PAID_ENABLED=true and the Stripe payment link. One without
 * the other would lock puzzles nobody can buy, or sell with no lock.
 */
export function sellingOn(env: Record<string, string | undefined>): boolean {
  return env.VITE_PAID_ENABLED === 'true' && /^https:\/\/\S+$/.test(env.VITE_PLUS_CHECKOUT_URL || '');
}

const PASS_BODY = '[A-Za-z0-9_]{10,250}';
const PASS_EXACT = new RegExp(`^cs_(?:live|test)_${PASS_BODY}$`);
const PASS_INSIDE = new RegExp(`cs_(?:live|test)_${PASS_BODY}`);

/** A pass looks like cs_live_… (cs_test_… while testing with Stripe's test mode). */
export function isPassId(value: unknown): value is string {
  return typeof value === 'string' && PASS_EXACT.test(value);
}

/** Finds the pass in whatever a buyer pasted: the bare code or a whole personal link. */
export function extractPass(text: string | null | undefined): string | null {
  if (!text) return null;
  const found = PASS_INSIDE.exec(text);
  return found ? found[0] : null;
}

/** The pass in a page address: ?pass= (how Stripe sends the buyer back) or #pass= (a personal link). */
export function passFromAddress(search: string, hash: string): string | null {
  const fromQuery = new URLSearchParams(search).get('pass');
  if (isPassId(fromQuery)) return fromQuery;
  const fromHash = /^#pass=(.+)$/.exec(hash);
  return fromHash && isPassId(fromHash[1]) ? fromHash[1] : null;
}

/**
 * The buyer's personal link. The pass sits after the #, and a browser never
 * sends that part to a server, so opening the link does not put the pass in
 * any log.
 */
export function passLink(pass: string, origin: string): string {
  return `${origin}/plus#pass=${pass}`;
}

/** Whole days from `dateStr` to `today` (both YYYY-MM-DD). Negative for a day still to come. */
export function daysBetween(dateStr: string, today: string): number {
  const ms = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((ms(today) - ms(dateStr)) / 86_400_000);
}

export interface LockSignals {
  /** Selling is switched on for this build of the website. */
  paid: boolean;
  /** Running inside the Android app, which has its own lock (Yodoku Full). */
  native: boolean;
  /** This device has Yodoku+. */
  plus: boolean;
  /** This phone has Yodoku Full (the Google Play purchase in the app). */
  full: boolean;
}

/**
 * True when that day's puzzle is in the paid library and this visitor may not open it.
 * On the website: locked only while selling is on, and not for a Yodoku+ buyer.
 * In the Android app: locked for everyone without Full.
 */
export function isLockedDay(dateStr: string, today: string, s: LockSignals): boolean {
  if (s.native) return !s.full && daysBetween(dateStr, today) > FREE_ARCHIVE_DAYS;
  if (!s.paid || s.plus) return false;
  return daysBetween(dateStr, today) > FREE_ARCHIVE_DAYS;
}

// --- the pass on this device -------------------------------------------------

/**
 * What the server said about a pass.
 * 'processing' = the checkout is finished but the money has not arrived yet
 * (some ways of paying take days). 'unknown' = it could not tell (offline,
 * Stripe or the server down). Neither takes Yodoku+ away or throws the pass
 * out: a buyer is not locked out by a slow bank or somebody's outage.
 */
export type PassAnswer = 'active' | 'processing' | 'invalid' | 'refunded' | 'unknown';

export interface PassDeps {
  storage: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
  };
  fetch: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
    ok: boolean;
    json(): Promise<unknown>;
  }>;
  now: () => number;
  /** Called after Yodoku+ was switched on or off on this device. */
  onChange?: () => void;
}

export function storedPass(deps: PassDeps): string | null {
  const pass = deps.storage.getItem(PASS_KEY);
  return isPassId(pass) ? pass : null;
}

/** True when this device holds a pass and the server confirmed it. */
export function hasPlus(deps: PassDeps): boolean {
  return deps.storage.getItem(PLUS_KEY) === '1' && storedPass(deps) !== null;
}

function setPlus(deps: PassDeps, active: boolean): void {
  const before = deps.storage.getItem(PLUS_KEY) === '1';
  deps.storage.setItem(PLUS_KEY, active ? '1' : '0');
  if (before !== active) deps.onChange?.();
}

export async function askServer(deps: PassDeps, pass: string): Promise<PassAnswer> {
  try {
    const res = await deps.fetch('/api/pass', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pass }),
    });
    if (!res.ok) return 'unknown';
    const data = (await res.json()) as { active?: unknown; reason?: unknown } | null;
    if (data && data.active === true) return 'active';
    if (data && data.active === false) {
      if (data.reason === 'refunded') return 'refunded';
      return data.reason === 'processing' ? 'processing' : 'invalid';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Checks a pass with the server and remembers the answer on this device.
 * - A pass that turns out invalid only removes Yodoku+ when it is the pass this
 *   device was using: a mistyped code never throws away a good one.
 * - A pass that cannot be confirmed yet is kept (when the device holds no other),
 *   so refreshPass() tries it again on the next visit.
 */
export async function activatePass(deps: PassDeps, pass: string): Promise<PassAnswer> {
  if (!isPassId(pass)) return 'invalid';
  const answer = await askServer(deps, pass);
  if (answer === 'active') {
    deps.storage.setItem(PASS_KEY, pass);
    deps.storage.setItem(PASS_CHECKED_KEY, String(deps.now()));
    setPlus(deps, true);
  } else if (answer === 'unknown' || answer === 'processing') {
    if (!storedPass(deps)) deps.storage.setItem(PASS_KEY, pass);
  } else if (storedPass(deps) === pass) {
    deps.storage.removeItem(PASS_KEY);
    deps.storage.removeItem(PASS_CHECKED_KEY);
    setPlus(deps, false);
  }
  return answer;
}

/**
 * Runs when the website opens. Checks the stored pass again when the last
 * check is older than PASS_RECHECK_MS, and switches Yodoku+ off on a device
 * that claims it without holding a pass.
 */
export async function refreshPass(deps: PassDeps): Promise<PassAnswer | null> {
  const pass = storedPass(deps);
  if (!pass) {
    if (deps.storage.getItem(PLUS_KEY) === '1') setPlus(deps, false);
    return null;
  }
  const now = deps.now();
  const checked = Number(deps.storage.getItem(PASS_CHECKED_KEY) || 0);
  const fresh = checked > 0 && checked <= now && now - checked < PASS_RECHECK_MS;
  if (fresh && deps.storage.getItem(PLUS_KEY) === '1') return null;
  return activatePass(deps, pass);
}
