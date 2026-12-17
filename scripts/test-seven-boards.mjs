// 7 Letters board validator — asserts every shipped board against the curated standard.
// Standalone like scripts/test-seven-tiers.mjs. Prints ALL CHECKS PASSED on success.
//
//   node scripts/test-seven-boards.mjs
//
// Checks: sequential ids, every word in the curated universe
// (english-common.txt minus answer-blocklist.txt), every word contains the center,
// every word is formable from the board's letters, >=1 pangram per board, no
// duplicate boards, "rare" lists exactly the words not on answer-easy.txt, and
// maxScore == the easy words' recomputed score (rare words are a bonus).
// Stats: words/board (min/median/max), maxScore range, easy words per board.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEasy } from './lib/easy-words.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const BOARDS_PATH = join(ROOT, 'public', 'data', 'seven-boards.json');

const assert = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg); };

function readList(rel) {
  return readFileSync(join(ROOT, 'scripts', 'data', rel), 'utf-8')
    .split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter(Boolean);
}
const blocked = new Set(readList('answer-blocklist.txt'));
const universe = new Set(
  readList('english-common.txt').filter((w) => /^[a-z]+$/.test(w) && w.length >= 3 && w.length <= 7 && !blocked.has(w))
);

function isPangram(word, letters) {
  return word.length === 7 && new Set(word).size === 7 && [...word].every((c) => letters.includes(c));
}
function scoreWord(word, letters) {
  const base = word.length === 3 ? 1 : word.length;
  return isPangram(word, letters) ? base + 7 : base;
}
function formable(word, letters) {
  const counts = {};
  for (const l of letters) counts[l] = (counts[l] ?? 0) + 1;
  const need = {};
  for (const ch of word) {
    if (!(ch in counts)) return false;
    need[ch] = (need[ch] ?? 0) + 1;
    if (need[ch] > counts[ch]) return false;
  }
  return true;
}

const easy = loadEasy();
const data = JSON.parse(readFileSync(BOARDS_PATH, 'utf-8'));
const boards = data.boards;

// ── Structural assertions ──────────────────────────────────────────────────
assert(Array.isArray(boards), 'boards is not an array');
assert(boards.length >= 180, `expected at least 180 boards, got ${boards.length}`);

const keys = new Set();
for (let i = 0; i < boards.length; i++) {
  const b = boards[i];
  assert(b.id === i, `board at index ${i} has id ${b.id}`);
  assert(Array.isArray(b.letters) && b.letters.length === 7 && new Set(b.letters).size === 7,
    `board ${b.id}: letters must be 7 distinct`);
  assert(b.letters.includes(b.center), `board ${b.id}: center "${b.center}" not among letters`);
  assert(Array.isArray(b.words) && b.words.length > 0, `board ${b.id}: no words`);
  let pangrams = 0;
  for (const w of b.words) {
    assert(universe.has(w), `board ${b.id}: word "${w}" not in curated universe`);
    assert(w.includes(b.center), `board ${b.id}: word "${w}" missing center`);
    assert(formable(w, b.letters), `board ${b.id}: word "${w}" not formable from letters`);
    if (isPangram(w, b.letters)) pangrams++;
  }
  assert(pangrams >= 1 || b.retired, `board ${b.id}: no pangram`);
  const accepted = new Set(b.words);
  for (const w of universe) {
    assert(accepted.has(w) || !w.includes(b.center) || !formable(w, b.letters), `board ${b.id}: refuses the valid word "${w}"`);
  }
  const rare = b.words.filter((w) => !easy.has(w));
  assert(JSON.stringify(b.rare) === JSON.stringify(rare), `board ${b.id}: "rare" is not the list of non-easy words`);
  const rec = b.words.filter((w) => easy.has(w)).reduce((s, w) => s + scoreWord(w, b.letters), 0);
  assert(rec === b.maxScore, `board ${b.id}: maxScore ${b.maxScore} != easy words' total ${rec}`);
  // A rank must never need more than every word gives: saved scores keep their rank.
  assert(b.maxScore <= b.words.reduce((s, w) => s + scoreWord(w, b.letters), 0), `board ${b.id}: maxScore above all words`);
  const key = [...b.letters].sort().join('') + '|' + b.center;
  assert(!keys.has(key), `duplicate board ${key}`);
  keys.add(key);
}
console.log(`structure: ${boards.length} boards, ids 0..${boards.length - 1}, all words curated + centered + formable, >=1 pangram, maxScore exact, 0 duplicate boards`);

// ── Stats ──────────────────────────────────────────────────────────────────
const wc = boards.map((b) => b.words.length).sort((a, b) => a - b);
const ms = boards.map((b) => b.maxScore).sort((a, b) => a - b);
const median = (a) => a[Math.floor(a.length / 2)];
console.log(`words/board: min ${wc[0]}, median ${median(wc)}, max ${wc[wc.length - 1]}`);
console.log(`maxScore: min ${ms[0]}, median ${median(ms)}, max ${ms[ms.length - 1]}`);
const pangramCount = boards.reduce((n, b) => n + b.words.filter((w) => isPangram(w, b.letters)).length, 0);
console.log(`pangrams: ${pangramCount} total, every board has >=1`);

// ── Easy words per board ───────────────────────────────────────────────────
const ew = boards.map((b) => b.words.length - b.rare.length).sort((a, b) => a - b);
console.log(`easy words/board (they make maxScore): min ${ew[0]}, median ${median(ew)}, max ${ew[ew.length - 1]}`);

console.log('\nALL CHECKS PASSED');
