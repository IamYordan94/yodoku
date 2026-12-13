// The promise behind src/data/calendar: written days never change, and a puzzle
// only comes back when every other puzzle has had its turn.
//
//   node scripts/test-calendar.mjs
import { readFileSync } from 'node:fs';
import {
  addDays, dayNumber, extendQuiz, idForDay, isDateStr, playableDate, quizIdsForDay, restingOrder,
} from '../src/utils/calendar.ts';
import { loadContent, schedulable, RAMP, CBO_LENGTHS } from './lib/content.mjs';
import { readCalendars, checkCalendars, extendAll, GAMES } from './plan-calendar.mjs';

const assert = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── dates ──────────────────────────────────────────────────────────────────
assert(dayNumber('2026-12-12', '2026-08-07') === 127, 'dayNumber');
assert(addDays('2026-12-31', 1) === '2027-01-01' && addDays('2027-03-01', -1) === '2027-02-28', 'addDays');
assert(dayNumber('2026-10-26', '2026-10-25') === 1, 'clock change must not skip or repeat a day');
assert(!isDateStr('2026-02-30') && !isDateStr('yesterday') && !isDateStr(null) && isDateStr('2028-02-29'), 'isDateStr');
assert(playableDate('2026-12-01', '2026-08-07', '2026-12-12') === '2026-12-01', 'past day is playable');
assert(playableDate('2027-01-01', '2026-08-07', '2026-12-12') === '2026-12-12', 'a future day must not open early');
assert(playableDate('2020-01-01', '2026-08-07', '2026-12-12') === '2026-12-12', 'before launch falls back to today');
console.log('dates: ok');

// ── the rest rule on a small example ───────────────────────────────────────
assert(same(restingOrder(['a', 'b', 'a'], ['a', 'b', 'c']), ['c', 'b', 'a']), 'unseen first, then longest rested');
assert(['c', 'b', 'a', 'c'].every((id, i) => idForDay(['a', 'b', 'a'], ['a', 'b', 'c'], 3 + i) === id), 'loops evenly');
console.log('rest rule: ok');

// ── the real files ─────────────────────────────────────────────────────────
const content = await loadContent();
const pools = schedulable(content);
const calendars = readCalendars();
const errors = checkCalendars(calendars, content);
assert(errors.length === 0, errors.slice(0, 5).join('\n'));
console.log('files: every written day names a puzzle that exists');

// Look two years ahead from the first day that follows the new rule.
const CUTOVER = '2026-12-19';
const far = extendAll(calendars, pools, addDays(CUTOVER, 730));
for (const game of GAMES) {
  assert(same(far[game].days.slice(0, calendars[game].days.length), calendars[game].days), `${game}: a written day changed`);
}

/** Smallest number of days between two showings, for showings from day `from` on. */
function smallestGap(days, from) {
  const last = new Map();
  let min = Infinity;
  days.forEach((entry, n) => {
    for (const id of [entry].flat()) {
      if (last.has(id) && n >= from) min = Math.min(min, n - last.get(id));
      last.set(id, n);
    }
  });
  return min;
}
// Written days were planned with the puzzles of that moment, so they only have to
// keep a fair distance. The full round is promised for the days after them.
// (Demanding it for written days too would fail every time puzzles are added.)
const written = (game) => calendars[game].days.length;
for (const game of ['orderle', 'fermi', 'seven', 'quiz', 'wordpool']) {
  const gap = smallestGap(calendars[game].days, dayNumber(CUTOVER, calendars[game].start));
  assert(gap >= 28, `${game}: a written day brings a puzzle back after ${gap} days`);
}
const share = (count) => content.quiz.filter((q) => q.difficulty === count).length / RAMP.filter((d) => d === count).length;
const expected = {
  orderle: pools.orderle.length,
  fermi: pools.fermi.length,
  seven: pools.seven.length,
  // 24 questions may be skipped ahead to keep categories varied (REST_WINDOW).
  quiz: Math.floor(Math.min(share(1), share(2), share(3))) - 24,
};
for (const [game, want] of Object.entries(expected)) {
  const gap = smallestGap(far[game].days, written(game));
  assert(gap >= want, `${game}: a puzzle returns after ${gap} days, expected at least ${want}`);
  console.log(`${game}: nothing returns within ${gap} days`);
}
// Word Pool and Change by One had random days before the cutover, so the first
// round is shorter than the full list. After it the gap must be the full list.
const settled = (days, n) => { const last = new Map(); let min = Infinity; days.forEach((id, i) => { if (last.has(id) && i >= days.length - 730 + n) min = Math.min(min, i - last.get(id)); last.set(id, i); }); return min; };
const wp = smallestGap(far.wordpool.days, written('wordpool'));
assert(wp >= 28, `wordpool: returns after ${wp} days`);
assert(settled(far.wordpool.days, pools.wordpool.length) === pools.wordpool.length, 'wordpool: must settle at one full round');
console.log(`wordpool: nothing returns within ${wp} days, then every ${pools.wordpool.length}`);
CBO_LENGTHS.forEach((len, i) => {
  const track = far.cbo.days.map((d) => d[i]);
  const gap = smallestGap(track, written('cbo'));
  assert(gap >= 250, `cbo ${len} letters: returns after ${gap} days`);
  console.log(`cbo ${len} letters: nothing returns within ${gap} days`);
});

// ── new puzzles never move a written day, and start right after ────────────
const last = calendars.orderle.days.length;
const bigger = [...pools.orderle, 'NEW 1', 'NEW 2'];
assert(Array.from({ length: last }, (_, n) => idForDay(calendars.orderle.days, bigger, n)).every((id, n) => id === calendars.orderle.days[n]), 'adding changed a written day');
// Every puzzle that has never been played comes first, in the order of the list
// (so puzzles added earlier and not played yet still go before 'NEW 1').
const fresh = bigger.filter((id) => !calendars.orderle.days.includes(id));
assert(fresh.slice(-2).join() === 'NEW 1,NEW 2' && fresh.every((id, i) => idForDay(calendars.orderle.days, bigger, last + i) === id), 'new puzzles should play first');
console.log('adding puzzles: written days stay, new ones play next');

// ── the app works out later days exactly like the planner does ─────────────
for (const ahead of [0, 1, 40, 200]) {
  const n = calendars.quiz.days.length + ahead;
  assert(same(quizIdsForDay(calendars.quiz.days, pools.quiz, RAMP, n), far.quiz.days[n]), `quiz day +${ahead} differs between app and planner`);
}
const step = extendQuiz(extendQuiz(calendars.quiz.days, pools.quiz, RAMP, calendars.quiz.days.length + 7), pools.quiz, RAMP, calendars.quiz.days.length + 60);
assert(same(step, far.quiz.days.slice(0, step.length)), 'planning weekly must equal planning once');
for (const ids of far.quiz.days) assert(new Set(ids).size === 10, 'quiz day with a duplicate question');
const catOf = new Map(content.quiz.map((q) => [q.id, q.category]));
const variety = far.quiz.days.slice(-730).map((ids) => new Set(ids.map((id) => catOf.get(id))).size);
console.log(`quiz: ${Math.min(...variety)} to ${Math.max(...variety)} categories a day, average ${(variety.reduce((a, b) => a + b, 0) / variety.length).toFixed(1)}`);
assert(Math.min(...variety) >= 6, 'a quiz day has too few categories');

// The pages must not go back to picking puzzles by themselves.
for (const f of ['OrderlePage', 'OrderleHome', 'OrderleCalendar', 'FermiPage', 'FermiHome', 'FermiCalendar', 'SevenLettersHome', 'SevenLettersPage', 'WordPoolPage', 'WordPoolHome', 'WordPoolPreviousGames']) {
  const src = readFileSync(`src/pages/${f}.tsx`, 'utf8');
  assert(!/% ?[A-Z_]*BANK|getDailyPuzzleIndex|NUM_BOARDS/.test(src), `${f} picks its own puzzle instead of using the calendar`);
}
console.log('\nALL CHECKS PASSED');
