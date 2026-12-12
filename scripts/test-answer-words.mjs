// The answer filter (scripts/data/answer-blocklist.txt): names and junk are
// never an answer, ordinary words always are. Prints ALL CHECKS PASSED.
import { readFileSync } from 'node:fs';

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

console.log('\nALL CHECKS PASSED');
