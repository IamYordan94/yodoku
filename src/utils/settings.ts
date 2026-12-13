// settings.ts — the player's own switches. They are kept on the device only.

import { isNativeApp } from './platform';

const SOUND_KEY = 'yodoku_sound';
const HAPTICS_KEY = 'yodoku_haptics';

// If the browser refuses to store anything (private mode), a switch still works
// until the page is closed.
const memory = new Map<string, boolean>();

function read(key: string, fallback: boolean): boolean {
  const kept = memory.get(key);
  if (kept !== undefined) return kept;
  try {
    const stored = localStorage.getItem(key);
    if (stored === '1') return true;
    if (stored === '0') return false;
  } catch {
    /* fall through */
  }
  return fallback;
}

function write(key: string, on: boolean): void {
  memory.set(key, on);
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    /* kept in memory only */
  }
}

/**
 * Sound starts ON in the app, as in any phone game, and OFF on the website,
 * where a page that suddenly makes noise is unwelcome. The player's own choice
 * always wins.
 */
export function soundOn(): boolean {
  return read(SOUND_KEY, isNativeApp());
}

export function setSoundOn(on: boolean): void {
  write(SOUND_KEY, on);
}

/** Vibration exists in the app only. On from the start. */
export function hapticsOn(): boolean {
  return read(HAPTICS_KEY, true);
}

export function setHapticsOn(on: boolean): void {
  write(HAPTICS_KEY, on);
}
