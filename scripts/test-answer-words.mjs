// The answer filter (scripts/data/answer-blocklist.txt): names and junk are
// never an answer, ordinary words always are. Prints ALL CHECKS PASSED.
import { readFileSync } from 'node:fs';
import { loadEasy, EASY_FROM } from './lib/easy-words.mjs';

const assert = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg); };
const list = (path) => readFileSync(path, 'utf8').split(/\s+/).map((w) => w.trim().toLowerCase()).filter(Boolean);
const blocked = new Set(list('scripts/data/answer-blocklist.txt'));

// Ordinary words an older, automatic list of first names used to refuse.
const ORDINARY = `red rose coffee lion mars venus sand sweater summer autumn amber ruby pearl ivory olive ginger
  cherry daisy lily violet iris basil sage robin lark jay hawk wolf bear fox star sky river brook stone rock forest
  heath glen dale cliff grace hope faith joy love art bill mark rob pat sue drew will frank grant chase pierce
  king prince duke earl bishop hunter archer baker mason carter miller names cousins god brie oaks prom major page penny dollar
  jack angel dawn eve holiday cotton silver green brown white black gray long short young sharp strong bush
  wood field ford hill lane park street banks rain snow storm winter may august sunny misty honey
  candy sugar berry apple melody harmony piano viola reed harp dock port bay marina coral sandy shell`.split(/\s+/);
const wrong = ORDINARY.filter((w) => blocked.has(w));
assert(wrong.length === 0, 'ordinary words are refused: ' + wrong.join(', '));
console.log(`ordinary words: ${ORDINARY.length} checked, none refused`);

// Coming Clear the String puzzles never ask for a blocked word.
const FROM = '2026-12-19';
const puzzles = JSON.parse(readFileSync('public/data/lettermix-puzzles.json', 'utf8'));
for (const p of puzzles) {
  if (p.date < FROM) continue;
  const bad = p.solutionWords.filter((w) => blocked.has(w));
  assert(bad.length === 0, `Clear the String ${p.date} ${p.level} asks for ${bad.join(', ')}`);
}
// ... and no day is missing.
const dates = new Set(puzzles.map((p) => p.date));
const sorted = [...dates].sort();
for (let t = Date.parse(sorted[0]); t <= Date.parse(sorted.at(-1)); t += 86400000) {
  const date = new Date(t).toISOString().slice(0, 10);
  assert(dates.has(date), `Clear the String has no puzzle on ${date}`);
}
assert(puzzles.length === dates.size * 3, 'a day has more or fewer than 3 levels');
console.log(`Clear the String: ${sorted[0]} to ${sorted.at(-1)}, no day missing, no blocked answer from ${FROM}`);

// ── Easy answers: from EASY_FROM on, every answer a player must find is a
// common word (scripts/data/answer-easy.txt). Rare words may still be typed.
const easy = loadEasy();
assert(easy.size > 5000, 'the easy word list is missing or too short');
for (const w of ['cray', 'keto', 'folio', 'chai', 'recon', 'rife', 'lewd', 'whiting', 'francs', 'renal', 'spock']) {
  assert(!easy.has(w), `"${w}" must not be an easy answer word`);
}
const hard = [];
for (const p of puzzles) {
  if (p.date < EASY_FROM) continue;
  for (const w of p.solutionWords) if (!easy.has(w)) hard.push(`${p.date} ${p.level} ${w}`);
}
assert(hard.length === 0, `Clear the String asks for ${hard.length} hard words from ${EASY_FROM}, e.g. ${hard.slice(0, 8).join(', ')}`);
console.log(`Clear the String: every answer from ${EASY_FROM} is an easy word`);

// Change by One: every pair that can still be scheduled starts and ends on an easy
// word (validate-cbo.mjs checks that an all-easy shortest ladder exists).
for (const n of [4, 5, 6, 7]) {
  const live = JSON.parse(readFileSync(`public/cbo-pairs-${n}.json`, 'utf8')).filter((x) => !x.retired);
  const bad = live.filter((x) => !easy.has(x.start_word) || !easy.has(x.end_word));
  assert(bad.length === 0, `Change by One ${n} letters: ${bad.length} pairs still to play use a hard word, e.g. ${bad.slice(0, 5).map((x) => `${x.start_word}>${x.end_word}`).join(', ')}`);
}
console.log('Change by One: every pair still to play starts and ends on an easy word');

// 7 Letters: every word is still accepted, but ranks count only the easy words.
// A rare word is a bonus, so the top rank never needs one.
const { boards } = JSON.parse(readFileSync('public/data/seven-boards.json', 'utf8'));
const sevenScore = (w, b) => (w.length === 3 ? 1 : w.length) + (w.length === 7 && new Set(w).size === 7 && [...w].every((c) => b.letters.includes(c)) ? 7 : 0);
for (const b of boards) {
  const rare = b.words.filter((w) => !easy.has(w));
  assert(JSON.stringify(b.rare ?? []) === JSON.stringify(rare), `7 Letters board ${b.id}: "rare" should be ${rare.join(' ') || 'empty'}`);
  const rank = b.words.filter((w) => easy.has(w)).reduce((s, w) => s + sevenScore(w, b), 0);
  assert(b.maxScore === rank, `7 Letters board ${b.id}: maxScore ${b.maxScore}, easy words make ${rank}`);
}
console.log(`7 Letters: ${boards.length} boards rank on easy words only`);

console.log('\nALL CHECKS PASSED');
