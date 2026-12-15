// Yodoku Full (the one Google Play purchase in the Android app): who owns it on
// this phone, and which days the app locks. The store is replaced by plain
// answers, so no phone and no network are needed. Prints ALL CHECKS PASSED on success.
import {
  FULL_KEY, FULL_MISSES_KEY, FULL_PRODUCT_ID, FULL_MISS_DAYS, FULL_CHANGE_EVENT,
  hasFull, applyOwnAnswer,
} from '../src/utils/fullCore.ts';
import { isLockedDay } from '../src/utils/plusCore.ts';

let checks = 0;
const assert = (cond, msg) => { checks++; if (!cond) throw new Error('FAIL: ' + msg); };
const eq = (got, want, msg) => assert(JSON.stringify(got) === JSON.stringify(want), `${msg}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

function phone(stored = {}) {
  const map = new Map(Object.entries(stored));
  return {
    map,
    storage: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => void map.set(k, String(v)),
      removeItem: (k) => void map.delete(k),
    },
  };
}

// ------------------------------------------------------------ the fixed names
eq([FULL_KEY, FULL_MISSES_KEY, FULL_PRODUCT_ID, FULL_MISS_DAYS, FULL_CHANGE_EVENT],
  ['yodoku_full', 'yodoku_full_misses', 'yodoku_full', 3, 'yodoku-full-change'], 'names and numbers');

// ------------------------------------------------------------ ownership
{ // a fresh phone
  const p = phone();
  assert(!hasFull(p.storage), 'a fresh phone has Full');
}
{ // owned
  const p = phone();
  eq(applyOwnAnswer(p.storage, 'owned', '2026-12-15'), { full: true, changed: true }, 'first owned');
  assert(hasFull(p.storage) && p.map.get(FULL_KEY) === '1', 'owned is not remembered');
  eq(applyOwnAnswer(p.storage, 'owned', '2026-12-15'), { full: true, changed: false }, 'second owned');
}
{ // unknown never changes anything
  const fresh = phone();
  eq(applyOwnAnswer(fresh.storage, 'unknown', '2026-12-15'), { full: false, changed: false }, 'unknown on a fresh phone');
  eq(fresh.map.size, 0, 'unknown wrote something on a fresh phone');
  const owner = phone({ [FULL_KEY]: '1', [FULL_MISSES_KEY]: JSON.stringify(['2026-12-13', '2026-12-14']) });
  for (const day of ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-20']) {
    eq(applyOwnAnswer(owner.storage, 'unknown', day), { full: true, changed: false }, `unknown on ${day}`);
  }
  eq([owner.map.get(FULL_KEY), owner.map.get(FULL_MISSES_KEY)], ['1', JSON.stringify(['2026-12-13', '2026-12-14'])], 'unknown changed the stored state');
}
{ // notOwned on a phone without Full
  const p = phone();
  eq(applyOwnAnswer(p.storage, 'notOwned', '2026-12-15'), { full: false, changed: false }, 'notOwned without Full');
  assert(!hasFull(p.storage) && !p.map.has(FULL_MISSES_KEY), 'misses kept on a phone without Full');
}
{ // a refund takes 3 different days
  const p = phone();
  applyOwnAnswer(p.storage, 'owned', '2026-12-14');
  eq(applyOwnAnswer(p.storage, 'notOwned', '2026-12-15'), { full: true, changed: false }, 'miss 1');
  eq(applyOwnAnswer(p.storage, 'notOwned', '2026-12-15'), { full: true, changed: false }, 'same day again');
  eq(applyOwnAnswer(p.storage, 'notOwned', '2026-12-16'), { full: true, changed: false }, 'miss 2');
  assert(hasFull(p.storage), 'Full lost after only 2 days');
  eq(applyOwnAnswer(p.storage, 'notOwned', '2026-12-18'), { full: false, changed: true }, 'miss 3');
  assert(!hasFull(p.storage) && !p.map.has(FULL_MISSES_KEY), 'Full kept, or misses not cleared, after 3 days');
}
{ // one owned answer resets the count
  const p = phone();
  applyOwnAnswer(p.storage, 'owned', '2026-12-14');
  applyOwnAnswer(p.storage, 'notOwned', '2026-12-15');
  applyOwnAnswer(p.storage, 'notOwned', '2026-12-16');
  applyOwnAnswer(p.storage, 'owned', '2026-12-17');
  applyOwnAnswer(p.storage, 'notOwned', '2026-12-18');
  eq(applyOwnAnswer(p.storage, 'notOwned', '2026-12-19'), { full: true, changed: false }, 'two new misses after owned');
  assert(hasFull(p.storage), 'owned did not reset the count');
}
{ // broken storage
  for (const bad of ['x', '{"a":1}', '"2026-12-15"', '[1,2,3]', 'null']) {
    const p = phone({ [FULL_KEY]: '1', [FULL_MISSES_KEY]: bad });
    let out;
    try { out = applyOwnAnswer(p.storage, 'notOwned', '2026-12-15'); } catch (e) { assert(false, `threw on ${bad}: ${e}`); }
    eq(out, { full: true, changed: false }, `broken misses ${bad}`);
    eq(JSON.parse(p.map.get(FULL_MISSES_KEY)), ['2026-12-15'], `broken misses ${bad} restart at one day`);
  }
  const throwing = {
    getItem: () => { throw new Error('storage blocked'); },
    setItem: () => { throw new Error('storage blocked'); },
    removeItem: () => { throw new Error('storage blocked'); },
  };
  assert(hasFull(throwing) === false, 'blocked storage reports Full');
}
console.log('ownership (owned, unknown, refund after 3 days, reset, broken storage): ok');

// ------------------------------------------------------------ the lock
const today = '2026-12-15';
const appVisitor = { paid: false, native: true, plus: false, full: false };
assert(isLockedDay('2026-12-07', today, appVisitor), 'app: 8 days back is not locked');
assert(!isLockedDay('2026-12-08', today, appVisitor), 'app: 7 days back is locked');
assert(!isLockedDay('2026-12-15', today, appVisitor), 'app: today is locked');
assert(!isLockedDay('2026-12-07', today, { ...appVisitor, full: true }), 'app: an owner of Full is locked');
assert(isLockedDay('2026-12-07', today, { ...appVisitor, paid: true }), 'app: paid flag changes the app lock');
// the website keeps its rule
assert(!isLockedDay('2026-12-01', today, { paid: false, native: false, plus: false, full: true }), 'web: locked while selling is off');
assert(!isLockedDay('2026-12-01', today, { paid: false, native: false, plus: false, full: false }), 'web: locked while selling is off (no Full)');
assert(isLockedDay('2026-12-01', today, { paid: true, native: false, plus: false, full: false }), 'web: not locked for a visitor');
assert(!isLockedDay('2026-12-01', today, { paid: true, native: false, plus: true, full: false }), 'web: locked for a Yodoku+ buyer');
assert(isLockedDay('2026-12-01', today, { paid: true, native: false, plus: false, full: true }), 'web: Full opened the website');
console.log('lock in the app and on the web: ok');

console.log(`\n${checks} checks`);
console.log('ALL CHECKS PASSED');
