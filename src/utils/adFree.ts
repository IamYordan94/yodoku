// adFree.ts — the single source of truth for the ad-free gate.
//
// Ads are for website visitors who said yes to them (utils/adConsent.ts). This
// file covers who never gets them, whatever they answered:
//   • the native Android app, and
//   • a web visitor with a stored Yodoku+ state.
// There is deliberately no address switch for it on the live site: ?plus=1 and
// ?native=1 used to turn the ads off for anyone. ?native=1 still imitates the
// app on your own computer (localhost).
//
// index.html repeats both rules in a small <head> script, so nothing is even
// requested from the ad company. scripts/test-ad-guard.mjs compares the two.

export const PLUS_STORAGE_KEY = 'yodoku_plus_local';

export interface AdGuardSignals {
  /** ?native=1 on localhost — imitates the native app in a browser. */
  nativeParam: boolean;
  /** window.Capacitor.isNativePlatform() (or platform !== 'web'). */
  capacitorNative: boolean;
  /** Native WebView origin: https://localhost (Capacitor server.androidScheme). */
  nativeOrigin: boolean;
  /** Persisted Yodoku+ state (localStorage `yodoku_plus_local` === '1'). */
  storedPlus: boolean;
}

/** Minimal window-shaped surface so the guard stays unit-testable. */
export interface GuardWindow {
  location?: { protocol?: string; hostname?: string; port?: string; search?: string };
  Capacitor?: { isNativePlatform?: () => boolean; platform?: string };
  localStorage?: { getItem: (key: string) => string | null };
}

/** Read a `name=1` query flag without ever throwing. */
export function hasSearchFlag(search: string, name: string): boolean {
  try {
    return new URLSearchParams(search).get(name) === '1';
  } catch {
    return false;
  }
}

/** ?native=1 counts only on the computer that serves the site itself. */
export function isNativeSwitch(hostname: string, search: string): boolean {
  return (hostname === 'localhost' || hostname === '127.0.0.1') && hasSearchFlag(search, 'native');
}

/** Native WebView origin check that does NOT depend on Capacitor bridge timing. */
export function isNativeOrigin(protocol: string, hostname: string, port: string): boolean {
  return protocol === 'https:' && hostname === 'localhost' && port === '';
}

/** True when the current window is the native app (or ?native=1 on localhost). */
export function isNativeShell(win: GuardWindow): boolean {
  const loc = win.location ?? {};
  if (isNativeSwitch(loc.hostname ?? '', loc.search ?? '')) return true;
  const cap = win.Capacitor;
  if (cap) {
    if (typeof cap.isNativePlatform === 'function') {
      if (cap.isNativePlatform()) return true;
    } else if (typeof cap.platform === 'string' && cap.platform !== 'web') {
      return true;
    }
  }
  return isNativeOrigin(loc.protocol ?? '', loc.hostname ?? '', loc.port ?? '');
}

/** True when the visitor must never receive the ad tag. */
export function isAdFree(s: AdGuardSignals): boolean {
  return s.nativeParam || s.capacitorNative || s.nativeOrigin || s.storedPlus;
}

/**
 * May this visitor get ads at all? (They still have to say yes first.)
 * Pure function — no window access — so it is exhaustively unit-tested.
 */
export function shouldLoadAdTag(s: AdGuardSignals): boolean {
  return !isAdFree(s);
}

function readStoredPlus(win: GuardWindow): boolean {
  try {
    return win.localStorage?.getItem(PLUS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Collect the live signals from a window object. */
export function currentSignals(win: GuardWindow): AdGuardSignals {
  const loc = win.location ?? {};
  const search = loc.search ?? '';
  const cap = win.Capacitor;
  let capacitorNative = false;
  if (cap) {
    if (typeof cap.isNativePlatform === 'function') {
      capacitorNative = cap.isNativePlatform();
    } else {
      capacitorNative = typeof cap.platform === 'string' && cap.platform !== 'web';
    }
  }
  return {
    nativeParam: isNativeSwitch(loc.hostname ?? '', search),
    capacitorNative,
    nativeOrigin: isNativeOrigin(loc.protocol ?? '', loc.hostname ?? '', loc.port ?? ''),
    storedPlus: readStoredPlus(win),
  };
}

/** Live check against the real window — used by ad surfaces. */
export function shouldLoadAdTagNow(): boolean {
  return shouldLoadAdTag(currentSignals(window as unknown as GuardWindow));
}
