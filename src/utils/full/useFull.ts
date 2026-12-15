import { useSyncExternalStore } from 'react';
import { FULL_CHANGE_EVENT, hasFull } from '../fullCore';
import { isNativeApp } from '../platform';
import { getFullPrice } from './fullService';

function subscribe(onChange: () => void): () => void {
  window.addEventListener(FULL_CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(FULL_CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

function fullActive(): boolean {
  if (!isNativeApp()) return false;
  try {
    return hasFull(window.localStorage);
  } catch {
    return false;
  }
}

function fullPrice(): string | null {
  return isNativeApp() ? getFullPrice() : null;
}

/** True when this phone has Yodoku Full. Always false on the website. */
export function useFullActive(): boolean {
  return useSyncExternalStore(subscribe, fullActive, () => false);
}

/** Google Play's localized price for Yodoku Full, or null. Always null on the website. */
export function useFullPrice(): string | null {
  return useSyncExternalStore(subscribe, fullPrice, () => null);
}
