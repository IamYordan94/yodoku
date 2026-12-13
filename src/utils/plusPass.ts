// plusPass.ts — the buyer's Yodoku+ pass in this browser.
// The rules live in plusCore.ts; this file only plugs in the real browser.

import { PAID_ENABLED, PLUS_CHANGE_EVENT } from './monetization';
import * as core from './plusCore';
import type { PassAnswer, PassDeps } from './plusCore';

export type { PassAnswer };

const deps: PassDeps = {
  // A browser with storage switched off must not break the page.
  storage: {
    getItem(key) {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        localStorage.setItem(key, value);
      } catch {
        /* nothing to remember it in */
      }
    },
    removeItem(key) {
      try {
        localStorage.removeItem(key);
      } catch {
        /* nothing to remove */
      }
    },
  },
  fetch: (url, init) => fetch(url, init),
  now: () => Date.now(),
  onChange: () => window.dispatchEvent(new Event(PLUS_CHANGE_EVENT)),
};

/** The pass this device holds, or null. */
export function readPass(): string | null {
  return core.storedPass(deps);
}

/** The buyer's personal link for their other devices. */
export function personalLink(pass: string): string {
  return core.passLink(pass, window.location.origin);
}

/** Checks a pass with the server and remembers the answer on this device. */
export async function activatePass(pass: string): Promise<PassAnswer> {
  if (!PAID_ENABLED) return 'invalid';
  return core.activatePass(deps, pass);
}

/** Runs when the website opens: re-checks the stored pass now and then. */
export async function refreshPass(): Promise<void> {
  if (!PAID_ENABLED) return;
  await core.refreshPass(deps);
}
