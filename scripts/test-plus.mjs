// Yodoku+ (the paid library): the lock rule, the buyer's pass on a device, and
// the server check against Stripe. Stripe itself is replaced by a stand-in, so
// no payment and no network are needed. Prints ALL CHECKS PASSED on success.
import { readFileSync } from 'node:fs';
import {
  PLUS_KEY, PASS_KEY, PASS_CHECKED_KEY, PASS_RECHECK_MS, FREE_ARCHIVE_DAYS,
  isPassId, extractPass, passFromAddress, passLink, daysBetween, isLockedDay,
  activatePass, refreshPass, hasPlus, sellingOn,
} from '../src/utils/plusCore.ts';
import { answerFromSession, checkPass } from '../lib/passCheck.js';
import { GET, POST } from '../api/pass.js';

let checks = 0;
const assert = (cond, msg) => { checks++; if (!cond) throw new Error('FAIL: ' + msg); };
const eq = (got, want, msg) => assert(JSON.stringify(got) === JSON.stringify(want), `${msg}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

const GOOD = 'cs_test_a1B2c3D4e5F6g7H8i9J0kLmNoPqRsTuVwXyZ';
const OTHER = 'cs_live_ZyXwVuTsRqPoNmLk0J9i8H7g6F5e4D3c2B1a';

// ---------------------------------------------------------------- 1. the pass
assert(isPassId(GOOD) && isPassId(OTHER), 'a real-looking pass is refused');
for (const bad of ['', 'cs_test_short', 'pi_live_a1B2c3D4e5F6g7H8i9J0', GOOD + ' ', GOOD + '?x=1', 'cs_prod_a1B2c3D4e5F6g7H8', null, undefined, 42]) {
  assert(!isPassId(bad), `a wrong pass is accepted: ${bad}`);
}
eq(extractPass(GOOD), GOOD, 'bare pass');
eq(extractPass(`https://www.yodoku.app/plus#pass=${GOOD}`), GOOD, 'pass inside a personal link');
eq(extractPass(`here it is:  https://www.yodoku.app/plus?pass=${GOOD}&x=1 thanks`), GOOD, 'pass inside pasted text');
eq(extractPass('https://www.yodoku.app/plus'), null, 'no pass in a plain link');
eq(extractPass(''), null, 'empty text');
eq(passFromAddress(`?pass=${GOOD}`, ''), GOOD, 'pass from ?pass= (the way back from Stripe)');
eq(passFromAddress('', `#pass=${GOOD}`), GOOD, 'pass from #pass= (a personal link)');
eq(passFromAddress('?pass=nonsense', ''), null, 'nonsense in ?pass=');
eq(passFromAddress('', '#have'), null, 'the #have anchor is not a pass');
eq(passFromAddress(`?pass=${GOOD}`, `#pass=${OTHER}`), GOOD, 'the address from Stripe wins');
const link = passLink(GOOD, 'https://www.yodoku.app');
eq(link, `https://www.yodoku.app/plus#pass=${GOOD}`, 'personal link');
eq(passFromAddress(new URL(link).search, new URL(link).hash), GOOD, 'a personal link opens the same pass');
eq(new URL(link).search, '', 'the personal link keeps the pass out of the part sent to servers');
console.log('pass format and personal link: ok');

// ---------------------------------------------------------- 2. the 7-day rule
eq(daysBetween('2026-12-13', '2026-12-13'), 0, 'same day');
eq(daysBetween('2026-12-12', '2026-12-13'), 1, 'yesterday');
eq(daysBetween('2026-11-30', '2026-12-01'), 1, 'across a month');
eq(daysBetween('2025-12-31', '2026-01-01'), 1, 'across a year');
eq(daysBetween('2026-03-28', '2026-03-30'), 2, 'across a clock change');
eq(daysBetween('2026-12-14', '2026-12-13'), -1, 'tomorrow');
eq(FREE_ARCHIVE_DAYS, 7, 'free days');
const today = '2026-12-13';
const visitor = { paid: true, native: false, plus: false, full: false };
for (let back = -1; back <= 400; back++) {
  const d = new Date(Date.UTC(2026, 11, 13 - back)).toISOString().slice(0, 10);
  eq(isLockedDay(d, today, visitor), back > 7, `visitor, ${back} days back`);
  assert(!isLockedDay(d, today, { ...visitor, plus: true }), `buyer locked out ${back} days back`);
  eq(isLockedDay(d, today, { ...visitor, native: true }), back > 7, `Android app without Full, ${back} days back`);
  assert(!isLockedDay(d, today, { ...visitor, native: true, full: true }), `Android app owner of Full locked ${back} days back`);
  assert(!isLockedDay(d, today, { ...visitor, paid: false }), `locked while selling is off, ${back} days back`);
}
console.log('7-day rule for visitor, buyer, app (with and without Full) and switched off: ok');

// The switch: selling is on only with both settings, and off in every other case.
const LINK = 'https://buy.stripe.com/abc123';
assert(sellingOn({ VITE_PAID_ENABLED: 'true', VITE_PLUS_CHECKOUT_URL: LINK }), 'both settings do not switch selling on');
for (const env of [
  {}, { VITE_PAID_ENABLED: 'true' }, { VITE_PLUS_CHECKOUT_URL: LINK },
  { VITE_PAID_ENABLED: 'false', VITE_PLUS_CHECKOUT_URL: LINK }, { VITE_PAID_ENABLED: 'TRUE', VITE_PLUS_CHECKOUT_URL: LINK },
  { VITE_PAID_ENABLED: '1', VITE_PLUS_CHECKOUT_URL: LINK }, { VITE_PAID_ENABLED: 'true', VITE_PLUS_CHECKOUT_URL: '' },
  { VITE_PAID_ENABLED: 'true', VITE_PLUS_CHECKOUT_URL: 'buy.stripe.com/abc' }, { VITE_PAID_ENABLED: 'true', VITE_PLUS_CHECKOUT_URL: 'http://buy.stripe.com/abc' },
  { VITE_PAID_ENABLED: 'true', VITE_CHECKOUT_URL: LINK }, // the old Lemon Squeezy setting must not count
]) {
  assert(!sellingOn(env), `selling is on with ${JSON.stringify(env)}`);
}
const money = readFileSync(new URL('../src/utils/monetization.ts', import.meta.url), 'utf8');
assert(money.includes('export const PAID_ENABLED: boolean = sellingOn(env);'), 'monetization.ts does not use the switch');
assert(/paid: PAID_ENABLED,\s+native: isNativeApp\(\),\s+plus: isPlusActive\(\),/.test(money), 'monetization.ts does not feed the lock rule');
console.log('switched off without the settings: ok');

// --------------------------------------------------- 3. the pass on a device
function device({ answer, stored = {} } = {}) {
  const map = new Map(Object.entries(stored));
  const calls = [];
  let changes = 0;
  let now = 1_800_000_000_000;
  const deps = {
    storage: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => void map.set(k, String(v)),
      removeItem: (k) => void map.delete(k),
    },
    fetch: async (url, init) => {
      calls.push({ url, init });
      const a = typeof answer === 'function' ? answer(JSON.parse(init.body).pass) : answer;
      if (a === 'throw') throw new Error('offline');
      return a;
    },
    now: () => now,
    onChange: () => { changes++; },
  };
  return { deps, map, calls, changes: () => changes, later: (ms) => { now += ms; }, now: () => now };
}
const yes = { ok: true, json: async () => ({ active: true }) };
const no = (reason) => ({ ok: true, json: async () => ({ active: false, reason }) });
const down = { ok: false, json: async () => ({ active: null, reason: 'stripe_unavailable' }) };
const garbage = { ok: true, json: async () => { throw new Error('not json'); } };

{ // a paid pass switches Yodoku+ on
  const d = device({ answer: yes });
  eq(await activatePass(d.deps, GOOD), 'active', 'paid pass');
  eq([d.map.get(PASS_KEY), d.map.get(PLUS_KEY), d.map.get(PASS_CHECKED_KEY)], [GOOD, '1', String(d.now())], 'paid pass is remembered');
  assert(hasPlus(d.deps) && d.changes() === 1, 'paid pass does not switch Yodoku+ on');
  eq(d.calls[0].url, '/api/pass', 'asks the right address');
  eq([d.calls[0].init.method, JSON.parse(d.calls[0].init.body)], ['POST', { pass: GOOD }], 'sends the pass');
}
{ // a wrong pass opens nothing, and never reaches the server when malformed
  const d = device({ answer: no('invalid') });
  eq(await activatePass(d.deps, GOOD), 'invalid', 'unknown pass');
  assert(!hasPlus(d.deps) && !d.map.has(PASS_KEY) && d.changes() === 0, 'unknown pass left something behind');
  eq(await activatePass(d.deps, 'cs_test_x'), 'invalid', 'malformed pass');
  eq(d.calls.length, 1, 'a malformed pass was sent to the server');
}
{ // a mistyped pass never throws away a good one
  const d = device({ answer: (p) => (p === GOOD ? yes : no('invalid')) });
  await activatePass(d.deps, GOOD);
  eq(await activatePass(d.deps, OTHER), 'invalid', 'second, wrong pass');
  assert(hasPlus(d.deps) && d.map.get(PASS_KEY) === GOOD, 'a wrong pass removed the good one');
}
{ // a refund ends it
  const d = device({ answer: no('refunded'), stored: { [PASS_KEY]: GOOD, [PLUS_KEY]: '1', [PASS_CHECKED_KEY]: '1' } });
  eq(await activatePass(d.deps, GOOD), 'refunded', 'refunded pass');
  assert(!hasPlus(d.deps) && !d.map.has(PASS_KEY) && d.map.get(PLUS_KEY) === '0' && d.changes() === 1, 'a refund did not end Yodoku+');
}
for (const [name, answer] of [['server down', down], ['offline', 'throw'], ['unreadable answer', garbage]]) {
  // an outage never locks a buyer out …
  const buyer = device({ answer, stored: { [PASS_KEY]: GOOD, [PLUS_KEY]: '1', [PASS_CHECKED_KEY]: '1' } });
  eq(await activatePass(buyer.deps, GOOD), 'unknown', name);
  assert(hasPlus(buyer.deps) && buyer.changes() === 0, `${name}: a buyer lost Yodoku+`);
  // … and never loses a fresh purchase: the pass is kept and tried again
  const fresh = device({ answer });
  eq(await activatePass(fresh.deps, GOOD), 'unknown', `${name}, fresh purchase`);
  assert(fresh.map.get(PASS_KEY) === GOOD && !hasPlus(fresh.deps), `${name}: the fresh pass was thrown away or opened`);
}
{ // money still on its way: kept, not opened, and opened later by itself
  let paid = false;
  const d = device({ answer: () => (paid ? yes : no('processing')) });
  eq(await activatePass(d.deps, GOOD), 'processing', 'payment on its way');
  assert(d.map.get(PASS_KEY) === GOOD && !hasPlus(d.deps), 'payment on its way: pass lost or opened early');
  eq(await refreshPass(d.deps), 'processing', 'still on its way at the next visit');
  paid = true;
  eq(await refreshPass(d.deps), 'active', 'arrived at a later visit');
  assert(hasPlus(d.deps), 'the arrived payment did not open Yodoku+');
}
{ // opening the site: fresh check = no question to the server; old check = asks again
  const d = device({ answer: yes });
  await activatePass(d.deps, GOOD);
  d.later(PASS_RECHECK_MS - 1000);
  eq(await refreshPass(d.deps), null, 'recent check');
  eq(d.calls.length, 1, 'a recent check asked the server again');
  d.later(2000);
  eq(await refreshPass(d.deps), 'active', 'old check');
  eq(d.calls.length, 2, 'an old check did not ask the server');
  eq(d.map.get(PASS_CHECKED_KEY), String(d.now()), 'the check time was not renewed');
}
{ // a refund is noticed at the next check
  let refunded = false;
  const d = device({ answer: () => (refunded ? no('refunded') : yes) });
  await activatePass(d.deps, GOOD);
  refunded = true;
  d.later(PASS_RECHECK_MS + 1);
  eq(await refreshPass(d.deps), 'refunded', 'refund at recheck');
  assert(!hasPlus(d.deps), 'a refunded buyer kept Yodoku+');
}
{ // a device that claims Yodoku+ without a real pass is switched off
  const noPass = device({ answer: yes, stored: { [PLUS_KEY]: '1' } });
  eq(await refreshPass(noPass.deps), null, 'claim without a pass');
  assert(noPass.map.get(PLUS_KEY) === '0' && noPass.calls.length === 0 && noPass.changes() === 1, 'a claim without a pass was accepted');
  const made = device({ answer: no('invalid'), stored: { [PLUS_KEY]: '1', [PASS_KEY]: OTHER, [PASS_CHECKED_KEY]: String(9e15) } });
  eq(await refreshPass(made.deps), 'invalid', 'made-up pass with a check time in the future');
  assert(!hasPlus(made.deps) && !made.map.has(PASS_KEY), 'a made-up pass was accepted');
  const nothing = device({ answer: yes });
  eq(await refreshPass(nothing.deps), null, 'ordinary visitor');
  assert(nothing.calls.length === 0 && nothing.map.size === 0, 'an ordinary visitor caused a server call or a stored value');
}
console.log('pass on a device (paid, wrong, refunded, outage, slow payment, recheck): ok');

// ------------------------------------------------- 4. the server and Stripe
const session = (over = {}) => ({ object: 'checkout.session', mode: 'payment', status: 'complete', payment_status: 'paid', payment_intent: 'pi_123', ...over });
const charged = (refunded, amount_refunded = 0) => ({ id: 'pi_123', latest_charge: { id: 'ch_1', amount: 999, amount_refunded, refunded } });
eq(answerFromSession(session()), { active: true }, 'paid');
eq(answerFromSession(session({ payment_intent: charged(false) })), { active: true }, 'paid, payment readable');
eq(answerFromSession(session({ payment_intent: charged(false, 300) })), { active: true }, 'partly refunded');
eq(answerFromSession(session({ payment_status: 'no_payment_required', payment_intent: null })), { active: true }, 'free with a 100% code');
eq(answerFromSession(session({ payment_intent: charged(true, 999) })), { active: false, reason: 'refunded' }, 'refunded');
eq(answerFromSession(session({ payment_status: 'unpaid' })), { active: false, reason: 'processing' }, 'finished, money on its way');
eq(answerFromSession(session({ status: 'open', payment_status: 'unpaid' })), { active: false, reason: 'unpaid' }, 'not finished');
eq(answerFromSession(session({ status: 'expired', payment_status: 'unpaid' })), { active: false, reason: 'unpaid' }, 'expired');
eq(answerFromSession(session({ mode: 'subscription' })), { active: false, reason: 'unpaid' }, 'a subscription is not Yodoku+');
eq(answerFromSession(session({ mode: 'setup', payment_status: 'no_payment_required' })), { active: false, reason: 'unpaid' }, 'a setup is not Yodoku+');
for (const junk of [null, undefined, {}, { object: 'payment_intent' }, 'paid']) {
  eq(answerFromSession(junk), { active: false, reason: 'invalid' }, `junk from Stripe: ${JSON.stringify(junk)}`);
}

const realFetch = globalThis.fetch;
const KEY = 'pretend-stripe-key';
async function withStripe(replies, fn) {
  const calls = [];
  const queue = [...replies];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), auth: init.headers.authorization });
    const r = queue.shift();
    if (r === 'throw') throw new Error('network');
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status });
  };
  try { return { result: await fn(), calls }; } finally { globalThis.fetch = realFetch; }
}
{
  const { result, calls } = await withStripe([], () => checkPass('not-a-pass', KEY));
  eq([result.status, result.body, calls.length], [200, { active: false, reason: 'invalid' }, 0], 'malformed pass never reaches Stripe');
}
{
  const { result, calls } = await withStripe([], () => checkPass(GOOD, ''));
  eq([result.status, result.body, calls.length], [503, { active: null, reason: 'not_configured' }, 0], 'no Stripe key');
}
{
  const { result, calls } = await withStripe([{ status: 200, body: session({ payment_intent: charged(false) }) }], () => checkPass(GOOD, KEY));
  eq([result.status, result.body], [200, { active: true }], 'paid, through checkPass');
  eq(calls[0].url, `https://api.stripe.com/v1/checkout/sessions/${GOOD}?expand[]=payment_intent.latest_charge`, 'asks Stripe for this checkout and its payment');
  eq(calls[0].auth, `Bearer ${KEY}`, 'sends the key to Stripe');
  assert(!JSON.stringify(result).includes(KEY), 'the key leaks into the answer');
}
{
  const { result } = await withStripe([{ status: 200, body: session({ payment_intent: charged(true, 999) }) }], () => checkPass(GOOD, KEY));
  eq(result.body, { active: false, reason: 'refunded' }, 'refunded, through checkPass');
}
{
  const { result } = await withStripe([{ status: 404, body: { error: { code: 'resource_missing' } } }], () => checkPass(GOOD, KEY));
  eq([result.status, result.body], [200, { active: false, reason: 'invalid' }], 'Stripe does not know this pass');
}
const quiet = console.error;
console.error = () => {};
for (const [name, replies] of [['Stripe error 500', [{ status: 500 }]], ['Stripe busy 429', [{ status: 429 }]], ['key refused 401', [{ status: 401 }]], ['network down', ['throw']], ['key forbidden twice', [{ status: 403 }, { status: 403 }]]]) {
  const { result } = await withStripe(replies, () => checkPass(GOOD, KEY));
  eq([result.status, result.body], [503, { active: null, reason: 'stripe_unavailable' }], name);
}
{ // a key that may not read the payment still sees the checkout
  const { result, calls } = await withStripe([{ status: 403 }, { status: 200, body: session() }], () => checkPass(GOOD, KEY));
  eq([result.status, result.body, calls.length], [200, { active: true }, 2], 'key without payment permission');
  eq(calls[1].url, `https://api.stripe.com/v1/checkout/sessions/${GOOD}`, 'second question without the payment');
}
console.error = quiet;

// the public address
const post = (body) => POST(new Request('https://www.yodoku.app/api/pass', { method: 'POST', body }));
const before = process.env.STRIPE_SECRET_KEY;
delete process.env.STRIPE_SECRET_KEY;
eq(await (await GET()).json(), { configured: false }, 'health check without a key');
eq([(await post('{"pass":"' + GOOD + '"}')).status], [503], 'no key at the public address');
process.env.STRIPE_SECRET_KEY = KEY;
{
  const health = await GET();
  eq(await health.json(), { configured: true }, 'health check with a key');
  assert(!JSON.stringify([...health.headers]).includes(KEY), 'the health check shows the key');
  const { result } = await withStripe([{ status: 200, body: session() }], () => post(JSON.stringify({ pass: GOOD })));
  eq([result.status, await result.json(), result.headers.get('cache-control')], [200, { active: true }, 'no-store'], 'paid, through the public address');
  eq((await post('this is not json')).status, 400, 'unreadable request');
  eq(await (await post('{}')).json(), { active: false, reason: 'invalid' }, 'request without a pass');
  eq(await (await post('null')).json(), { active: false, reason: 'invalid' }, 'request with null');
}
if (before === undefined) delete process.env.STRIPE_SECRET_KEY; else process.env.STRIPE_SECRET_KEY = before;
console.log('server check against Stripe (paid, refunded, unknown, outages, key safety): ok');

// ------------------------------------------ 5. every door to an old puzzle
const src = (f) => readFileSync(new URL(`../src/pages/${f}`, import.meta.url), 'utf8');
for (const page of ['LetterMixPage', 'WordPoolPage', 'ChangeByOnePage', 'OrderlePage', 'FermiPage', 'QuizPage', 'SevenLettersPage']) {
  const text = src(`${page}.tsx`);
  const wrapper = text.slice(text.indexOf(`export default function ${page}()`));
  assert(text.includes(`export default function ${page}()`) && /<ArchiveGate game="[^"]+" todayPath="\/[a-z]+\/play"/.test(wrapper), `${page}: the board is not behind the library gate`);
  eq((text.match(/export default/g) || []).length, 1, `${page}: more than one default export`);
}
for (const page of ['LetterMixCalendar', 'ChangeByOneCalendar', 'WordPoolPreviousGames', 'OrderleCalendar', 'FermiCalendar', 'QuizArchive', 'SevenArchive']) {
  assert(/showsPlusHint\(/.test(src(`${page}.tsx`)), `${page}: the list of past days shows no lock`);
}
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
assert(app.includes('PAID_ENABLED ? <PlusPage /> : <Navigate to="/" replace />'), 'App: /plus exists while selling is off');
assert(app.includes('<Analytics beforeSend={hidePass} />'), 'App: the pass is not hidden from the page count');
// The real hidePass from App.tsx (its type notes removed), run on real addresses.
const hideSrc = /function hidePass<T extends \{ url: string \}>\(event: T\): T (\{[\s\S]*?\n\})/.exec(app);
assert(hideSrc, 'App: hidePass not found');
const hidePass = new Function('event', hideSrc[1].slice(1, -1));
eq(hidePass({ type: 'pageview', url: `https://www.yodoku.app/plus?pass=${GOOD}` }), { type: 'pageview', url: 'https://www.yodoku.app/plus?pass=hidden' }, 'pass in ?pass=');
eq(hidePass({ url: `https://www.yodoku.app/plus?a=1&pass=${GOOD}&b=2` }).url, 'https://www.yodoku.app/plus?a=1&pass=hidden&b=2', 'pass among other settings');
eq(hidePass({ url: `https://www.yodoku.app/plus#pass=${GOOD}` }).url, 'https://www.yodoku.app/plus#pass=hidden', 'pass in #pass=');
eq(hidePass({ url: 'https://www.yodoku.app/fermi/play?date=2026-12-01' }).url, 'https://www.yodoku.app/fermi/play?date=2026-12-01', 'other addresses stay as they are');
console.log('all seven boards and all seven lists are behind the lock: ok');

console.log(`\n${checks} checks`);
console.log('ALL CHECKS PASSED');
