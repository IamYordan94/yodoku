// Generates word-ladder pairs for Change by One from the curated dictionary.
//
//   node scripts/gen-cbo-pairs.mjs
//
// Every pair is guaranteed solvable inside public/words-cbo.json: the shortest
// path is computed by BFS over the dictionary itself. Start/end words are drawn
// only from curated tokens that are NOT common given/surnames
// (scripts/data/answer-blocklist.txt), and the reconstructed shortest path is
// rejected if any intermediate step is a name — so puzzle words stay words a
// player recognises. The audited abbreviation / foreign-word / proper-noun
// blocklist (scripts/data/prune-blocklist.txt) and the safety blocklist
// (scripts/data/safety-blocklist.txt) are applied on top: since
// build-cbo-words.mjs already removed those tokens from the dictionary they can
// never appear, but the exclusion is kept explicit so a future dictionary
// refresh cannot leak them back in. Names remain valid for MANUAL play because
// the game's dictionary file still contains them.
//
// Generation is deterministic (fixed seed) so re-runs reproduce the same pools.
//
// Easy words (2026-12-17): start and end words come from the easy answer list
// (scripts/data/answer-easy.txt), and at least one shortest ladder must use easy
// words only. optimal_steps is still the true distance in the full dictionary the
// game accepts, so a player may take a shortcut through a rarer word but never
// beats "best". The files are never rebuilt from scratch any more: every pair
// already in them stays (a past day may name it). A pair that breaks the easy
// rule is marked "retired" (kept for past days, never scheduled again), and new
// easy pairs are added at the end until TARGET_PER_LENGTH pairs can be scheduled.
//
// Step caps (audit decision C, 2026-10-08): ladders are kept short so the
// daily fits the "one minute per game" promise. 4-letter keeps its 3..10 range;
// 5/6/7-letter are capped at 8 steps (mins unchanged at 4/5/5). The caps and
// mins are the single source of truth below — edit them here and the re-run
// keeps them.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadEasy } from './lib/easy-words.mjs';

// ─── Parameters ──────────────────────────────────────────────────────────────
// Minimum / maximum number of single-letter steps for a generated pair.
// 4L: audit range 3..10 (unchanged). 5/6/7L: audit cap max 8, mins 4/5/5.
const PAIR_MIN_STEPS = { 4: 3, 5: 4, 6: 5, 7: 5 };
const PAIR_MAX_STEPS = { 4: 10, 5: 8, 6: 8, 7: 8 };
const TARGET_PER_LENGTH = 400;
// Easy ladders of 6 and 7 letters are scarce, so a word may start or end up to
// MAX_USES of the pairs that can be scheduled (one per round, so all words get a
// turn before any word gets a second one).
const MAX_USES = 8;
const LENGTHS = [4, 5, 6, 7];
const SEED = 0x0c0d0b1a; // fixed -> reproducible pools

const wordsData = JSON.parse(readFileSync('public/words-cbo.json', 'utf8'));
const easy = loadEasy();

const loadBlocklist = (path) =>
  new Set(
    readFileSync(path, 'utf8')
      .split(/\s+/) // safety-blocklist.txt keeps all its words on one line
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean)
  );

// A token excluded from endpoints and from every reconstructed shortest path.
const blocked = new Set([
  ...loadBlocklist('scripts/data/answer-blocklist.txt'),
  ...loadBlocklist('scripts/data/prune-blocklist.txt'),
  ...loadBlocklist('scripts/data/safety-blocklist.txt'),
]);

// Deterministic PRNG (mulberry32) — [0,1) stream, reproducible across runs.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// In-place Fisher-Yates using a seeded RNG.
function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildAdjacency(dict) {
  const set = new Set(dict);
  const adj = new Map();
  for (const word of dict) {
    const nb = [];
    for (let i = 0; i < word.length; i++) {
      for (let c = 97; c <= 122; c++) {
        const ch = String.fromCharCode(c);
        if (ch === word[i]) continue;
        const candidate = word.slice(0, i) + ch + word.slice(i + 1);
        if (set.has(candidate)) nb.push(candidate);
      }
    }
    adj.set(word, [...new Set(nb)]);
  }
  return adj;
}

// BFS from `start`, capped at `maxDepth`, returning distance + parent maps.
function bfsFrom(start, adj, maxDepth) {
  const dist = new Map([[start, 0]]);
  const parent = new Map();
  let frontier = [start];
  let depth = 0;
  while (frontier.length && depth < maxDepth) {
    const next = [];
    for (const w of frontier) {
      for (const n of adj.get(w) || []) {
        if (!dist.has(n)) {
          dist.set(n, depth + 1);
          parent.set(n, w);
          next.push(n);
        }
      }
    }
    frontier = next;
    depth++;
  }
  return { dist, parent };
}

/** Shortest distance from `start` to `end` in `adj` (-1 when over maxDepth). */
function distance(start, end, adj, maxDepth) {
  const { dist } = bfsFrom(start, adj, maxDepth);
  return dist.get(end) ?? -1;
}

/** True when the pair follows the easy rule (see the top of this file). */
function isEasyPair(pair, full, easyAdj, maxSteps) {
  if (!easy.has(pair.start_word) || !easy.has(pair.end_word)) return false;
  const d = distance(pair.start_word, pair.end_word, full, maxSteps + 1);
  return d === pair.optimal_steps && distance(pair.start_word, pair.end_word, easyAdj, d) === d;
}

function generatePairs(length, targetCount, minSteps, maxSteps, rng) {
  const file = `public/cbo-pairs-${length}.json`;
  const pairs = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
  const dict = [...new Set((wordsData[String(length)] || []).map((w) => w.toLowerCase()))];
  if (dict.length === 0) {
    console.log(`  No words of length ${length}, skipping.`);
    return pairs;
  }
  const adj = buildAdjacency(dict);
  const easyWords = dict.filter((w) => easy.has(w) && !blocked.has(w));
  const easyAdj = buildAdjacency(easyWords);
  const edgeCount = ([...adj.values()].reduce((s, n) => s + n.length, 0) / 2) | 0;
  console.log(`  ${dict.length} words (${easyWords.length} easy), ${edgeCount} edges`);

  // Pairs already in the file: keep them all, retire the ones that break the rule.
  let retiredNow = 0;
  for (const pair of pairs) {
    if (pair.retired || isEasyPair(pair, adj, easyAdj, maxSteps)) continue;
    pair.retired = true;
    retiredNow++;
  }
  const used = new Set(pairs.map((p) => [p.start_word, p.end_word].sort().join('|')));
  const live = () => pairs.filter((p) => !p.retired).length;
  console.log(`  kept ${pairs.length} pairs, retired ${retiredNow} now, ${live()} can be scheduled`);

  const uses = new Map();
  const use = (w) => uses.set(w, (uses.get(w) ?? 0) + 1);
  for (const p of pairs) if (!p.retired) { use(p.start_word); use(p.end_word); }

  const shuffled = shuffle(easyWords.slice(), rng);
  const searchDepth = maxSteps + 1;
  const candidatesOf = new Map();
  let added = 0;
  for (let round = 1; round <= MAX_USES; round++) {
    // A word takes part in at most one new pair per round, so pairs that play
    // close together never share a word.
    const inRound = new Set();
    for (const start of shuffled) {
      if (live() >= targetCount) break;
      if ((uses.get(start) ?? 0) >= round || inRound.has(start)) continue;
      if (!candidatesOf.has(start)) {
        const { dist } = bfsFrom(start, adj, searchDepth);
        const { dist: easyDist } = bfsFrom(start, easyAdj, searchDepth);
        candidatesOf.set(start, [...dist.entries()]
          .filter(([w, d]) => w !== start && d >= minSteps && d <= maxSteps && easy.has(w) && !blocked.has(w)
            && easyDist.get(w) === d)
          .sort(() => rng() - 0.5));
      }
      for (const [end, d] of candidatesOf.get(start)) {
        const key = [start, end].sort().join('|');
        if (used.has(key) || (uses.get(end) ?? 0) >= round || inRound.has(end)) continue;
        used.add(key);
        inRound.add(start);
        inRound.add(end);
        use(start);
        use(end);
        pairs.push({ start_word: start, end_word: end, optimal_steps: d });
        added++;
        break;
      }
    }
  }
  console.log(`  added ${added} new pairs`);
  return pairs;
}

const configs = LENGTHS.map((length) => ({
  length,
  target: TARGET_PER_LENGTH,
  min: PAIR_MIN_STEPS[length],
  max: PAIR_MAX_STEPS[length],
}));

let ok = true;
for (const { length, target, min, max } of configs) {
  console.log(`\nChecking ${length}-letter pairs (target: ${target} to schedule, steps ${min}-${max})...`);
  const rng = mulberry32(SEED + length);
  const pairs = generatePairs(length, target, min, max, rng);
  const live = pairs.filter((p) => !p.retired).length;
  console.log(`  ${pairs.length} pairs in the file, ${live} can be scheduled`);
  if (live === 0) ok = false;
  writeFileSync(`public/cbo-pairs-${length}.json`, JSON.stringify(pairs, null, 2) + '\n');
  console.log(`  Saved → public/cbo-pairs-${length}.json`);
}

if (!ok) {
  console.error('\nFAILED: at least one length has no pair to schedule');
  process.exit(1);
}
console.log('\nDone. Run: node scripts/validate-cbo.mjs');
