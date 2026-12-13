// test-supply.mjs — "new puzzles come with the next update" (Android app).
//
// The app carries its own copy of the puzzles. These checks cover the dates the
// build stores for it (scripts/sustain/runway.mjs) and the rule that turns a
// date into the notice (src/utils/supply.ts). Imports the real source.
// Run: node scripts/test-supply.mjs
import { readFileSync } from 'node:fs';
import { SUPPLY_GAMES, builtSupply, supplyEnded, gamesWithoutNew, gameNames } from '../src/utils/supply.ts';
import { addDays } from '../src/utils/calendar.ts';
import { measure, repeats } from './sustain/runway.mjs';

let checks = 0;
function ok(cond, msg) {
  checks++;
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
}

// ── 1. The rule: the notice starts the day AFTER the last new puzzle ────────
ok(!supplyEnded('2027-01-14', '2027-01-13'), 'a day before the last new puzzle: no notice');
ok(!supplyEnded('2027-01-14', '2027-01-14'), 'the day of the last new puzzle: no notice');
ok(supplyEnded('2027-01-14', '2027-01-15'), 'the day after the last new puzzle: notice');
ok(supplyEnded('2026-12-31', '2027-01-01'), 'the rule works across a new year');
ok(!supplyEnded(undefined, '2027-01-15'), 'no date stored: no notice');
ok(!supplyEnded('soon', '2027-01-15') && !supplyEnded('2027-01-14', ''), 'a broken date: no notice');

// ── 2. Which games, and how they are named ──────────────────────────────────
const supply = { quiz: '2027-01-14', seven: '2027-02-15', wordpool: '2027-02-28', lettermix: '2028-10-05' };
ok(gamesWithoutNew(supply, '2027-01-14').length === 0, 'nothing has ended on 14 January');
ok(gamesWithoutNew(supply, '2027-01-15').join() === 'quiz', 'only Quiz Master on 15 January');
ok(gamesWithoutNew(supply, '2027-03-01').join() === 'wordpool,quiz,seven', 'three games in March, in home page order');
ok(gamesWithoutNew({}, '2030-01-01').length === 0, 'no dates at all: no notice');
ok(gameNames([]) === '' && gameNames(['quiz']) === 'Quiz Master', 'no game and one game');
ok(gameNames(['quiz', 'wordpool']) === 'Word Pool and Quiz Master', 'two games');
ok(gameNames(['seven', 'quiz', 'wordpool']) === 'Word Pool, Quiz Master and 7 Letters', 'three games');
ok(Object.keys(builtSupply()).length === 0, 'outside a build there are no dates, so the website and the tests show nothing');

// ── 3. The last new day of a calendar ───────────────────────────────────────
ok(repeats(['a', 'b', 'a', 'c', 'c'], 0, 5).lastFresh === 3, 'last new puzzle is on day 3');
ok(repeats(['a', 'b', 'a', 'c', 'c'], 4, 5).lastFresh === 3, 'days before `from` count too');
ok(repeats([['a', 'b'], ['c', 'd'], ['e', 'a'], ['a', 'b']], 0, 4).lastFresh === 1, 'a day with one old puzzle is not a new day');
ok(repeats([], 0, 0).lastFresh === -1, 'an empty calendar has no new day');

// ── 4. The dates the build stores, from the real puzzles ────────────────────
const today = new Date().toISOString().slice(0, 10);
const games = await measure(today);
ok(games.length === SUPPLY_GAMES.length && SUPPLY_GAMES.every((g) => games.some((x) => x.key === g.key)), 'the report and the app name the same seven games');
for (const g of games) {
  ok(/^\d{4}-\d{2}-\d{2}$/.test(g.freshUntil), `${g.key}: freshUntil is a date`);
  // `fresh` new days lie after today, so the last one is at least that many days away.
  ok(g.fresh === 0 || g.freshUntil >= addDays(today, g.fresh), `${g.key}: ${g.fresh} new days left, so the last one cannot be before ${addDays(today, g.fresh)}`);
  ok(g.fresh > 0 || g.freshUntil <= today, `${g.key}: no new days left, so the last one is not in the future`);
}

// ── 5. The build hands exactly these dates to the site ──────────────────────
const config = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
ok(config.includes("'./scripts/sustain/runway.mjs'") && config.includes('__FRESH_UNTIL__: JSON.stringify(freshUntil())'), 'vite.config.ts stores the dates of runway.mjs');

console.log(`supply ok: ${checks} checks`);
