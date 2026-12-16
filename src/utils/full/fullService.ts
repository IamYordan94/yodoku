// fullService.ts — Yodoku Full for the screens: the service from
// fullServiceCore.ts, plugged into this phone's store, localStorage and clock.
//
// On the website the store is null, so start() does nothing, buyFull() answers
// 'unavailable' and the price is null. Nothing touches the browser at import time.

import { FULL_CHANGE_EVENT, type KeyStore, type OwnAnswer } from '../fullCore';
import { getTodayDateStr } from '../dailySeed';
import { loadStorePort, type BuyResult } from './store';
import { createFullService, type FullService } from './fullServiceCore';

export { createFullService };

/** localStorage, looked up on every use. Errors are caught in fullCore.ts. */
const phoneStorage: KeyStore = {
  getItem: (k) => window.localStorage.getItem(k),
  setItem: (k, v) => window.localStorage.setItem(k, v),
  removeItem: (k) => window.localStorage.removeItem(k),
};

let service: Promise<FullService> | null = null;
let current: FullService | null = null;

function fullService(): Promise<FullService> {
  service ??= loadStorePort()
    .catch(() => null)
    .then((port) => {
      current = createFullService({
        port,
        storage: phoneStorage,
        today: () => getTodayDateStr(),
        emit: () => window.dispatchEvent(new Event(FULL_CHANGE_EVENT)),
      });
      return current;
    });
  return service;
}

/** Called once when the app opens: connect to Google Play and ask who owns Full. */
export async function startFull(): Promise<void> {
  await (await fullService()).start();
}

export async function buyFull(): Promise<BuyResult> {
  return (await fullService()).buy();
}

/** The app is back in the foreground: ask Google Play again (a payment may have gone through). */
export async function recheckFull(): Promise<void> {
  await (await fullService()).recheck();
}

/** "Restore purchase": ask Google Play again. */
export async function restoreFull(): Promise<OwnAnswer> {
  return (await fullService()).restore();
}

/** Google Play's localized price, or null (website, offline, or not loaded yet). */
export function getFullPrice(): string | null {
  return current?.price() ?? null;
}
