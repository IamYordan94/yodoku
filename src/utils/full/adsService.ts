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

/** Set once consent and the SDK start are through; null on the website and for Full owners. */
let port: AdsPort | null = null;
let starting: Promise<void> | null = null;
/** An ad is loaded and waits for the next break. */
let ready = false;
let loading = false;
let offered = false;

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
 * ad SDK, then one ad is loaded. Never throws.
 */
export function startAds(): Promise<void> {
  starting ??= (async () => {
    if (hasFull(phoneStorage)) return;
    const p = await loadAdsPort().catch(() => null);
    if (!p) return;
    await quietly(() => p.consent());
    await quietly(() => p.init());
    port = p;
    await prepareNext(p);
  })();
  return starting;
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
 * Resolves (true when an ad was shown) once the ad is closed. Never throws.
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
    const shown = await p.show().catch(() => false);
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
