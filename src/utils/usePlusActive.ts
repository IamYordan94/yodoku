import { useSyncExternalStore } from 'react';
import { PLUS_CHANGE_EVENT, isPlusActive } from './monetization';

function subscribe(onChange: () => void): () => void {
  window.addEventListener(PLUS_CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange); // bought in another tab
  return () => {
    window.removeEventListener(PLUS_CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** True when this device has Yodoku+. The component redraws when that changes. */
export function usePlusActive(): boolean {
  return useSyncExternalStore(subscribe, isPlusActive, () => false);
}
