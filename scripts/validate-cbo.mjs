// Validates Change by One word data end to end.
//
//   node scripts/validate-cbo.mjs
//
// Fails (exit 1) if:
//   - public/words-cbo.json is empty / missing a 4–7 letter bucket
//   - any cbo-pairs-{4,5,6,7}.json start/end token is not in the curated list
//   - a pair's optimal_steps does not equal the true BFS distance in the list,
//     or the pair is unsolvable within the list
//   - a day in src/data/calendar/cbo.json names a pair that does not exist
//   - a pair that can still be scheduled starts or ends on a word that is not on
//     the easy answer list, or has no shortest ladder made of easy words only
// Retired pairs only stay for past days, so they may use a blocked or rare word.
import { readFileSync } from 'node:fs';
import { loadEasy } from './lib/easy-words.mjs';

const LENGTHS = [4, 5, 6, 7];
// Game-play move ceiling (reset threshold) — used as the BFS search depth.
const MAX_MOVES = { 4: 10, 5: 12, 6: 12, 7: 14 };
// Approved generation caps (audit decision C, 2026-10-08): every pool's
// optimal_steps must sit inside these bounds.
const PAIR_MAX_STEPS = { 4: 10, 5: 8, 6: 8, 7: 8 };

const wordsData = JSON.parse(readFileSync('public/words-cbo.json', 'utf8'));

const loadBlocklist = (path) =>
  new Set(
    readFileSync(path, 'utf8')
      .split(/\s+/) // safety-blocklist.txt keeps all its words on one line
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean)
  );
// Tokens no generated puzzle may use, not even as a shortest-path step.
const blockedTokens = new Set([
  ...loadBlocklist('scripts/data/answer-blocklist.txt'),
  ...loadBlocklist('scripts/data/prune-blocklist.txt'),
  ...loadBlocklist('scripts/data/safety-blocklist.txt'),
]);
const sets = {};
for (const len of LENGTHS) {
  const list = Array.isArray(wordsData[String(len)]) ? wordsData[String(len)] : [];
  if (list.length === 0) throw new Error(`words-cbo.json has no words for length ${len}`);
  sets[len] = new Set(list.map((w) => w.toLowerCase()));
}
// Profanity and slurs (safety-blocklist.txt) are never in the word list. Every
// start and end word must be in the list, so this also keeps them out of all
// pairs, retired ones and past days included.
const safety = loadBlocklist('scripts/data/safety-blocklist.txt');
if (safety.size < 20) throw new Error('safety-blocklist.txt was not read word by word');
const unsafe = Object.values(wordsData).flat().filter((w) => safety.has(w.toLowerCase()));
if (unsafe.length) throw new Error(`words-cbo.json has ${unsafe.length} blocked word(s): run node scripts/build-cbo-words.mjs`);
console.log('words-cbo.json:', LENGTHS.map((l) => `${l}L=${sets[l].size}`).join(' '));

const pairsByLen = {};
for (const len of LENGTHS) {
  pairsByLen[len] = JSON.parse(readFileSync(`public/cbo-pairs-${len}.json`, 'utf8'));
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
    adj.set(word, nb);
  }
  return adj;
}

function bfsDistance(start, end, adj, maxDepth) {
  if (start === end) return 0;
  const dist = new Map([[start, 0]]);
  let frontier = [start];
  let depth = 0;
  while (frontier.length && depth < maxDepth) {
    const next = [];
    for (const w of frontier) {
      for (const n of adj.get(w) || []) {
        if (n === end) return depth + 1;
        if (!dist.has(n)) {
          dist.set(n, depth + 1);
          next.push(n);
        }
      }
    }
    frontier = next;
    depth++;
  }
  return -1;
}

const adjByLen = {};
for (const len of LENGTHS) adjByLen[len] = buildAdjacency([...sets[len]]);
const easy = loadEasy();
const easyAdjByLen = {};
for (const len of LENGTHS) easyAdjByLen[len] = buildAdjacency([...sets[len]].filter((w) => easy.has(w)));
let easyChecked = 0;

// --- 1. every pair token is in the curated list, and every pair is solvable ---
let checked = 0;
for (const len of LENGTHS) {
  const pairs = pairsByLen[len];
  if (!Array.isArray(pairs) || pairs.length === 0) throw new Error(`cbo-pairs-${len}.json is empty`);
  const seen = new Set();
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    const s = String(p.start_word || '').toLowerCase();
    const e = String(p.end_word || '').toLowerCase();
    const where = `cbo-pairs-${len}.json[${i}] ${s}→${e}`;
    if (!sets[len].has(s)) throw new Error(`${where}: start word not in curated list`);
    if (!sets[len].has(e)) throw new Error(`${where}: end word not in curated list`);
    if (s === e) throw new Error(`${where}: start equals end`);
    if (!p.retired && (blockedTokens.has(s) || blockedTokens.has(e))) throw new Error(`${where}: blocked endpoint token (name/prune/safety)`);
    if (!Number.isInteger(p.optimal_steps) || p.optimal_steps < 1) throw new Error(`${where}: bad optimal_steps ${p.optimal_steps}`);
    const dist = bfsDistance(s, e, adjByLen[len], MAX_MOVES[len]);
    if (dist === -1) throw new Error(`${where}: no solvable ladder within the dictionary`);
    if (dist !== p.optimal_steps) throw new Error(`${where}: optimal_steps=${p.optimal_steps} but BFS distance=${dist}`);
    if (p.optimal_steps > PAIR_MAX_STEPS[len]) throw new Error(`${where}: optimal_steps=${p.optimal_steps} exceeds approved cap ${PAIR_MAX_STEPS[len]}`);
    if (p.optimal_steps > MAX_MOVES[len]) throw new Error(`${where}: optimal_steps exceeds max moves ${MAX_MOVES[len]}`);
    if (!p.retired) {
      if (!easy.has(s) || !easy.has(e)) throw new Error(`${where}: still scheduled but not both words are on answer-easy.txt (retire it)`);
      if (bfsDistance(s, e, easyAdjByLen[len], dist) !== dist) throw new Error(`${where}: no shortest ladder of easy words only (retire it)`);
      easyChecked++;
    }
    const key = s < e ? `${s}|${e}` : `${e}|${s}`;
    if (seen.has(key)) throw new Error(`${where}: duplicate pair`);
    seen.add(key);
    checked++;
  }
  console.log(`cbo-pairs-${len}.json: ${pairs.length} pairs ok (all tokens in list, all solvable)`);
}
console.log(`pair checks: ${checked} pairs validated; ${easyChecked} still to schedule, all with easy words and an all-easy shortest ladder`);

// --- 2. every day in the calendar names a pair that exists ---
const calendar = JSON.parse(readFileSync('src/data/calendar/cbo.json', 'utf8'));
const known = LENGTHS.map((len) => new Set(pairsByLen[len].map((p) => `${p.start_word}>${p.end_word}`)));
calendar.days.forEach((day, n) => {
  if (day.length !== LENGTHS.length) throw new Error(`calendar day ${n}: expected ${LENGTHS.length} pairs`);
  day.forEach((id, i) => {
    if (!known[i].has(id)) throw new Error(`calendar day ${n}: unknown ${LENGTHS[i]}-letter pair ${id}`);
  });
});
console.log(`calendar: ${calendar.days.length} days × ${LENGTHS.length} lengths, every pair exists`);

console.log('\nALL CHECKS PASSED');
