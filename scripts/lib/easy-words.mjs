// The easy answer words (scripts/data/answer-easy.txt): words an ordinary adult,
// also one whose first language is not English, knows. Every puzzle answer made
// for a day from EASY_FROM on comes from this list. Players may still type any
// word the games accepted before; rare words just are never required.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'answer-easy.txt');

/** First day whose answers must all be easy words. Days before it never change. */
export const EASY_FROM = '2026-12-29';

/** Lowest wordfreq Zipf score on the list (about 4 uses per million words). */
export const EASY_LINE = 3.6;

/** Map of easy word -> Zipf score. */
export function loadEasy() {
  const map = new Map();
  for (const line of fs.readFileSync(FILE, 'utf8').split(/\r?\n/)) {
    const [word, score] = line.trim().split(/\s+/);
    if (!word || word.startsWith('#')) continue;
    map.set(word, Number(score));
  }
  return map;
}
