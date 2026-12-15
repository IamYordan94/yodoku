// The games finished on a date (yodoku_done_v1), kept up to date while the
// screen is open: markDone() fires DONE_EVENT, another tab fires 'storage'.
import { useMemo, useSyncExternalStore } from 'react';
import { DONE_EVENT, DONE_KEY, readDoneLog } from '../../utils/doneLog';

function subscribe(onChange: () => void): () => void {
  window.addEventListener(DONE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(DONE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

// The stored text itself is the snapshot: a string compares by value, so the
// screen only redraws when the log really changed.
function rawLog(): string {
  try {
    return localStorage.getItem(DONE_KEY) ?? '';
  } catch {
    return '';
  }
}

/** `loadDoneLog()[date] ?? []`, read again whenever the done log changes. */
export function useDoneIds(date: string): string[] {
  const raw = useSyncExternalStore(subscribe, rawLog, () => '');
  return useMemo(() => readDoneLog(raw || null)[date] ?? [], [raw, date]);
}
