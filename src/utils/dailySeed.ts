// dailySeed.ts — today's date, and the seeded random used to mix quiz options.

/** Deterministic random from a text seed: same seed, same numbers, everywhere. */
export function seedRandom(seed: string): () => number {
  // mulberry32 — clean PRNG, well-distributed
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Today's date as YYYY-MM-DD on the player's own clock. All seven games use
 * this one function, so every game gets its new puzzle at the same moment:
 * midnight where the player is. Two players on the same date always get the
 * same puzzle.
 */
export function getTodayDateStr(now: Date = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
