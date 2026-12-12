// The rules that chose each day's puzzle before the calendar files existed.
//
// Frozen on purpose: plan-calendar.mjs --seed uses them once to write down what
// players really saw on past days. Nothing in the live games uses this file.

const DAY_MS = 86400000;
const day = (s) => Date.parse(s + 'T00:00:00Z') / DAY_MS;

export function seedRandom(seed) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** ORDERLE, FERMI, 7 Letters: days since launch, looping over the list. */
export const rotation = (date, launch, count) => (((day(date) - day(launch)) % count) + count) % count;

/** Word Pool: a random category per date. */
export const wordpoolIndex = (date, count) => Math.floor(seedRandom(date)() * count);

/** Change by One: one random pair per word length, all from one seed. */
export function cboIndexes(date, counts) {
  let hash = 0;
  for (let i = 0; i < date.length; i++) hash = (Math.imul(31, hash) + date.charCodeAt(i)) | 0;
  let s = Math.abs(hash);
  const rng = () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return counts.map((n) => Math.floor(rng() * n));
}

/** Quiz Master: ten random questions per date. */
export function quizIds(questions, date, ramp) {
  const rng = seedRandom('quizmaster:' + date);
  const pools = { 1: [], 2: [], 3: [] };
  for (const q of questions) if (pools[q.difficulty]) pools[q.difficulty].push(q);
  const picked = [];
  const usedCats = new Set();
  for (const diff of ramp) {
    const pool = pools[diff];
    if (pool.length === 0) continue;
    const fresh = pool.filter((q) => !usedCats.has(q.category));
    const candidate = fresh.length > 0 ? fresh : pool;
    const q = candidate[Math.floor(rng() * candidate.length)];
    picked.push(q.id);
    usedCats.add(q.category);
    pool.splice(pool.indexOf(q), 1);
  }
  return picked;
}
