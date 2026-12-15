// test-play-log.mjs — the streak and the statistics are counted correctly.
//
//   node scripts/test-play-log.mjs
//
// Runs the real counting code (src/utils/playLogCore.ts).

import {
  addPlayed, bestStreak, currentStreak, dayBefore, lastDays, playTotals, readPlayLog, GAME_IDS,
} from '../src/utils/playLogCore.ts';

let checks = 0;
function ok(cond, msg) {
  checks++;
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exitCode = 1;
  }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// days
ok(dayBefore('2026-12-13') === '2026-12-12', 'the day before');
ok(dayBefore('2027-01-01') === '2026-12-31', 'the day before New Year');
ok(dayBefore('2028-03-01') === '2028-02-29', 'the day before 1 March in a leap year');

// reading what was stored
ok(same(readPlayLog(null), {}), 'nothing stored: empty');
ok(same(readPlayLog('not json'), {}), 'unreadable: empty');
ok(same(readPlayLog('[1,2]'), {}), 'a list instead of days: empty');
ok(same(readPlayLog('{"2026-12-13":["quiz","made-up"],"someday":["quiz"],"2026-12-12":"quiz","2026-12-11":[]}'),
  { '2026-12-13': ['quiz'] }), 'unknown games, wrong days, wrong shapes and empty days are left out');

// adding
let log = {};
log = addPlayed(log, '2026-12-13', ['quiz']);
ok(same(log, { '2026-12-13': ['quiz'] }), 'first game of a day');
ok(addPlayed(log, '2026-12-13', ['quiz']) === null, 'the same game again changes nothing');
ok(addPlayed(log, '2026-12-13', []) === null, 'no game changes nothing');
ok(addPlayed(log, 'yesterday', ['quiz']) === null, 'a wrong day changes nothing');
log = addPlayed(log, '2026-12-13', ['seven', 'lettermix']);
ok(same(log['2026-12-13'], ['lettermix', 'quiz', 'seven']), 'games are kept in the home screen order, each once');
ok(same(addPlayed({}, '2026-12-13', ['nonsense']), null), 'an unknown game is not written');

// old days fall off the end, new ones stay
let long = {};
for (let i = 0, day = '2026-12-13'; i < 820; i++, day = dayBefore(day)) long[day] = ['quiz'];
long = addPlayed(long, '2026-12-14', ['quiz']);
ok(Object.keys(long).length === 800, 'the log keeps 800 days');
ok(long['2026-12-14'] && long['2026-12-13'], 'the newest days are kept');

// current streak
const run = { '2026-12-10': ['quiz'], '2026-12-11': ['seven'], '2026-12-12': ['quiz'], '2026-12-13': ['fermi'] };
ok(currentStreak({}, '2026-12-13') === 0, 'no play: streak 0');
ok(currentStreak(run, '2026-12-13') === 4, 'four days in a row, today played');
ok(currentStreak(run, '2026-12-14') === 4, 'today not played yet: the streak still stands');
ok(currentStreak(run, '2026-12-15') === 0, 'a whole day missed: the streak is over');
ok(currentStreak({ '2026-12-09': ['quiz'], '2026-12-11': ['quiz'] }, '2026-12-11') === 1, 'a gap ends the count');
ok(currentStreak({ '2026-12-31': ['quiz'], '2027-01-01': ['quiz'] }, '2027-01-01') === 2, 'a streak across New Year');

// best streak
ok(bestStreak({}) === 0, 'no play: best 0');
ok(bestStreak(run) === 4, 'best of one run');
ok(bestStreak({ ...run, '2026-12-01': ['quiz'], '2026-12-02': ['quiz'], '2026-12-20': ['quiz'] }) === 4, 'the longest run wins');
ok(bestStreak({ '2026-11-30': ['quiz'], '2026-12-01': ['quiz'] }) === 2, 'a run across the end of a month');

// totals
const all = [...GAME_IDS];
const t = playTotals({ '2026-12-12': all, '2026-12-13': ['quiz', 'seven'] });
ok(t.days === 2 && t.games === 9 && t.fullDays === 1, 'days, games and full days');
ok(t.since === '2026-12-12', 'counted since the first day');
ok(t.perGame.quiz === 2 && t.perGame.seven === 2 && t.perGame.fermi === 1, 'days per game');
const none = playTotals({});
ok(none.days === 0 && none.games === 0 && none.since === '' && none.perGame.quiz === 0, 'empty totals');

// the last days, for the picture of four weeks
const four = lastDays(run, '2026-12-13', 28);
ok(four.length === 28, '28 days');
ok(four[27].date === '2026-12-13' && four[27].played === 1, 'today is last');
ok(four[0].date === '2026-11-16' && four[0].played === 0, 'the first of the 28 days');
ok(lastDays({ '2026-12-13': all }, '2026-12-13', 1)[0].played === 7, 'a full day counts seven');

if (process.exitCode) console.log('play log: SOME CHECKS FAILED');
else console.log(`play log ok: ${checks} checks`);
