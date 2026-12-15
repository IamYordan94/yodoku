// adsService.ts — the full-screen ad at the break after a finished game
// (Android app only).
//
// startAds() gets one ad ready when the app opens. adAtBreak() runs at the break
// after a finished game ("Next game", or closing the result panel). When an ad
// may show is decided in utils/adRules.ts. On the website there is no AdsPort,
// so both do nothing and nothing is stored.

import { showToast } from '../../components/Toast';
import { getTodayDateStr } from '../dailySeed';
import { mayShowAd, noteBreak, noteShown, readAdLog, writeAdLog } from '../adRules';
import { hasFull, type KeyStore } from '../fullCore';
import { isNativeApp } from '../platform';
import { INTERSTITIAL_ID, loadAdsPort, type AdsPort } from './ads';

/** localStorage, looked up on every use. Errors are caught in adRules.ts and fullCore.ts. */
const phoneStorage: KeyStore = {
  getItem: (k) => window.localStorage.getItem(k),
  setItem: (k, v) => window.localStorage.setItem(k, v),
  removeItem: (k) => window.localStorage.removeItem(k),
};

/** The longest a shown ad may hold the player at the break ("Next game" waits for it). */
const SHOW_TIMEOUT_MS = 60_000;

/**
 * Set once consent and the SDK start are through. Null on the website, for Full
 * owners, and for the whole session when the consent question failed.
 */
let port: AdsPort | null = null;
let starting: Promise<void> | null = null;
/** An ad is loaded and waits for the next break. */
let ready = false;
let loading = false;
let offered = false;
/** Google says the player must be able to reopen the ad choice (More → Ad choices). */
let privacyOptionsRequired = false;
let privacyPort: AdsPort | null = null;

async function quietly(step: () => Promise<void>): Promise<void> {
  try {
    await step();
  } catch {
    // a failed step never stops the app; prepare() reports whether an ad is ready
  }
}

/** Loads the next ad in the background, unless one is ready or on its way. */
async function prepareNext(p: AdsPort): Promise<void> {
  if (ready || loading) return;
  loading = true;
  try {
    ready = await p.prepare(INTERSTITIAL_ID);
  } catch {
    ready = false;
  } finally {
    loading = false;
  }
}

/**
 * Called once when the app opens. Nothing for Full owners. Otherwise: Google's
 * consent question first (its form only where the law asks for it), then the
 * ad SDK, then one ad is loaded. Without a consent answer (offline, an error)
 * there are no ads until the app is opened again. Never throws.
 */
export function startAds(): Promise<void> {
  starting ??= (async () => {
    if (hasFull(phoneStorage)) return;
    const p = await loadAdsPort().catch(() => null);
    if (!p) return;
    try {
      const answer = await p.consent();
      privacyOptionsRequired = !!answer && answer.privacyOptionsRequired === true;
      privacyPort = p;
    } catch {
      return;
    }
    await quietly(() => p.init());
    port = p;
    await prepareNext(p);
  })();
  return starting;
}

/** True when More shows "Ad choices": the app, no Full, and Google says the choice must be reopenable. */
export function adChoicesAvailable(): boolean {
  return isNativeApp() && privacyOptionsRequired && !hasFull(phoneStorage);
}

/**
 * Opens Google's privacy options form, then reads the answer again. When ads are
 * no longer allowed, no further ad shows this session. When they are newly
 * allowed, they start at the next app start: the SDK never starts mid-session.
 * Never throws.
 */
export async function openAdChoices(): Promise<void> {
  const p = privacyPort;
  if (!adChoicesAvailable() || !p?.privacyOptions) return;
  try {
    if (!(await p.privacyOptions())) port = null;
  } catch {
    // the form failed to open: nothing changes
  }
}

/**
 * show(), settled once: closed (true), failed (false), or after the time limit.
 * A show that runs out of time counts as shown: the ad may still be on screen,
 * so the 3-minute gap and the daily cap still apply. A late answer is ignored.
 */
function showAtMost(p: AdsPort): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(true), p.showTimeoutMs ?? SHOW_TIMEOUT_MS);
    Promise.resolve()
      .then(() => p.show())
      .then(
        (shown) => resolve(shown),
        () => resolve(false),
      )
      .finally(() => clearTimeout(timer));
  });
}

/** After the first ad of an app session: one tap to Yodoku Full in More. */
function offerFull(): void {
  if (offered) return;
  offered = true;
  showToast('No ads with Yodoku Full', { to: '/settings#full' });
}

/**
 * The break after a finished game. Counts it, and shows the ad when the rules
 * allow one and an ad is already loaded; it never waits for one to load.
 * Resolves (true when an ad was shown) once the ad is closed, at the latest
 * after SHOW_TIMEOUT_MS. Never throws.
 */
export async function adAtBreak(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const log = noteBreak(readAdLog(phoneStorage), getTodayDateStr());
    writeAdLog(phoneStorage, log);
    const p = port;
    if (!p || !mayShowAd(log, Date.now(), hasFull(phoneStorage))) return false;
    if (!ready) {
      void prepareNext(p); // maybe in time for the next break
      return false;
    }
    ready = false;
    const shown = await showAtMost(p);
    if (shown) {
      writeAdLog(phoneStorage, noteShown(log, Date.now()));
      offerFull();
    }
    void prepareNext(p);
    return shown;
  } catch {
    return false;
  }
}
