// test-ad-guard.mjs — who may get ads, and that nobody gets them before a yes.
//
// Imports the REAL source (Node 26 strips TypeScript natively) — no replica.
// Run: node scripts/test-ad-guard.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { AD_CONSENT_DAYS, AD_CONSENT_KEY, isPlayPath, parseAdChoice } from '../src/utils/adConsent.ts';
import {
  shouldLoadAdTag,
  isAdFree,
  isNativeShell,
  isNativeOrigin,
  hasSearchFlag,
  currentSignals,
  PLUS_STORAGE_KEY,
} from '../src/utils/adFree.ts';

let checks = 0;
function ok(cond, msg) {
  checks++;
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
}

// ── 1. Exhaustive truth table over all 4 signals (16 combinations) ──────────
const KEYS = ['nativeParam', 'capacitorNative', 'nativeOrigin', 'storedPlus'];
for (let mask = 0; mask < 16; mask++) {
  const s = {};
  KEYS.forEach((k, i) => { s[k] = Boolean(mask & (1 << i)); });
  const any = KEYS.some((k) => s[k]);
  ok(shouldLoadAdTag(s) === !any, `truth table mask=${mask}: shouldLoadAdTag should be ${!any}`);
  ok(isAdFree(s) === any, `truth table mask=${mask}: isAdFree should be ${any}`);
}

// ── 2. Named cases (the ones that matter in production) ────────────────────
const none = { nativeParam: false, capacitorNative: false, nativeOrigin: false, storedPlus: false };
ok(shouldLoadAdTag(none) === true, 'a web visitor may get ads (after saying yes)');
ok(shouldLoadAdTag({ ...none, nativeParam: true }) === false, '?native=1 blocks the tag');
ok(shouldLoadAdTag({ ...none, capacitorNative: true }) === false, 'native app (Capacitor) blocks the tag');
ok(shouldLoadAdTag({ ...none, nativeOrigin: true }) === false, 'native app (https://localhost) blocks the tag');
ok(shouldLoadAdTag({ ...none, storedPlus: true }) === false, 'stored Yodoku+ state blocks the tag');
ok(shouldLoadAdTag({ ...none, storedPlus: false, nativeParam: false }) === true,
  'free web with unrelated falsy signals still loads');

// ── 3. isNativeShell against representative windows ────────────────────────
const W = (loc, Cap) => ({ location: loc, Capacitor: Cap });
ok(isNativeShell(W({ protocol: 'https:', hostname: 'www.yodoku.app', port: '', search: '' }, undefined)) === false,
  'web origin is not native');
ok(isNativeShell(W({ protocol: 'https:', hostname: 'www.yodoku.app', port: '', search: '?native=1' }, undefined)) === false,
  '?native=1 does nothing on the live site');
ok(isNativeShell(W({ protocol: 'http:', hostname: 'localhost', port: '5173', search: '?native=1' }, undefined)) === true,
  '?native=1 imitates the app on your own computer');
ok(isNativeShell(W({ protocol: 'https:', hostname: 'www.yodoku.app', port: '', search: '' }, { isNativePlatform: () => true })) === true,
  'Capacitor.isNativePlatform()=true is native');
ok(isNativeShell(W({}, { isNativePlatform: () => false })) === false,
  'Capacitor.isNativePlatform()=false is not native');
ok(isNativeShell(W({}, { platform: 'android' })) === true, 'Capacitor.platform=android is native');
ok(isNativeShell(W({}, { platform: 'web' })) === false, 'Capacitor.platform=web is not native');
ok(isNativeShell(W({ protocol: 'https:', hostname: 'localhost', port: '', search: '' }, undefined)) === true,
  'https://localhost (native WebView) is native');
ok(isNativeShell(W({ protocol: 'http:', hostname: 'localhost', port: '5173', search: '' }, undefined)) === false,
  'http://localhost:5173 (dev server) is NOT native');
ok(isNativeOrigin('https:', 'localhost', '') === true, 'isNativeOrigin https+localhost');
ok(isNativeOrigin('https:', 'localhost', '443') === false, 'isNativeOrigin with explicit port is false');
ok(hasSearchFlag('?native=1', 'native') === true && hasSearchFlag('?native=0', 'native') === false, 'hasSearchFlag exact =1');

// ── 4. currentSignals() end-to-end (window-shaped object) ──────────────────
const winLike = {
  location: { protocol: 'http:', hostname: 'localhost', port: '5173', search: '?native=1' },
  localStorage: { getItem: (k) => (k === PLUS_STORAGE_KEY ? '1' : null) },
};
const sig = currentSignals(winLike);
ok(sig.nativeParam === true, 'currentSignals reads ?native=1');
ok(sig.storedPlus === true, 'currentSignals reads stored Yodoku+ key');
ok(sig.capacitorNative === false && sig.nativeOrigin === false, 'currentSignals defaults others false');
ok(shouldLoadAdTag(sig) === false, 'currentSignals + shouldLoadAdTag blocks for the override');

const freeWin = {
  location: { protocol: 'https:', hostname: 'www.yodoku.app', port: '', search: '' },
  localStorage: { getItem: () => null },
};
ok(shouldLoadAdTag(currentSignals(freeWin)) === true, 'plain web window loads the tag');
const plusWin = { ...freeWin, location: { ...freeWin.location, search: '?plus=1' } };
ok(shouldLoadAdTag(currentSignals(plusWin)) === true, '?plus=1 no longer switches the ads off');

// ── 5. The stored answer ───────────────────────────────────────────────────
const DAY = 86400000;
const NOW = 1797000000000;
ok(parseAdChoice(`yes:${NOW - DAY}`, NOW) === 'yes' && parseAdChoice(`no:${NOW - DAY}`, NOW) === 'no', 'a fresh answer counts');
ok(parseAdChoice(`yes:${NOW - AD_CONSENT_DAYS * DAY}`, NOW) === 'yes', 'an answer counts up to the last day');
ok(parseAdChoice(`yes:${NOW - (AD_CONSENT_DAYS + 1) * DAY}`, NOW) === null, 'an old answer is asked again');
for (const bad of [null, undefined, '', 'yes', 'yes:', 'true', '1', 'yes:abc', `maybe:${NOW}`, `yes:${NOW + 30 * DAY}`]) {
  ok(parseAdChoice(bad, NOW) === null, `"${bad}" is not an answer`);
}
for (const p of ['/fermi/play', '/lettermix/play/2026-12-11/easy', '/changebyone/play/2026-12-11', '/wordpool/2026-12-11', '/wordpool/category/animals']) {
  ok(isPlayPath(p), `${p} is a board: no question there`);
}
for (const p of ['/', '/fermi', '/wordpool', '/wordpool/previous', '/wordpool/about', '/terms']) ok(!isPlayPath(p), `${p} may show the question`);

// ── 6. The script in index.html, really run, must agree with the files above ─
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const script = /<script>(\(function \(\) \{\s*var ZONE[\s\S]*?)<\/script>/.exec(html)?.[1];
ok(Boolean(script), 'index.html has the ad script');
ok(html.split('tag.min.js').length === 2, 'the ad address appears once, inside that script');

function runHead({ location, Capacitor, stored = {}, storageBlocked = false }) {
  const added = [];
  const root = { appendChild: (el) => added.push(el) };
  const win = {
    Capacitor, location,
    localStorage: { getItem: (k) => { if (storageBlocked) throw new Error('blocked'); return stored[k] ?? null; } },
    document: { documentElement: root, body: null, head: root, createElement: () => ({ dataset: {} }) },
    URLSearchParams, Date: { now: () => NOW }, Number,
  };
  win.window = win;
  vm.runInNewContext(script, win);
  return { added, win };
}
const PLACES = {
  live: { protocol: 'https:', hostname: 'www.yodoku.app', port: '', search: '' },
  liveNative: { protocol: 'https:', hostname: 'www.yodoku.app', port: '', search: '?native=1' },
  livePlus: { protocol: 'https:', hostname: 'www.yodoku.app', port: '', search: '?plus=1' },
  dev: { protocol: 'http:', hostname: 'localhost', port: '5173', search: '' },
  devNative: { protocol: 'http:', hostname: '127.0.0.1', port: '4173', search: '?native=1' },
  app: { protocol: 'https:', hostname: 'localhost', port: '', search: '' },
};
const BRIDGES = { none: undefined, web: { isNativePlatform: () => false }, android: { isNativePlatform: () => true }, oldAndroid: { platform: 'android' } };
const ANSWERS = { none: null, yes: `yes:${NOW - DAY}`, no: `no:${NOW - DAY}`, old: `yes:${NOW - 181 * DAY}`, lastDay: `yes:${NOW - 180 * DAY}`, junk: 'yes' };
let loads = 0;
for (const [place, location] of Object.entries(PLACES)) for (const [bridge, Capacitor] of Object.entries(BRIDGES))
  for (const [answer, raw] of Object.entries(ANSWERS)) for (const plus of [null, '1']) {
    const stored = { [AD_CONSENT_KEY]: raw, [PLUS_STORAGE_KEY]: plus };
    const { added } = runHead({ location, Capacitor, stored });
    const may = shouldLoadAdTag(currentSignals({ location, Capacitor, localStorage: { getItem: (k) => stored[k] ?? null } }));
    const want = may && parseAdChoice(raw, NOW) === 'yes' ? 1 : 0;
    loads += want;
    ok(added.length === want, `index.html agrees: ${place}, ${bridge}, answer ${answer}, plus ${plus}: expected ${want} tag, got ${added.length}`);
  }
ok(loads > 0, 'the comparison includes cases where ads do load');

const yes = runHead({ location: PLACES.live, stored: { [AD_CONSENT_KEY]: ANSWERS.yes } });
ok(yes.added[0]?.dataset.zone === '11640179' && yes.added[0]?.src === 'https://nap5k.com/tag.min.js', 'after a yes it is the same tag and zone as before');
yes.win.__yodokuLoadAds();
ok(yes.added.length === 1, 'the tag is never added twice');
const later = { };
const first = runHead({ location: PLACES.live, stored: later });
ok(first.added.length === 0, 'first visit: nothing loads');
later[AD_CONSENT_KEY] = `yes:${NOW}`;
first.win.__yodokuLoadAds();
ok(first.added.length === 1, 'saying yes loads the tag without a reload');
ok(runHead({ location: PLACES.live, storageBlocked: true }).added.length === 0, 'blocked storage: nothing loads');

console.log(`ad-guard checks: ${checks}`);
console.log('ALL CHECKS PASSED');
