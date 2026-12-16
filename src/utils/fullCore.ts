// fullCore.ts — who owns Yodoku Full on this phone (the one Google Play
// purchase in the Android app).
//
// Nothing in here touches the browser, the store or React: storage is handed
// in. That is what lets scripts/test-full.mjs test every rule.

/** '1' = this phone has Yodoku Full. */
export const FULL_KEY = 'yodoku_full';
/** A JSON array of the distinct days (YYYY-MM-DD) on which the store said "not owned". */
export const FULL_MISSES_KEY = 'yodoku_full_misses';
/** The Google Play product id. A one-time (non-consumable) purchase. */
export const FULL_PRODUCT_ID = 'yodoku_full';
/** Full is removed only after the store said "not owned" on this many different days. */
export const FULL_MISS_DAYS = 3;
/** Fired on `window` when Full is switched on or off on this phone. */
export const FULL_CHANGE_EVENT = 'yodoku-full-change';

/** What the store said. 'unknown' = offline, store not ready, or an error. */
export type OwnAnswer = 'owned' | 'notOwned' | 'unknown';

export interface KeyStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

function read(storage: KeyStore, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/** True when this phone remembers owning Full. */
export function hasFull(storage: KeyStore): boolean {
  return read(storage, FULL_KEY) === '1';
}

/** The stored miss days. Anything unreadable counts as no misses. */
function readMisses(storage: KeyStore): string[] {
  try {
    const list: unknown = JSON.parse(read(storage, FULL_MISSES_KEY) ?? '[]');
    if (!Array.isArray(list)) return [];
    return [...new Set(list.filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)))];
  } catch {
    return [];
  }
}

/**
 * Remembers what the store said. Never throws.
 * - 'owned' switches Full on and clears the misses.
 * - 'unknown' changes nothing.
 * - 'notOwned' counts a miss for `today` (only on a phone that has Full) and
 *   switches Full off once FULL_MISS_DAYS different days have a miss.
 */
export function applyOwnAnswer(
  storage: KeyStore,
  answer: OwnAnswer,
  today: string,
): { full: boolean; changed: boolean } {
  const before = hasFull(storage);
  try {
    if (answer === 'owned') {
      storage.setItem(FULL_KEY, '1');
      storage.removeItem(FULL_MISSES_KEY);
    } else if (answer === 'notOwned' && before) {
      const misses = readMisses(storage);
      if (!misses.includes(today)) misses.push(today);
      if (misses.length >= FULL_MISS_DAYS) {
        storage.removeItem(FULL_KEY);
        storage.removeItem(FULL_MISSES_KEY);
      } else {
        storage.setItem(FULL_MISSES_KEY, JSON.stringify(misses));
      }
    }
  } catch {
    // storage refused: keep whatever the phone already remembers
  }
  const full = hasFull(storage);
  return { full, changed: full !== before };
}
