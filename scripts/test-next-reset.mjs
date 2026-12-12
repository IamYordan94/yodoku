// Countdown to the next daily puzzles. Prints ALL CHECKS PASSED on success.
import { msUntilNextReset, formatCountdown } from '../src/utils/nextReset.ts';
import { getTodayDateStr } from '../src/utils/dailySeed.ts';

const assert = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg); };

assert(msUntilNextReset(new Date(2026, 9, 5, 23, 0, 0)) === 3600000, '23:00 wrong');
assert(msUntilNextReset(new Date(2026, 9, 5, 12, 0, 0)) === 43200000, '12:00 wrong');
assert(msUntilNextReset(new Date(2026, 9, 5, 23, 59, 59, 999)) === 1, 'last millisecond wrong');
assert(msUntilNextReset(new Date(2026, 9, 5, 0, 0, 0)) === 86400000, 'midnight wrong');
console.log('countdown: ok');

// The countdown and the puzzle date must turn at the same moment, every day of
// the year (clock changes included).
for (let d = 0; d < 366; d++) {
  const noon = new Date(2027, 0, 1 + d, 12);
  const turn = noon.getTime() + msUntilNextReset(noon);
  const before = getTodayDateStr(new Date(turn - 1));
  const after = getTodayDateStr(new Date(turn));
  assert(before === getTodayDateStr(noon) && after !== before, `date does not turn with the countdown on ${before}`);
}
console.log('countdown and puzzle date turn together, 366 days: ok');

assert(formatCountdown(3600000) === '01:00:00', 'format 1h wrong');
assert(formatCountdown(86399000) === '23:59:59', 'format 23:59:59 wrong');
assert(formatCountdown(0) === '00:00:00', 'format 0 wrong');
assert(formatCountdown(61000) === '00:01:01', 'format 61s wrong');
assert(formatCountdown(-5000) === '00:00:00', 'format negative should clamp');
console.log('format: ok');

console.log('\nALL CHECKS PASSED');
