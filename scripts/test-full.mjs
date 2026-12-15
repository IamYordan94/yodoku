// Yodoku Full (the one Google Play purchase in the Android app): who owns it on
// this phone, and which days the app locks. The store is replaced by plain
// answers, so no phone and no network are needed. Prints ALL CHECKS PASSED on success.
import {
  FULL_KEY, FULL_MISSES_KEY, FULL_PRODUCT_ID, FULL_MISS_DAYS, FULL_CHANGE_EVENT,
  hasFull, applyOwnAnswer,
} from '../src/utils/fullCore.ts';
import { isLockedDay } from '../src/utils/plusCore.ts';
import { createFullService } from '../src/utils/full/fullServiceCore.ts';
import { ownedFromPlayPurchases, PLAY_PURCHASED, PLAY_PENDING } from '../src/utils/full/playPurchases.ts';
import { TEST_PUBLISHER, isTestId, appIdIn, adUnitIn, adIdsVerdict } from './admob-ids.mjs';
import {
  AD_LOG_KEY, AD_MIN_GAP_MS, AD_MAX_PER_DAY,
  readAdLog, noteBreak, mayShowAd, noteShown, writeAdLog,
} from '../src/utils/adRules.ts';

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

// ------------------------------------------------------------ Google Play's answer
// The 'setPurchases' event of capacitor-plugin-cdv-purchase: { purchases: [...] },
// each purchase with productIds (a list) and getPurchaseState (Play's number:
// 1 purchased, 2 pending). See PurchasePlugin.java purchaseToJson().
{
  eq([PLAY_PURCHASED, PLAY_PENDING], [1, 2], 'Play purchase states');
  const buy = (ids, state, token = 't1') => ({ productIds: ids, getPurchaseState: state, purchaseToken: token, acknowledged: true });
  const ask = (data) => ownedFromPlayPurchases(data, FULL_PRODUCT_ID);
  eq(ask({ purchases: [buy([FULL_PRODUCT_ID], 1)] }), 'owned', 'Full present and purchased');
  eq(ask({ purchases: [buy(['other_thing'], 1, 't0'), buy([FULL_PRODUCT_ID], 1)] }), 'owned', 'Full present after another purchase');
  eq(ask({ purchases: [buy(['bundle_a', FULL_PRODUCT_ID], 1)] }), 'owned', 'Full inside a multi-product purchase');
  eq(ask({ purchases: [buy([FULL_PRODUCT_ID], 2)] }), 'notOwned', 'Full present but pending');
  eq(ask({ purchases: [] }), 'notOwned', 'Full absent (empty list)');
  eq(ask({ purchases: [buy(['other_thing'], 1)] }), 'notOwned', 'another product only');
  eq(ask({ purchases: [buy(['other_thing'], 2)] }), 'notOwned', 'another product only, pending');
  // An owned answer wins over a malformed neighbour: Full is plainly there.
  eq(ask({ purchases: [null, buy([FULL_PRODUCT_ID], 1)] }), 'owned', 'malformed entry next to an owned Full');
  // Anything unreadable is 'unknown', never 'notOwned'.
  const malformed = [
    undefined, null, 'x', 7, [], {}, { purchases: null }, { purchases: 'x' }, { purchases: {} },
    { purchases: [null] }, { purchases: ['yodoku_full'] },
    { purchases: [{ productIds: FULL_PRODUCT_ID, getPurchaseState: 1 }] },
    { purchases: [{ getPurchaseState: 1 }] },
    { purchases: [{ productIds: [FULL_PRODUCT_ID] }] },
    { purchases: [{ productIds: [FULL_PRODUCT_ID], getPurchaseState: '1' }] },
    { purchases: [{ productIds: [FULL_PRODUCT_ID], getPurchaseState: 0 }] }, // Play's UNSPECIFIED_STATE
    { purchases: [buy(['other_thing'], 1), { productIds: null, getPurchaseState: 1 }] },
  ];
  for (const data of malformed) eq(ask(data), 'unknown', `malformed ${JSON.stringify(data)}`);
  console.log('Google Play answer (owned, pending, absent, other product, malformed): ok');
}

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

// ------------------------------------------------------------ the Full service
// A hand-written store stands in for Google Play. Each answer can be changed
// between calls; 'reject' makes init throw (offline).
function fakeStore(answers = {}) {
  const calls = { init: 0, owned: 0, buy: 0 };
  const store = {
    calls,
    init: answers.init ?? true,
    price: 'price' in answers ? answers.price : '€2.99',
    owned: answers.owned ?? 'notOwned',
    buy: answers.buy ?? 'bought',
  };
  const port = {
    async init(id) {
      calls.init++;
      eq(id, FULL_PRODUCT_ID, 'init product id');
      if (store.init === 'reject') throw new Error('offline');
      return store.init;
    },
    price: (id) => (id === FULL_PRODUCT_ID ? store.price : null),
    async owned(id) { calls.owned++; eq(id, FULL_PRODUCT_ID, 'owned product id'); return store.owned; },
    async buy(id) {
      calls.buy++;
      eq(id, FULL_PRODUCT_ID, 'buy product id');
      if (store.buy === 'throw') throw new Error('store crashed');
      return store.buy;
    },
  };
  return { store, port };
}

function fullApp(port, stored = {}) {
  const p = phone(stored);
  let emits = 0;
  const svc = createFullService({ port, storage: p.storage, today: () => '2026-12-15', emit: () => { emits++; } });
  return { svc, ...p, emits: () => emits };
}

{ // offline start keeps Full
  const { store, port } = fakeStore({ init: 'reject' });
  const app = fullApp(port, { [FULL_KEY]: '1' });
  await app.svc.start();
  assert(hasFull(app.storage), 'offline start: Full lost');
  eq(app.emits(), 0, 'offline start: emits');
  eq(store.calls.owned, 0, 'offline start: asked the store who owns Full');
  // start() twice is one start
  const again = fakeStore();
  const twice = fullApp(again.port);
  assert(twice.svc.start() === twice.svc.start(), 'start twice: two different promises');
  await twice.svc.start();
  eq([again.store.calls.init, again.store.calls.owned], [1, 1], 'start twice: init and owned calls');
  // the store comes back later: buying tries to connect again
  store.init = true;
  eq(await app.svc.buy(), 'bought', 'offline start, later buy');
  assert(hasFull(app.storage), 'later buy: Full lost');
}
{ // missing product: no price, so nothing to buy
  const { store, port } = fakeStore({ price: null });
  const app = fullApp(port);
  eq(await app.svc.buy(), 'unavailable', 'missing product: buy');
  eq(store.calls.buy, 0, 'missing product: the store was asked to sell');
  eq(app.svc.price(), null, 'missing product: price');
  assert(!hasFull(app.storage), 'missing product: Full on');
}
{ // bought
  const { store, port } = fakeStore({ buy: 'bought' });
  const app = fullApp(port);
  await app.svc.start();
  eq(app.svc.price(), '€2.99', 'bought: price');
  eq(app.emits(), 1, 'bought: one emit when the price first arrived');
  eq(await app.svc.buy(), 'bought', 'bought: buy');
  eq(store.calls.buy, 1, 'bought: store.buy calls');
  assert(hasFull(app.storage) && app.map.get(FULL_KEY) === '1', 'bought: Full off');
  eq(app.emits(), 2, 'bought: emits after buying');
}
{ // a double tap opens one payment sheet
  const { store, port } = fakeStore({ buy: 'bought' });
  const app = fullApp(port);
  const [first, second] = await Promise.all([app.svc.buy(), app.svc.buy()]);
  eq([first, second, store.calls.buy], ['bought', 'bought', 1], 'double tap: results and store.buy calls');
  store.buy = 'cancelled';
  eq(await app.svc.buy(), 'cancelled', 'a later tap opens a new sheet');
}
{ // pending: Full waits for Google Play; the next start finds it owned
  const { store, port } = fakeStore({ buy: 'pending' });
  const app = fullApp(port);
  eq(await app.svc.buy(), 'pending', 'pending: buy');
  assert(!hasFull(app.storage), 'pending: Full on before Google Play confirmed');
  store.owned = 'owned'; // Google Play confirmed the payment
  let emits = 0;
  const nextLaunch = createFullService({ port, storage: app.storage, today: () => '2026-12-16', emit: () => { emits++; } });
  await nextLaunch.start();
  assert(hasFull(app.storage), 'pending: the next start did not switch Full on');
  assert(emits >= 1, 'pending: the next start did not emit');
}
{ // cancelled, and a store that throws
  const { store, port } = fakeStore({ buy: 'cancelled' });
  const app = fullApp(port);
  eq(await app.svc.buy(), 'cancelled', 'cancelled: buy');
  assert(!hasFull(app.storage), 'cancelled: Full on');
  store.buy = 'throw';
  eq(await app.svc.buy(), 'failed', 'store throws: buy');
  assert(!hasFull(app.storage), 'store throws: Full on');
}
{ // restore on a phone without Full
  const { port } = fakeStore({ owned: 'notOwned' });
  const app = fullApp(port);
  eq(await app.svc.restore(), 'notOwned', 'restore: answer');
  assert(!hasFull(app.storage) && !app.map.has(FULL_MISSES_KEY), 'restore: Full on, or a miss counted');
}
{ // restore finds an earlier purchase
  const { port } = fakeStore({ owned: 'owned' });
  const app = fullApp(port);
  eq(await app.svc.restore(), 'owned', 'restore owned: answer');
  assert(hasFull(app.storage), 'restore owned: Full off');
}
{ // (a) the store approves a purchase during the session (a pending payment went through)
  const { store, port } = fakeStore({ buy: 'pending' });
  let approve = null;
  port.onOwned = (id, listener) => { eq(id, FULL_PRODUCT_ID, 'onOwned product id'); approve = listener; };
  const app = fullApp(port);
  eq(await app.svc.buy(), 'pending', 'approval: buy');
  assert(!hasFull(app.storage) && typeof approve === 'function', 'approval: Full on too early, or no listener');
  const before = app.emits();
  approve();
  assert(hasFull(app.storage), 'approval: Full still off after the store approved it');
  eq(app.emits(), before + 1, 'approval: emits');
  approve(); // the store repeats itself
  eq(app.emits(), before + 1, 'approval again: emitted twice');
  eq(store.calls.buy, 1, 'approval: store.buy calls');
}
{ // (b) back in the app after paying cash: the re-check finds it owned
  const { store, port } = fakeStore({ buy: 'pending' });
  const app = fullApp(port);
  eq(await app.svc.buy(), 'pending', 'resume: buy');
  store.owned = 'owned';
  const before = app.emits();
  const first = app.svc.recheck();
  assert(first === app.svc.recheck(), 'resume: a second re-check in flight is a new one');
  await first;
  assert(hasFull(app.storage), 'resume: Full off after the store said owned');
  eq(app.emits(), before + 1, 'resume: emits');
  eq([store.calls.init, store.calls.owned], [1, 2], 'resume: re-ran the start, or asked twice');
}
{ // (c) a re-check with no answer changes nothing
  for (const stored of [{}, { [FULL_KEY]: '1', [FULL_MISSES_KEY]: JSON.stringify(['2026-12-14']) }]) {
    const { store, port } = fakeStore({ owned: 'unknown' });
    const app = fullApp(port, stored);
    await app.svc.start();
    const snapshot = JSON.stringify([...app.map]);
    const before = app.emits();
    await app.svc.recheck();
    eq(JSON.stringify([...app.map]), snapshot, `unknown re-check changed storage (${snapshot})`);
    eq(app.emits(), before, 'unknown re-check emitted');
    eq(store.calls.owned, 2, 'unknown re-check: owned calls');
  }
  await fullApp(null).svc.recheck(); // website: nothing to ask
}
{ // website: no store at all
  const app = fullApp(null);
  await app.svc.start();
  eq(await app.svc.buy(), 'unavailable', 'website: buy');
  eq(await app.svc.restore(), 'unknown', 'website: restore');
  eq(app.svc.price(), null, 'website: price');
  eq([app.map.size, app.emits()], [0, 0], 'website: wrote or emitted something');
}
console.log('service (offline, missing product, bought, pending, cancelled, restore, approval, resume, website): ok');

// ------------------------------------------------------------ ad timing rules
{
  eq([AD_LOG_KEY, AD_MIN_GAP_MS, AD_MAX_PER_DAY], ['yodoku_ad_log', 180000, 4], 'ad names and numbers');
  const T = 1_800_000_000_000;
  const D = '2026-12-15';
  const second = noteBreak(noteBreak(null, D), D);
  assert(!mayShowAd(noteBreak(null, D), T, false), 'ad on the first break of the day');
  assert(mayShowAd(second, T, false), 'no ad on the second break');
  assert(!mayShowAd(second, T, true), 'ad shown to a Full owner');
  const shown = noteShown(second, T);
  eq([shown.shown, shown.lastShownAt, shown.breaks], [1, T, 2], 'noteShown');
  assert(!mayShowAd(shown, T + 179_999, false), 'ad inside the 3-minute gap');
  assert(mayShowAd(shown, T + 180_000, false), 'no ad right after the gap');
  let four = second;
  for (let i = 0; i < AD_MAX_PER_DAY; i++) four = noteShown(four, T + i);
  assert(!mayShowAd(four, T + 10 * 3_600_000, false), 'fifth ad in a day');
  const old = { day: D, breaks: 9, shown: 4, lastShownAt: T };
  eq(noteBreak(old, '2026-12-16'), { day: '2026-12-16', breaks: 1, shown: 0, lastShownAt: 0 }, 'new day reset');
  assert(!mayShowAd(noteBreak(old, '2026-12-16'), T + 86_400_000, false), 'ad on the first break of a new day');
  assert(mayShowAd({ day: D, breaks: 2, shown: 1, lastShownAt: T + 10_000 }, T, false), 'clock back blocked an ad');
  const p = phone({ [AD_LOG_KEY]: '{' });
  eq(readAdLog(p.storage), null, 'bad JSON');
  eq(readAdLog(phone().storage), null, 'empty storage');
  writeAdLog(p.storage, shown);
  eq(readAdLog(p.storage), shown, 'write then read');
  writeAdLog({ getItem: () => null, setItem() { throw new Error('full'); }, removeItem() {} }, shown); // must not throw
  console.log('ad timing rules: ok');
}

// ------------------------------------------------------------ the ad ids in a release build
// scripts/check-android-build.mjs reads the app id in the bundle's manifest and
// the ad unit id in its scripts; these are the rules it applies.
{
  const TEST_APP = 'ca-app-pub-3940256099942544~3347511713';
  const TEST_UNIT = 'ca-app-pub-3940256099942544/1033173712';
  const REAL_APP = 'ca-app-pub-1234567890123456~1234567890';
  const REAL_UNIT = 'ca-app-pub-1234567890123456/9876543210';
  eq(TEST_PUBLISHER, 'ca-app-pub-3940256099942544', 'Google test publisher');
  assert(isTestId(TEST_APP) && isTestId(TEST_UNIT) && !isTestId(REAL_APP) && !isTestId(REAL_UNIT), 'isTestId');
  // An .aab's manifest (protobuf) keeps the id as plain bytes; an .apk's binary manifest as UTF-16.
  eq(appIdIn(Buffer.concat([Buffer.from([0x0a, 0x26]), Buffer.from(REAL_APP, 'latin1'), Buffer.from([0x12, 0x00])])), REAL_APP, 'app id in protobuf bytes');
  eq(appIdIn(Buffer.concat([Buffer.from([0x26, 0x00]), Buffer.from(TEST_APP, 'utf16le'), Buffer.from([0x00, 0x00])])), TEST_APP, 'app id in UTF-16 bytes');
  eq(appIdIn(Buffer.concat([Buffer.from([0x07]), Buffer.from(REAL_APP, 'utf16le')])), REAL_APP, 'app id in UTF-16 bytes at an odd offset');
  eq(appIdIn(Buffer.from('<manifest/>')), null, 'no app id');
  // The scripts always hold Google's test unit (the test build uses it); a real one wins.
  eq(adUnitIn([`const T="${TEST_UNIT}";`, 'nothing here']), TEST_UNIT, 'only the test unit');
  eq(adUnitIn([`const T="${TEST_UNIT}";`, `env={VITE_ADMOB_INTERSTITIAL_ID:"${REAL_UNIT}"}`]), REAL_UNIT, 'a real unit next to the test one');
  eq(adUnitIn(['nothing']), null, 'no unit');
  // The verdicts.
  eq(adIdsVerdict({ appId: REAL_APP, unitId: REAL_UNIT, testAds: false }), {}, 'both real passes');
  eq(adIdsVerdict({ appId: REAL_APP, unitId: REAL_UNIT, testAds: true }), {}, 'both real passes with TEST_ADS=1');
  for (const testAds of [false, true]) {
    const a = adIdsVerdict({ appId: TEST_APP, unitId: REAL_UNIT, testAds });
    assert(/app id is Google's test id/.test(a.problem || '') && /ADMOB_APP_ID/.test(a.problem), `real unit, test app (TEST_ADS ${testAds}) must fail: ${JSON.stringify(a)}`);
    const b = adIdsVerdict({ appId: REAL_APP, unitId: TEST_UNIT, testAds });
    assert(/ad unit id is Google's test id/.test(b.problem || '') && /VITE_ADMOB_INTERSTITIAL_ID/.test(b.problem), `real app, test unit (TEST_ADS ${testAds}) must fail: ${JSON.stringify(b)}`);
  }
  const both = adIdsVerdict({ appId: TEST_APP, unitId: TEST_UNIT, testAds: false });
  assert(/both AdMob ids are Google's test ids/.test(both.problem || '') && /TEST_ADS=1/.test(both.problem) && !both.warning, `both test ids must fail: ${JSON.stringify(both)}`);
  const allowed = adIdsVerdict({ appId: TEST_APP, unitId: TEST_UNIT, testAds: true });
  assert(!allowed.problem && /^WARNING/.test(allowed.warning || '') && /test ads/i.test(allowed.warning), `TEST_ADS=1 must only warn: ${JSON.stringify(allowed)}`);
  assert(/no AdMob app id/.test(adIdsVerdict({ appId: null, unitId: REAL_UNIT, testAds: true }).problem || ''), 'missing app id must fail');
  assert(/no AdMob ad unit id/.test(adIdsVerdict({ appId: REAL_APP, unitId: null, testAds: true }).problem || ''), 'missing unit id must fail');
  console.log('release ad ids (test, real, mixed, TEST_ADS=1): ok');
}

console.log(`\n${checks} checks`);
console.log('ALL CHECKS PASSED');
