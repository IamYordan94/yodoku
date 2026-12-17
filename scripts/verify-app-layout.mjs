// verify-app-layout.mjs — headless-Chrome (CDP) checks for the shared game
// screen, its pop-up panels and the app-only layout.
//
//   node scripts/verify-app-layout.mjs http://127.0.0.1:4176 [shots-folder]
//
// With a shots folder it also saves app-mode pictures at 390 × 844 to compare
// with the drawings.
//
// Two passes on a 360 × 640 phone screen:
//   app  a Capacitor bridge is injected before the page's own scripts (what the
//        Android app does), so isNativeApp() is true from the first line on and
//        stays true after in-app navigation (unlike ?native=1);
//   web  nothing injected: the plain website.
// localStorage is cleared between groups. Every page is checked for sideways
// scrolling and script errors. Prints "ok"/"FAIL" per check, then
// ALL CHECKS PASSED or the failed labels (exit code 1).
//   PIN_DATE=YYYY-MM-DD node scripts/verify-app-layout.mjs ...  pins the page's clock
//   to that day (noon), so a check can be run against any day's puzzles.
//   ONLY=wordpool  runs only that game's group (needed with PIN_DATE, since the
//   other groups work out today's puzzle with this computer's own clock).
//
// Groups are added per game (one per task of the app-layout plan).

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9231);
const BASE = process.argv[2] || 'http://127.0.0.1:4176';
const SHOTS = process.argv[3] || '';
const ONLY = process.env.ONLY || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Capacitor's own core (bundled in the page) rebuilds window.Capacitor when it
// loads and decides "native" from the platform name, so the stub also names a
// custom platform: then isNativePlatform() stays true and every plugin falls
// back to its web version, which resolves quietly instead of throwing
// "not implemented on android".
const APP_BRIDGE = `window.Capacitor = { isNativePlatform: () => true, platform: 'android' };
window.CapacitorCustomPlatform = { name: 'android', plugins: {} };`;

// ── CDP helpers (from verify-player-wishlist.mjs) ───────────────────────────
let idc = 1;
function send(ws, method, params = {}) {
  const id = idc++;
  return new Promise((resolve, reject) => {
    const onMsg = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id !== id) return;
      ws.removeEventListener('message', onMsg);
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
    };
    ws.addEventListener('message', onMsg);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

const results = [];
function check(label, ok, detail = '') {
  results.push({ label, ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL:'} ${label}${detail ? ' — ' + detail : ''}`);
}

async function evalJs(ws, expr) {
  const r = await send(ws, 'Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  return r.result?.value;
}
async function nav(ws, path, settle = 2600) {
  await send(ws, 'Page.navigate', { url: `${BASE}${path}` });
  await sleep(settle);
}
async function reload(ws, settle = 2600) {
  await send(ws, 'Page.reload', { ignoreCache: false });
  await sleep(settle);
}
async function drainErrors(ws) {
  const errs = await evalJs(ws, 'JSON.stringify(window.__errs||[])');
  await evalJs(ws, 'window.__errs=[]');
  const list = JSON.parse(errs || '[]');
  // The Vercel Analytics beacon (/ _vercel/insights/script.js) does not exist on
  // the local static server — the SPA fallback returns index.html and the beacon
  // throws "Unexpected token '<'". That is a local-serve artifact, not app code.
  return list.filter((e) => !String(e.f || '').includes('_vercel/insights'));
}
async function overflow(ws) {
  return evalJs(ws, `(() => { const d=document.documentElement; return d.scrollWidth > d.clientWidth; })()`);
}
async function pressKey(ws, key, code = key, keyCode = 0) {
  const base = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode };
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await sleep(450);
}
const pressEscape = (ws) => pressKey(ws, 'Escape', 'Escape', 27);
/** Tab (or Shift+Tab) through the real browser focus order. */
async function pressTab(ws, shift = false) {
  const base = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9, modifiers: shift ? 8 : 0 };
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await sleep(120);
}

/** No sideways scrolling and no script errors on the page as it is now. */
async function pageHealthy(ws, label) {
  check(`${label}: no sideways scrolling at 360 px`, (await overflow(ws)) === false);
  const errs = await drainErrors(ws);
  check(`${label}: no script errors`, errs.length === 0, errs.map((e) => e.m).join('; '));
}

const PHONE = { width: 360, height: 640 };
async function setViewport(ws, { width, height }) {
  await send(ws, 'Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
}
async function shot(ws, name) {
  await sleep(400);
  const { data } = await send(ws, 'Page.captureScreenshot', { format: 'png' });
  const file = join(SHOTS, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  console.log(`shot ${file}`);
}

async function clearStorage(ws) {
  await nav(ws, '/', 1200);
  await evalJs(ws, 'localStorage.clear(); sessionStorage.clear(); true');
}

const DAY_JS = (offset) => `(() => { const d = new Date(); d.setDate(d.getDate() + (${offset}));
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })()`;
const DONE_FOR = (dateExpr) => `JSON.stringify((JSON.parse(localStorage.getItem('yodoku_done_v1') || '{}'))[${dateExpr}] || [])`;
const HAS = (sel) => `!!document.querySelector('${sel}')`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-12-14' -> '14 Dec 2026', written out here so the check does not trust the app's own helper. */
const shareDate = (iso) => { const [y, m, d] = iso.split('-'); return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`; };

/** Rule 8, built from what the open panel shows: game and date, stars and result, streak, site. */
async function expectedShareText(ws, dateLabel) {
  const p = await evalJs(ws, `(() => {
    const s = document.querySelector('[data-yk-sheet="result"]');
    return { line: s.querySelector('.yk-result__line').textContent.trim(),
      filled: s.querySelectorAll('.yk-star:not(.yk-star--empty)').length,
      streak: s.querySelector('.yk-streak__main').textContent }; })()`);
  const n = Number((p.streak.match(/(\d+) days?/) || [])[1] || 0);
  const text = [`Yodoku · ORDERLE · ${dateLabel}`, `${'★'.repeat(p.filled)}${'☆'.repeat(3 - p.filled)} ${p.line}`,
    `🔥 ${n} ${n === 1 ? 'day' : 'days'}`, 'yodoku.app'].join('\n');
  return { text, streak: n };
}
/** Click a button in the result panel by its text; `last` picks the last match (the share card's own). */
const CLICK_IN_PANEL = (label, last = false) => `(() => {
  const b = [...document.querySelectorAll('[data-yk-sheet="result"] button')].filter((x) => x.textContent.trim() === ${JSON.stringify(label)});
  const el = ${last ? 'b[b.length - 1]' : 'b[0]'}; if (!el) return false; el.click(); return true; })()`;
/** Catch what the app hands to the phone's share sheet (Capacitor's Share calls navigator.share). */
const STUB_SHARE = `(() => { window.__shared = null; Object.defineProperty(navigator, 'share', { configurable: true,
  value: async (d) => { window.__shared = { title: d.title, text: d.text, url: d.url === undefined ? null : String(d.url) }; } }); return true; })()`;
const PANEL_TEXT = `(document.querySelector('[data-yk-sheet="result"]') || {}).textContent || ''`;

/** Swap the first two tiles until the result panel opens (at most `max` swaps). */
async function swapUntilResult(ws, max = 8) {
  for (let i = 0; i < max; i++) {
    if (await evalJs(ws, HAS('[data-yk-sheet="result"]'))) return i;
    const clicked = await evalJs(ws, `(() => {
      const t = [...document.querySelectorAll('[data-yk-board] [data-yk-tile]')];
      if (t.length < 2 || t[0].disabled) return false;
      t[0].click(); return true; })()`);
    if (!clicked) return -1;
    await sleep(150);
    await evalJs(ws, `(() => { const t = [...document.querySelectorAll('[data-yk-board] [data-yk-tile]')]; t[1] && t[1].click(); })()`);
    await sleep(500);
  }
  return (await evalJs(ws, HAS('[data-yk-sheet="result"]'))) ? max : -1;
}

/** Every ORDERLE item list from the bank, in its right order (read from the source, not the app). */
const ORDERLE_ITEMS = [...readFileSync(new URL('../src/utils/puzzleGenerator.ts', import.meta.url), 'utf8')
  .matchAll(/items:(\[[^\]]*\])/g)].flatMap((m) => { try { return [JSON.parse(m[1])]; } catch { return []; } });

/** Win the board on screen: find its list in the bank, then swap each wrong tile into place (fewest swaps). */
async function solveBoard(ws, max = 12) {
  for (let n = 0; n < max; n++) {
    if (await evalJs(ws, HAS('[data-yk-sheet="result"]'))) return n;
    const labels = await evalJs(ws, `[...document.querySelectorAll('[data-yk-board] [data-yk-tile]')].map((t) => t.querySelector('span').textContent)`);
    const key = [...labels].sort().join('|');
    const right = ORDERLE_ITEMS.find((items) => [...items].sort().join('|') === key);
    if (!right) return -1;
    const p = labels.findIndex((l, i) => l !== right[i]);
    if (p < 0) return -1;
    const q = labels.findIndex((l, i) => i > p && l === right[p]);
    await evalJs(ws, `document.querySelectorAll('[data-yk-board] [data-yk-tile]')[${p}].click()`);
    await sleep(150);
    await evalJs(ws, `document.querySelectorAll('[data-yk-board] [data-yk-tile]')[${q}].click()`);
    await sleep(500);
  }
  return (await evalJs(ws, HAS('[data-yk-sheet="result"]'))) ? max : -1;
}

// ── Groups ──────────────────────────────────────────────────────────────────

async function orderleApp(ws) {
  await clearStorage(ws);
  await nav(ws, '/orderle/play');
  check('orderle app mode detected (html.yk-app)', await evalJs(ws, `document.documentElement.classList.contains('yk-app')`));
  check('orderle help sheet shown on first visit', await evalJs(ws, HAS('[data-yk-sheet="help"]')));
  check('orderle top bar present in the app', await evalJs(ws, HAS('[data-yk-topbar]')));
  const ohelp = await evalJs(ws, `(document.querySelector('[data-yk-sheet="help"]') || {}).textContent || ''`);
  check('orderle: help explains the amber ↑ and ↓ chips (earlier / later)', /↑[^↓]*earlier/i.test(ohelp) && /↓[^↑]*later/i.test(ohelp), ohelp.slice(-220));
  const oldBits = await evalJs(ws, `document.querySelectorAll('button[aria-label="Menu"], input, textarea').length`);
  check('orderle: old layout header gone, no text boxes', oldBits === 0, `found ${oldBits}`);
  await pageHealthy(ws, 'orderle first visit');

  // Keyboard focus stays inside the open sheet, both ways round.
  const inSheet = `!!(document.activeElement && document.activeElement.closest('[data-yk-sheet]'))`;
  const back = [];
  for (let i = 0; i < 6; i++) { await pressTab(ws, true); back.push(await evalJs(ws, inSheet)); }
  check('orderle: Shift+Tab keeps focus inside the help sheet', back.every(Boolean), back.join(','));
  const fwd = [];
  for (let i = 0; i < 6; i++) { await pressTab(ws); fwd.push(await evalJs(ws, inSheet)); }
  check('orderle: Tab keeps focus inside the help sheet', fwd.every(Boolean), fwd.join(','));

  await pressEscape(ws);
  check('orderle: Escape closes the help sheet', !(await evalJs(ws, HAS('[data-yk-sheet="help"]'))));
  const seen = await evalJs(ws, `(() => { try { return JSON.parse(localStorage.yodoku_help_seen_v1).includes('orderle'); } catch { return false; } })()`);
  check('orderle: help marked as seen', seen === true);
  check('orderle: Escape on the sheet stays in the game', (await evalJs(ws, 'location.pathname')) === '/orderle/play');
  await reload(ws);
  check('orderle: no help sheet after reload', !(await evalJs(ws, HAS('[data-yk-sheet="help"]'))));
  await pageHealthy(ws, 'orderle after reload');

  // One swap: every tile now shows the green dot or which way it belongs.
  await evalJs(ws, `document.querySelectorAll('[data-yk-board] [data-yk-tile]')[0].click()`);
  await sleep(150);
  await evalJs(ws, `document.querySelectorAll('[data-yk-board] [data-yk-tile]')[1].click()`);
  await sleep(500);
  const marks = await evalJs(ws, `(() => {
    const t = [...document.querySelectorAll('[data-yk-board] [data-yk-tile]')];
    const right = t.filter((b) => b.querySelector('[aria-label="in the right spot"]')).length;
    const arrows = t.filter((b) => b.querySelector('[aria-label="belongs earlier"], [aria-label="belongs later"]')).length;
    return { tiles: t.length, right, arrows }; })()`);
  check('orderle: after a swap every tile has a green dot or an arrow', marks.tiles > 0 && marks.right + marks.arrows === marks.tiles,
    `${marks.tiles} tiles, ${marks.right} right, ${marks.arrows} arrows`);

  const swaps = await swapUntilResult(ws);
  check('orderle: result panel opens when the game is over', swaps >= 0, `after ${swaps + 1} swaps`);
  const today = await evalJs(ws, DAY_JS(0));
  const doneToday = JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today))));
  check('orderle: marked done for today', doneToday.includes('orderle'), JSON.stringify(doneToday));
  const note = await evalJs(ws, `(() => { const n = document.querySelector('[data-yk-sheet="result"] .yk-result__note');
    if (!n) return null; const a = n.querySelector('a');
    return { text: n.textContent, paras: n.querySelectorAll('p').length, href: a ? a.href : '', target: a ? a.target : '', link: a ? a.textContent.trim() : '' }; })()`);
  check('orderle panel: puzzle explanation and fewest swaps shown', !!note && note.paras >= 2 && /Fewest swaps possible: \d+/.test(note.text),
    note ? note.text.slice(0, 80) : 'no note');
  check('orderle panel: Source link opens in a new tab', !!note && note.link === 'Source' && /^https?:/.test(note.href) && note.target === '_blank',
    note ? `${note.link} ${note.href} ${note.target}` : 'no note');
  check('orderle panel: no ad inside the pop-up', !(await evalJs(ws, HAS('[data-yk-sheet] [data-ad-slot], [data-yk-sheet] [data-yk-ad]'))));
  check('orderle app: no ad place in the app', !(await evalJs(ws, HAS('[data-yk-ad]'))));

  // Share in the app: the system share gets the rule-8 text alone, no extra address.
  const want = await expectedShareText(ws, shareDate(today));
  await evalJs(ws, STUB_SHARE);
  await evalJs(ws, CLICK_IN_PANEL('Share'));
  await sleep(700);
  await evalJs(ws, CLICK_IN_PANEL('Share', true));
  await sleep(700);
  const shared = JSON.parse((await evalJs(ws, 'JSON.stringify(window.__shared)')) || 'null');
  check('orderle app share: text is exactly the 4-line rule-8 text', !!shared && shared.text === want.text && want.streak >= 1,
    shared ? JSON.stringify(shared.text) : 'nothing shared');
  check('orderle app share: no separate web address passed', !!shared && shared.url === null, shared ? String(shared.url) : '');
  const DOWNLOAD = `[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Download PNG')`;
  const cardOpen = await evalJs(ws, DOWNLOAD);
  await pressEscape(ws);
  // The card fades out (about 300 ms), so give it up to 2 s to leave the page.
  let cardAfter = true;
  for (let i = 0; i < 10 && cardAfter; i++) { cardAfter = await evalJs(ws, DOWNLOAD); if (cardAfter) await sleep(200); }
  const panelAfter = await evalJs(ws, HAS('[data-yk-sheet="result"]'));
  check('orderle: Escape closes the share card first, the panel stays', cardOpen && !cardAfter && panelAfter,
    `card before ${cardOpen}, card after ${cardAfter}, panel after ${panelAfter}`);
  await pageHealthy(ws, 'orderle result panel');

  await reload(ws);
  check('orderle: result panel shown again on reopen', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  await pressEscape(ws);
  check('orderle: Escape closes the result panel', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))));
  const boardVisible = await evalJs(ws, `(() => { const b = document.querySelector('[data-yk-board]'); if (!b) return false; const r = b.getBoundingClientRect(); return r.height > 0 && r.width > 0; })()`);
  check('orderle: finished board visible after closing the panel', boardVisible);
  check('orderle: finished board is read-only', await evalJs(ws, `(() => { const t = [...document.querySelectorAll('[data-yk-board] [data-yk-tile]')]; return t.length > 0 && t.every((b) => b.disabled); })()`));
  await evalJs(ws, `[...document.querySelectorAll('[data-yk-board] button')].find((b) => b.textContent.trim() === 'See result')?.click()`);
  await sleep(450);
  check('orderle: See result reopens the panel', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  await pageHealthy(ws, 'orderle reopened');

  // A practice round is not today's daily: no next game, no +1, shared as practice.
  // It is won, so a +1 would show if practice counted as today's first game.
  check('orderle: Practice another starts a practice round', await evalJs(ws, CLICK_IN_PANEL('Practice another')));
  await sleep(700);
  const practiceSwaps = await solveBoard(ws);
  check('orderle practice: won, result panel opens', practiceSwaps >= 0 && (await evalJs(ws, PANEL_TEXT)).includes('SOLVED'), `after ${practiceSwaps} swaps`);
  const pText = await evalJs(ws, PANEL_TEXT);
  check('orderle practice: no Next game', !pText.includes('Next game'), pText.slice(0, 120));
  check('orderle practice: no +1', !(await evalJs(ws, HAS('[data-yk-sheet="result"] .yk-streak__plus'))));
  const pButtons = await evalJs(ws, `[...document.querySelectorAll('[data-yk-sheet="result"] button, [data-yk-sheet="result"] a')].map((b) => b.textContent.trim())`);
  check('orderle practice: Practice another, Share and Today stay', ['Practice another', 'Share', 'Today'].every((l) => pButtons.includes(l)), pButtons.join('|'));
  const pWant = await expectedShareText(ws, 'practice');
  await evalJs(ws, STUB_SHARE); // the page was reloaded since the first stub
  await evalJs(ws, CLICK_IN_PANEL('Share'));
  await sleep(700);
  await evalJs(ws, CLICK_IN_PANEL('Share', true));
  await sleep(700);
  const pShared = JSON.parse((await evalJs(ws, 'JSON.stringify(window.__shared)')) || 'null');
  check('orderle practice share: first line says practice, not the date', !!pShared && pShared.text.split('\n')[0] === 'Yodoku · ORDERLE · practice',
    pShared ? JSON.stringify(pShared.text.split('\n')[0]) : 'nothing shared');
  check('orderle practice share: whole text is the rule-8 text', !!pShared && pShared.text === pWant.text, pShared ? JSON.stringify(pShared.text) : '');
  await pressEscape(ws);
  await pressEscape(ws);
  await pageHealthy(ws, 'orderle practice');

  // A past day: marks that day, never today. Empty storage first, so a wrong
  // mark on today cannot hide among the marks today's own game made.
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['orderle'])); true`);
  const PLAY_LOG_TODAY = `JSON.stringify((JSON.parse(localStorage.getItem('yodoku_play_log') || '{}'))[${JSON.stringify(today)}] ?? null)`;
  const logBefore = await evalJs(ws, PLAY_LOG_TODAY);
  const yesterday = await evalJs(ws, DAY_JS(-1));
  await nav(ws, `/orderle/play?date=${yesterday}`);
  check('orderle past day: no help sheet once seen', !(await evalJs(ws, HAS('[data-yk-sheet="help"]'))));
  const pastSwaps = await swapUntilResult(ws);
  check('orderle past day: result panel opens when over', pastSwaps >= 0, `after ${pastSwaps} swaps`);
  await sleep(300);
  const doneYesterday = JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(yesterday))));
  check('orderle past day: marked done for that day', doneYesterday.includes('orderle'), JSON.stringify(doneYesterday));
  const todayAfter = await evalJs(ws, DONE_FOR(JSON.stringify(today)));
  check("orderle past day: today's done list stays empty", todayAfter === '[]', todayAfter);
  const logAfter = await evalJs(ws, PLAY_LOG_TODAY);
  check("orderle past day: today's play-log entry unchanged", logAfter === logBefore, `${logBefore} -> ${logAfter}`);
  await pageHealthy(ws, 'orderle past day');
}

/** Pictures to compare with the drawings: help, board after one swap, win, not solved. */
async function orderleShots(ws) {
  await setViewport(ws, { width: 390, height: 844 });
  await clearStorage(ws);
  await nav(ws, '/orderle/play');
  await shot(ws, 'orderle-help');
  await pressEscape(ws);
  const tile = (i) => evalJs(ws, `document.querySelectorAll('[data-yk-board] [data-yk-tile]')[${i}].click()`);
  await tile(0); await sleep(150); await tile(1); await sleep(300);
  await shot(ws, 'orderle-game');
  // Solve it: the right order is the puzzle's own order (0, 1, 2, ...).
  for (let n = 0; n < 12 && !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))); n++) {
    const cur = await evalJs(ws, `JSON.parse(localStorage.getItem('yodoku_resume_v1')).orderle.s.current`);
    const p = cur.findIndex((v, i) => v !== i);
    if (p < 0) break;
    await tile(p); await sleep(150); await tile(cur.indexOf(p)); await sleep(500);
  }
  await shot(ws, 'orderle-win');
  await evalJs(ws, CLICK_IN_PANEL('Share'));
  await sleep(500);
  await shot(ws, 'orderle-share');
  await pressEscape(ws);
  await nav(ws, `/orderle/play?date=${await evalJs(ws, DAY_JS(-1))}`);
  await swapUntilResult(ws);
  await shot(ws, 'orderle-not-solved');
  await setViewport(ws, PHONE);
}

async function orderleWeb(ws) {
  await clearStorage(ws);
  await nav(ws, '/orderle/play');
  check('orderle web: not in app mode', !(await evalJs(ws, `document.documentElement.classList.contains('yk-app')`)));
  check('orderle web: layout header with Home link', await evalJs(ws, HAS('header a[href="/"]')));
  check('orderle web: no app top bar', !(await evalJs(ws, HAS('[data-yk-topbar]'))));
  check('orderle web: help button present', await evalJs(ws, HAS('[data-yk-help]')));
  await pageHealthy(ws, 'orderle web');

  // The ad place: only once the game is over, in the page under the board, never in the pop-up.
  await pressEscape(ws);
  check('orderle web: no ad place while playing', !(await evalJs(ws, HAS('[data-yk-ad]'))));
  const swaps = await swapUntilResult(ws);
  check('orderle web: result panel opens when over', swaps >= 0, `after ${swaps} swaps`);
  const ad = await evalJs(ws, `(() => { const a = document.querySelector('[data-yk-ad]'); if (!a) return null;
    const prev = a.previousElementSibling;
    return { slot: a.getAttribute('data-yk-ad'), inSheet: !!a.closest('[data-yk-sheet]'), underBoard: !!prev && prev.hasAttribute('data-yk-board'),
      adsInSheet: document.querySelectorAll('[data-yk-sheet] [data-ad-slot]').length }; })()`);
  check('orderle web: ad place in the page directly under the board, not in the pop-up',
    !!ad && ad.slot === 'orderle-results' && !ad.inSheet && ad.underBoard && ad.adsInSheet === 0, JSON.stringify(ad));
  await pressEscape(ws);
  check('orderle web: ad place stays when the panel closes', await evalJs(ws, HAS('[data-yk-ad="orderle-results"]')));
  await evalJs(ws, `[...document.querySelectorAll('[data-yk-board] button')].find((b) => b.textContent.trim() === 'See result')?.click()`);
  await sleep(450);

  // Share on the website: WhatsApp link and the copied text are the rule-8 text alone.
  const today = await evalJs(ws, DAY_JS(0));
  const want = await expectedShareText(ws, shareDate(today));
  await evalJs(ws, `(() => { window.__opened = null; window.__copied = null;
    window.open = (u) => { window.__opened = String(u); return null; };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      write: () => Promise.reject(new Error('blocked in this check')),
      writeText: async (t) => { window.__copied = t; } } });
    return true; })()`);
  await evalJs(ws, CLICK_IN_PANEL('Share'));
  await sleep(700);
  await evalJs(ws, CLICK_IN_PANEL('WhatsApp', true));
  await sleep(400);
  await evalJs(ws, CLICK_IN_PANEL('Copy', true));
  await sleep(700);
  const opened = await evalJs(ws, 'window.__opened');
  const waText = opened ? new URL(opened).searchParams.get('text') : null;
  check('orderle web share: WhatsApp text is exactly the 4-line rule-8 text', waText === want.text && want.streak >= 1, JSON.stringify(waText));
  const copied = await evalJs(ws, 'window.__copied');
  check('orderle web share: copied text is exactly the 4-line rule-8 text', copied === want.text, JSON.stringify(copied));
  await pageHealthy(ws, 'orderle web result');
}


// ── FERMI ───────────────────────────────────────────────────────────────────
const FERMI_ROWS = `document.querySelectorAll('[data-yk-board] [data-yk-guess]').length`;
const KEY_DOWN = (key, mods = {}) => `window.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: ${JSON.stringify(key)}, bubbles: true }, ${JSON.stringify(mods)}))); true`;
const CLICK_DECK = (label) => `(() => { const b = [...document.querySelectorAll('[data-yk-deck] button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`;
const TYPED = `(document.querySelector('[data-yk-typed]') || {}).textContent || ''`;

/** The strip says the band's own range in words: "Between A and B", or "A or more" / "B or less" while a side is open. */
async function fermiRange(ws) {
  const UNIT = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
  const num = (t) => { const m = t.trim().match(/^([\d.,e+-]+)(?: (thousand|million|billion|trillion))?$/); return m ? Number(m[1].replace(/,/g, '')) * (UNIT[m[2]] || 1) : NaN; };
  const RANGE = `((document.querySelector('[data-yk-strip] [data-yk-range]') || {}).textContent || '').trim()`;
  const STRIP_H = `(document.querySelector('[data-yk-strip]') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height`;
  const GEO = `(() => { const t = document.querySelector('[data-yk-typed]'); const d = document.querySelector('[data-yk-deck]'); return t && d ? { typedBottom: t.getBoundingClientRect().bottom, deckTop: d.getBoundingClientRect().top } : null; })()`;
  const guess = async (digits) => { for (const ch of digits) await evalJs(ws, KEY_DOWN(ch)); await evalJs(ws, KEY_DOWN('Enter')); await sleep(500); };
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['fermi'])); true`);
  await nav(ws, '/fermi/play');
  check('fermi range: no range line before any guess', (await evalJs(ws, RANGE)) === '');
  await guess('0.001');
  let r = await evalJs(ws, RANGE);
  const row = await evalJs(ws, `(document.querySelector('[data-yk-board] [data-yk-guess]') || {}).textContent || ''`);
  check('fermi range: a guess far too low says "... or more"', /Higher/.test(row) ? / or more$/.test(r) || /^Between /.test(r) : / or less$/.test(r) || /^Between /.test(r), `${r} / ${row}`);
  await guess('3');
  r = await evalJs(ws, RANGE);
  const rows = await evalJs(ws, `[...document.querySelectorAll('[data-yk-board] [data-yk-guess]')].map((g) => g.textContent)`);
  const m = r.match(/^Between (.+) and (.+)$/) || r.match(/^(.+) or (more|less)$/) || r.match(/^(About) (.+)$/);
  check('fermi range: the line reads Between / or more / or less', !!m, r);
  if (m && /^Between/.test(r)) {
    const lo = num(m[1]), hi = num(m[2]);
    check('fermi range: low is below high', lo < hi, `${lo} ${hi}`);
    const last = rows[rows.length - 1];
    check('fermi range: the range agrees with the last guess (3)', /Higher/.test(last) ? lo >= 3 * 0.9 : hi <= 3 * 1.1, `${r} / ${last}`);
  }
  const h = await evalJs(ws, STRIP_H);
  check('fermi range: strip still 36 px or less with a short range', h <= 36, String(h));
  const geo = await evalJs(ws, GEO);
  check('fermi range: typed number above the deck at 360 x 640', !!geo && geo.typedBottom <= geo.deckTop + 0.5, JSON.stringify(geo));
  await pageHealthy(ws, 'fermi range');
  for (const g of ['5', '7', '9', '11']) { if (await evalJs(ws, HAS('[data-yk-sheet="result"]'))) break; await guess(g); }
  check('fermi range: game over (set-up)', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  await pressEscape(ws);
  check('fermi range: no range line when the game is over', (await evalJs(ws, RANGE)) === '', await evalJs(ws, RANGE));
}

async function fermiApp(ws) {
  await clearStorage(ws);
  await nav(ws, '/fermi/play');
  check('fermi app mode detected', await evalJs(ws, `document.documentElement.classList.contains('yk-app')`));
  check('fermi help sheet shown on first visit', await evalJs(ws, HAS('[data-yk-sheet="help"]')));
  await pressEscape(ws);
  check('fermi has no text box', (await evalJs(ws, `document.querySelectorAll('input, textarea').length`)) === 0);
  check('fermi: old layout header gone', !(await evalJs(ws, HAS('button[aria-label="Menu"]'))));
  check('fermi: top bar present', await evalJs(ws, HAS('[data-yk-topbar]')));
  const tooSmall = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] button')].filter((b) => { const r = b.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((b) => b.textContent.trim())`);
  check('fermi: every deck button is at least 44 px', tooSmall.length === 0, tooSmall.join(','));
  const clipped = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] button')].filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent.trim())`);
  check('fermi: no deck button text cut off at 360 px', clipped.length === 0, clipped.join(','));
  // The typed number and the question stay above the deck on a small phone.
  const geo = await evalJs(ws, `(() => { const t = document.querySelector('[data-yk-typed]'); const d = document.querySelector('[data-yk-deck]');
    if (!t || !d) return null; return { typedBottom: t.getBoundingClientRect().bottom, deckTop: d.getBoundingClientRect().top }; })()`);
  check('fermi: typed number visible above the deck at 360 x 640', !!geo && geo.typedBottom <= geo.deckTop + 0.5, JSON.stringify(geo));
  await pageHealthy(ws, 'fermi first visit');

  const before = await evalJs(ws, TYPED);
  await evalJs(ws, KEY_DOWN('3', { ctrlKey: true }));
  await sleep(150);
  check('fermi: Ctrl+3 adds nothing to the typed number', (await evalJs(ws, TYPED)) === before, JSON.stringify(await evalJs(ws, TYPED)));
  await evalJs(ws, KEY_DOWN('3'));
  await sleep(150);
  check('fermi: key 3 shows in the typed number', (await evalJs(ws, TYPED)).includes('3'), JSON.stringify(await evalJs(ws, TYPED)));
  await evalJs(ws, KEY_DOWN('Enter'));
  await sleep(500);
  check('fermi: key 3 then Enter gives one guess row', (await evalJs(ws, FERMI_ROWS)) === 1, String(await evalJs(ws, FERMI_ROWS)));
  const row = await evalJs(ws, `(document.querySelector('[data-yk-board] [data-yk-guess]') || {}).textContent || ''`);
  check('fermi strip: one orange band and one dot after one guess', await evalJs(ws, `document.querySelectorAll('[data-yk-board] [data-yk-strip] [data-yk-band]').length === 1 && document.querySelectorAll('[data-yk-strip] [data-yk-dot]').length === 1`));
  const stripH = await evalJs(ws, `document.querySelector('[data-yk-strip]').getBoundingClientRect().height`);
  check('fermi strip: compact (36 px or less)', stripH <= 36, String(stripH));
  check('fermi: the guess row shows Higher or Lower', /(Higher ↑|Lower ↓)/.test(row), row);

  check('fermi: pad key 7', await evalJs(ws, CLICK_DECK('7')));
  check('fermi: pad key million', await evalJs(ws, CLICK_DECK('million')));
  check('fermi: pad shows 7 million', (await evalJs(ws, TYPED)).includes('7 million'), await evalJs(ws, TYPED));
  check('fermi: Guess button', await evalJs(ws, CLICK_DECK('Guess')));
  await sleep(500);
  check('fermi: pad guess gives a second row', (await evalJs(ws, FERMI_ROWS)) === 2, String(await evalJs(ws, FERMI_ROWS)));
  check('fermi strip: two dots after two guesses', (await evalJs(ws, `document.querySelectorAll('[data-yk-strip] [data-yk-dot]').length`)) === 2);
  const geo2 = await evalJs(ws, `(() => { const t = document.querySelector('[data-yk-typed]'); const d = document.querySelector('[data-yk-deck]');
    return { typedBottom: t.getBoundingClientRect().bottom, deckTop: d.getBoundingClientRect().top }; })()`);
  check('fermi: typed number still above the deck after two guesses', geo2.typedBottom <= geo2.deckTop + 0.5, JSON.stringify(geo2));
  check('fermi: pill counts tries left', /4 tries left/.test(await evalJs(ws, `document.querySelector('.yk-pill').textContent`)));

  // Enter on a focused control belongs to that control: ? opens help, no guess is made.
  const rowsBefore = await evalJs(ws, FERMI_ROWS);
  await evalJs(ws, `document.querySelector('[data-yk-help]').focus(); true`);
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' });
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await sleep(500);
  check('fermi: Enter on the focused ? button opens help and adds no guess',
    (await evalJs(ws, HAS('[data-yk-sheet="help"]'))) && (await evalJs(ws, FERMI_ROWS)) === rowsBefore, `rows ${rowsBefore} -> ${await evalJs(ws, FERMI_ROWS)}`);
  await pressEscape(ws);

  // Keys do nothing while the help sheet is open.
  await evalJs(ws, `document.querySelector('[data-yk-help]').click()`);
  await sleep(400);
  await evalJs(ws, KEY_DOWN('5'));
  await pressEscape(ws);
  check('fermi: keys ignored while a sheet is open', (await evalJs(ws, TYPED)) === before, JSON.stringify(await evalJs(ws, TYPED)));

  // Nothing typed, then Guess: a message, no row.
  await evalJs(ws, CLICK_DECK('Guess'));
  await sleep(300);
  check('fermi: empty Guess says so and adds no row', (await evalJs(ws, FERMI_ROWS)) === 2 && /number/i.test(await evalJs(ws, `(document.querySelector('.yk-feedback') || {}).textContent || ''`)));

  // Play to the end: result panel, done mark, See result.
  for (let i = 0; i < 6 && !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))); i++) {
    await evalJs(ws, KEY_DOWN('1')); await evalJs(ws, KEY_DOWN('Enter')); await sleep(500);
  }
  check('fermi: result panel opens when the game is over', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  const panel = await evalJs(ws, PANEL_TEXT);
  check('fermi panel: guess count in the result line', /(Solved in \d+ of 6 guesses|Not solved)/.test(panel), panel.slice(0, 160));
  check('fermi panel: explanation and Source link', await evalJs(ws, `((document.querySelector('[data-yk-sheet="result"] .yk-result__note') || {}).textContent || '').trim().length > 20`));
  check('fermi panel: no ad inside the pop-up', !(await evalJs(ws, HAS('[data-yk-sheet] [data-yk-ad]'))));
  const doneToday = JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(await evalJs(ws, DAY_JS(0))))));
  check('fermi: marked done for today', doneToday.includes('fermi'), JSON.stringify(doneToday));
  await pageHealthy(ws, 'fermi result panel');
  await pressEscape(ws);
  check('fermi: Escape closes the panel', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))));
  await evalJs(ws, KEY_DOWN('4'));
  check('fermi: finished board takes no more keys', (await evalJs(ws, FERMI_ROWS)) >= 6 || !(await evalJs(ws, HAS('[data-yk-typed]'))) || !(await evalJs(ws, TYPED)).includes('4'));
  await evalJs(ws, `[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'See result')?.click()`);
  await sleep(450);
  check('fermi: See result reopens the panel', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  check('fermi: Practice another starts a practice round', await evalJs(ws, CLICK_IN_PANEL('Practice another')));
  await sleep(700);
  check('fermi practice: fresh board with the number pad', (await evalJs(ws, FERMI_ROWS)) === 0 && await evalJs(ws, HAS('[data-yk-deck]')));
  await pageHealthy(ws, 'fermi practice');
}

async function fermiWeb(ws) {
  await clearStorage(ws);
  await nav(ws, '/fermi/play');
  check('fermi web: layout header with Home link', await evalJs(ws, HAS('header a[href="/"]')));
  check('fermi web: no text box', (await evalJs(ws, `document.querySelectorAll('input, textarea').length`)) === 0);
  await pressEscape(ws);
  await evalJs(ws, KEY_DOWN('5'));
  await evalJs(ws, KEY_DOWN('Enter'));
  await sleep(500);
  check('fermi web: key 5 then Enter gives one guess row', (await evalJs(ws, FERMI_ROWS)) === 1, String(await evalJs(ws, FERMI_ROWS)));
  for (const k of ['1', ',', '5', '0', '0']) await evalJs(ws, KEY_DOWN(k));
  await sleep(150);
  check('fermi web: typed comma stays a comma', (await evalJs(ws, TYPED)).includes('1,500'), JSON.stringify(await evalJs(ws, TYPED)));
  await evalJs(ws, KEY_DOWN('Enter'));
  await sleep(500);
  const lastRow = await evalJs(ws, `[...document.querySelectorAll('[data-yk-board] [data-yk-guess]')].pop()?.textContent || ''`);
  check('fermi web: 1,500 is read as 1.5 thousand, not 1.5', (await evalJs(ws, FERMI_ROWS)) === 2 && lastRow.includes('1.5 thousand'), lastRow);
  check('fermi web: no ad place while playing', !(await evalJs(ws, HAS('[data-yk-ad]'))));
  for (let i = 0; i < 6 && !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))); i++) {
    await evalJs(ws, KEY_DOWN('1')); await evalJs(ws, KEY_DOWN('Enter')); await sleep(500);
  }
  await pressEscape(ws);
  check('fermi web: ad place under the board once over', await evalJs(ws, `(() => { const a = document.querySelector('[data-yk-ad="fermi-results"]'); return !!a && !a.closest('[data-yk-sheet]') && a.previousElementSibling.hasAttribute('data-yk-board'); })()`));
  await pageHealthy(ws, 'fermi web');
}

/** Pictures to compare with the drawing: help, a few guesses, win panel. */
async function fermiShots(ws) {
  await setViewport(ws, { width: 390, height: 844 });
  await clearStorage(ws);
  await nav(ws, '/fermi/play');
  await shot(ws, 'fermi-help');
  await pressEscape(ws);
  for (const k of ['3', 'Enter', '7', 'Enter']) { await evalJs(ws, KEY_DOWN(k)); await sleep(300); }
  await evalJs(ws, KEY_DOWN('4'));
  await shot(ws, 'fermi-game');
  for (let i = 0; i < 6 && !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))); i++) {
    await evalJs(ws, KEY_DOWN('1')); await evalJs(ws, KEY_DOWN('Enter')); await sleep(500);
  }
  await shot(ws, 'fermi-result');
  await setViewport(ws, PHONE);
}

// ── Quiz Master ─────────────────────────────────────────────────────────────
const QZ_STATUS = `(document.querySelector('.yk-status__left') || {}).textContent || ''`;
const QZ_SEED = '{"lastDate":"2020-01-01","streak":5}';
const QZ_PICK = (i) => `(() => { const b = document.querySelectorAll('[data-yk-deck] [data-yk-opt]')[${i}]; if (!b) return false; b.click(); return true; })()`;
const QZ_NEXT = `(() => { const b = [...document.querySelectorAll('[data-yk-deck] button')].find((x) => /^(Next question|See result)/.test(x.textContent.trim())); if (!b || b.disabled) return false; b.click(); return true; })()`;

/** Answer A on every question until the last one is answered, then press See result. */
async function quizAnswerAll(ws, from = 1) {
  for (let n = from; n <= 10; n++) {
    await evalJs(ws, QZ_PICK(0));
    await sleep(250);
    await evalJs(ws, QZ_NEXT);
    await sleep(350);
  }
}

/** Keyboard only: A-D or 1-4 pick, Enter goes on; same guards as the other games; a held key skips nothing. */
async function quizKeys(ws) {
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['quiz'])); true`);
  await nav(ws, '/quiz/play');
  const Q = async () => (await evalJs(ws, QZ_STATUS)).trim();
  const PICKED = `[...document.querySelectorAll('[data-yk-deck] [data-yk-opt]')].map((b, i) => (/is-right|is-wrong/.test(b.className) ? i : -1)).filter((i) => i >= 0)`;
  check('quiz keys: starts on Question 1 of 10', (await Q()) === 'Question 1 of 10', await Q());
  await evalJs(ws, KEY_DOWN('Enter')); await sleep(200);
  check('quiz keys: Enter before an answer does nothing', (await Q()) === 'Question 1 of 10' && (await evalJs(ws, PICKED)).length === 0);
  await evalJs(ws, KEY_DOWN('a', { ctrlKey: true })); await sleep(200);
  check('quiz keys: Ctrl+A picks nothing', (await evalJs(ws, PICKED)).length === 0);
  await evalJs(ws, KEY_DOWN('b')); await sleep(200);
  check('quiz keys: B picks the second answer', JSON.stringify(await evalJs(ws, PICKED)) === '[1]', JSON.stringify(await evalJs(ws, PICKED)));
  await evalJs(ws, KEY_DOWN('c')); await sleep(200);
  check('quiz keys: a second letter cannot change the answer', JSON.stringify(await evalJs(ws, PICKED)) === '[1]');
  await evalJs(ws, KEY_DOWN('Enter', { repeat: true })); await sleep(200);
  check('quiz keys: a held-down Enter (repeat) does not move on', (await Q()) === 'Question 1 of 10', await Q());
  await evalJs(ws, KEY_DOWN('Enter')); await sleep(300);
  check('quiz keys: Enter goes on to Question 2', (await Q()) === 'Question 2 of 10', await Q());
  await evalJs(ws, KEY_DOWN('3', { repeat: true })); await sleep(200);
  check('quiz keys: a held-down number picks nothing', (await evalJs(ws, PICKED)).length === 0);
  await evalJs(ws, `document.querySelector('[data-yk-help]').click(); true`); await sleep(400);
  await evalJs(ws, KEY_DOWN('a')); await sleep(200);
  check('quiz keys: keys ignored while a sheet is open', (await evalJs(ws, PICKED)).length === 0);
  await pressEscape(ws);
  await evalJs(ws, KEY_DOWN('3')); await sleep(200);
  check('quiz keys: 3 picks the third answer', JSON.stringify(await evalJs(ws, PICKED)) === '[2]', JSON.stringify(await evalJs(ws, PICKED)));
  await evalJs(ws, `document.querySelector('[data-yk-help]').focus(); true`);
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' });
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await sleep(500);
  check('quiz keys: Enter on the focused ? button opens help and does not move on', (await evalJs(ws, HAS('[data-yk-sheet="help"]'))) && (await Q()) === 'Question 2 of 10', await Q());
  await pressEscape(ws);
  await evalJs(ws, `document.activeElement && document.activeElement.blur(); true`);
  for (let n = 2; n <= 10; n++) {
    if (n > 2) { await evalJs(ws, KEY_DOWN('1')); await sleep(150); }
    await evalJs(ws, KEY_DOWN('Enter')); await sleep(300);
  }
  check('quiz keys: Enter on the last question opens the result', await evalJs(ws, HAS('[data-yk-sheet="result"]')), await Q());
  await pageHealthy(ws, 'quiz keys');
}

async function quizApp(ws) {
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_quiz_streak', ${JSON.stringify(QZ_SEED)}); true`);
  await nav(ws, '/quiz/play');
  check('quiz app mode detected', await evalJs(ws, `document.documentElement.classList.contains('yk-app')`));
  check('quiz help sheet shown on first visit', await evalJs(ws, HAS('[data-yk-sheet="help"]')));
  await pressEscape(ws);
  check('quiz has no text box', (await evalJs(ws, `document.querySelectorAll('input, textarea').length`)) === 0);
  check('quiz: old layout header gone', !(await evalJs(ws, HAS('button[aria-label="Menu"]'))));
  check('quiz: top bar present', await evalJs(ws, HAS('[data-yk-topbar]')));
  check('quiz: page text has no Streak:', !/Streak:/.test(await evalJs(ws, 'document.body.innerText')));
  check('quiz: status reads Question 1 of 10', (await evalJs(ws, QZ_STATUS)).trim() === 'Question 1 of 10', await evalJs(ws, QZ_STATUS));
  check('quiz: pill starts at 0 right', /^0 right$/.test((await evalJs(ws, `document.querySelector('.yk-pill').textContent`)).trim()));
  check('quiz: four answer buttons A to D in the deck', (await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] [data-yk-opt]')].map((b) => b.querySelector('span').textContent.trim()).join('')`)) === 'ABCD');
  const small = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] button')].filter((b) => { const r = b.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((b) => b.textContent.trim())`);
  check('quiz: every deck button is at least 44 px', small.length === 0, small.join(','));
  const clipped = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] button')].filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent.trim())`);
  check('quiz: no deck button text cut off at 360 px', clipped.length === 0, clipped.join(','));
  const geo = await evalJs(ws, `(() => { const q = document.querySelector('.yk-card').getBoundingClientRect(); const d = document.querySelector('[data-yk-deck]').getBoundingClientRect(); return { cardTop: q.top, cardBottom: q.bottom, deckTop: d.top }; })()`);
  check('quiz: question card starts above the deck at 360 x 640', geo.cardTop < geo.deckTop - 60, JSON.stringify(geo));
  await pageHealthy(ws, 'quiz first visit');

  await evalJs(ws, QZ_PICK(0));
  await sleep(500);
  const expl = await evalJs(ws, `((document.querySelector('.yk-card [data-yk-explain]') || {}).textContent || '')`);
  check('quiz: answering A shows the answer strip inside the card', /the answer/i.test(expl), expl);
  check('quiz: the picked option is marked with a tick or cross', await evalJs(ws, `/[✓✗]/.test(document.querySelector('[data-yk-deck] [data-yk-opt]').textContent)`));
  check('quiz: all four options are locked after answering', await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] [data-yk-opt]')].every((b) => b.disabled)`));
  check('quiz: Next question button present and lime', await evalJs(ws, `(() => { const b = [...document.querySelectorAll('[data-yk-deck] button')].find((x) => /^Next question/.test(x.textContent.trim())); return !!b && !b.disabled && b.classList.contains('yk-btn--lime'); })()`));
  await pageHealthy(ws, 'quiz after one answer');
  check('quiz: Next question press', await evalJs(ws, QZ_NEXT));
  await sleep(400);
  check('quiz: status reads Question 2 of 10', (await evalJs(ws, QZ_STATUS)).trim() === 'Question 2 of 10', await evalJs(ws, QZ_STATUS));
  check('quiz: new question has no answer strip yet', !(await evalJs(ws, HAS('[data-yk-explain]'))));

  // Resume: leave in the middle and come back.
  await reload(ws);
  check('quiz: resume banner after leaving and returning', /Continued where you left off/.test(await evalJs(ws, 'document.body.innerText')));
  check('quiz: still on Question 2 of 10 after reload', (await evalJs(ws, QZ_STATUS)).trim() === 'Question 2 of 10', await evalJs(ws, QZ_STATUS));

  await quizAnswerAll(ws, 2);
  check('quiz: result panel opens after all 10 answers', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  const tag = await evalJs(ws, `((document.querySelector('[data-yk-sheet="result"] .yk-result__tag') || {}).textContent || '').trim()`);
  check('quiz panel: tag DONE', tag === 'DONE', tag);
  const line = await evalJs(ws, `((document.querySelector('[data-yk-sheet="result"] .yk-result__line') || {}).textContent || '').trim()`);
  check('quiz panel: result line "n of 10 right"', /^\d+ of 10 right$/.test(line), line);
  check('quiz panel: no ad inside the pop-up', !(await evalJs(ws, HAS('[data-yk-sheet] [data-yk-ad]'))));
  const doneToday = await evalJs(ws, DONE_FOR(DAY_JS(0)));
  check('quiz: marked done for today', doneToday.includes('quiz'), doneToday);
  check('quiz: quiz streak left alone', (await evalJs(ws, `localStorage.getItem('yodoku_quiz_streak')`)) === QZ_SEED, await evalJs(ws, `localStorage.getItem('yodoku_quiz_streak')`));
  check('quiz: page text still has no Streak:', !/Streak:/.test(await evalJs(ws, 'document.body.innerText')));
  await pageHealthy(ws, 'quiz result panel');
  await pressEscape(ws);
  check('quiz: Escape closes the panel', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))));
  check('quiz: See result reopens the panel', (await evalJs(ws, `(() => { const b = [...document.querySelectorAll('[data-yk-deck] button')].find((x) => x.textContent.trim() === 'See result'); if (!b) return false; b.click(); return true; })()`)) && await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  check('quiz: Play again starts a fresh quiz', await evalJs(ws, CLICK_IN_PANEL('Play again')));
  await sleep(500);
  check('quiz: fresh quiz is on Question 1 of 10', (await evalJs(ws, QZ_STATUS)).trim() === 'Question 1 of 10' && !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))));
  await pageHealthy(ws, 'quiz play again');
  // The quiz-only streak is gone: a seeded value must not show on the /quiz page.
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_quiz_streak', JSON.stringify({ lastDate: ${DAY_JS(0)}, streak: 5 })); true`);
  await nav(ws, '/quiz');
  const home = await evalJs(ws, 'document.body.innerText');
  check('quiz home: no quiz-only streak shown', !/streak:?\s*5|5\s*days?\s*(in a row|streak)|5-day/i.test(home), home.slice(0, 200));
  await pageHealthy(ws, 'quiz home');
}

async function quizWeb(ws) {
  await clearStorage(ws);
  await nav(ws, '/quiz/play');
  check('quiz web: layout header with Home link', await evalJs(ws, HAS('header a[href="/"]')));
  check('quiz web: no text box', (await evalJs(ws, `document.querySelectorAll('input, textarea').length`)) === 0);
  await pressEscape(ws);
  check('quiz web: no ad place while playing', !(await evalJs(ws, HAS('[data-yk-ad]'))));
  await quizAnswerAll(ws, 1);
  await pressEscape(ws);
  check('quiz web: ad place under the board once over', await evalJs(ws, `(() => { const a = document.querySelector('[data-yk-ad="quiz-results"]'); return !!a && !a.closest('[data-yk-sheet]') && a.previousElementSibling.hasAttribute('data-yk-board'); })()`));
  await pageHealthy(ws, 'quiz web');
}

/** Pictures to compare with the drawing: help, a wrong answer, win panel. */
async function quizShots(ws) {
  await setViewport(ws, { width: 390, height: 844 });
  await clearStorage(ws);
  await nav(ws, '/quiz/play');
  await shot(ws, 'quiz-help');
  await pressEscape(ws);
  await shot(ws, 'quiz-question');
  await evalJs(ws, QZ_PICK(0));
  await sleep(300);
  await shot(ws, 'quiz-answered');
  await evalJs(ws, QZ_NEXT);
  await quizAnswerAll(ws, 2);
  await shot(ws, 'quiz-result');
  await setViewport(ws, PHONE);
}

// ── Clear the String ────────────────────────────────────────────────────────
/** Today's puzzles, read from the data file (not from the app). */
function todayLetterMix() {
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const all = JSON.parse(readFileSync(new URL('../public/data/lettermix-puzzles.json', import.meta.url), 'utf8'));
  return { today, byLevel: Object.fromEntries(all.filter((p) => p.date === today).map((p) => [p.level, p])) };
}
const LM_TILES = `[...document.querySelectorAll('[data-yk-deck] [data-yk-letter]')]`;
const LM_STATUS_BTNS = `[...document.querySelectorAll('.yk-status button:not([data-yk-help])')].map((b) => b.textContent.trim()).join('|')`;
const LM_FEEDBACK = `(document.querySelector('.yk-feedback') || {}).textContent || ''`;
const LM_PILL = `document.querySelector('.yk-pill').textContent.trim()`;
const LM_STARS = `document.querySelectorAll('[data-yk-sheet="result"] .yk-star:not(.yk-star--empty)').length`;
/** The hard puzzle with the most letters among the free days (today and the six before). */
function bigHardLetterMix() {
  const all = JSON.parse(readFileSync(new URL('../public/data/lettermix-puzzles.json', import.meta.url), 'utf8'));
  const days = new Set();
  for (let i = 0; i < 7; i++) { const d = new Date(); d.setDate(d.getDate() - i); days.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); }
  return all.filter((p) => p.level === 'hard' && days.has(p.date)).sort((a, b) => b.scrambledLetters.length - a.scrambledLetters.length)[0];
}
/** The deck's two letter groups as the player sees them: names, letters in screen order, rows. */
const LM_SPLIT = `(() => {
  const name = (g) => g ? (g.getAttribute('aria-label') || (g.getAttribute('aria-labelledby') || '').split(' ').map((id) => (document.getElementById(id) || {}).textContent || '').join(' ')).trim() : null;
  const part = (k) => { const g = document.querySelector('[data-yk-deck] [data-yk-group="' + k + '"]'); if (!g) return null;
    const tiles = [...g.querySelectorAll('[data-yk-letter]')];
    const rows = {}; for (const b of tiles) { const t = b.offsetTop; rows[t] = (rows[t] || 0) + 1; }
    return { name: name(g), letters: tiles.map((b) => b.textContent.trim().toLowerCase()).join(''),
      rows: Object.keys(rows).map(Number).sort((a, b) => a - b).map((t) => rows[t]),
      small: tiles.filter((b) => { const r = b.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; }).length }; };
  const deck = document.querySelector('[data-yk-deck]').getBoundingClientRect();
  const grid = document.querySelector('.yk-ltiles');
  const all = [...document.querySelectorAll('[data-yk-deck] [data-yk-letter]')];
  return { v: part('vowels'), c: part('consonants'), all: all.length,
    sideways: !!grid && grid.scrollWidth > grid.clientWidth + 0.5,
    outside: all.filter((b) => { const r = b.getBoundingClientRect(); return r.left < deck.left - 0.5 || r.right > deck.right + 0.5; }).length };
})()`;
const LM_VOWELS = new Set('aeiou');
/** Vowels in one group, consonants (Y too) in the other, the puzzle's own order kept, no tile lost, nothing sideways. */
async function lmSplitChecks(ws, label, letters) {
  const s = await evalJs(ws, LM_SPLIT);
  const wantV = [...letters].filter((ch) => LM_VOWELS.has(ch)).join('');
  const wantC = [...letters].filter((ch) => !LM_VOWELS.has(ch)).join('');
  check(`${label}: two letter groups named Vowels and Consonants`, !!s.v && !!s.c && s.v.name === 'Vowels' && s.c.name === 'Consonants', JSON.stringify([s.v && s.v.name, s.c && s.c.name]));
  check(`${label}: every vowel tile is in the Vowels group, in the puzzle's order`, !!s.v && s.v.letters === wantV, `${s.v && s.v.letters} / want ${wantV}`);
  check(`${label}: every consonant tile (Y too) is in the Consonants group, in the puzzle's order`, !!s.c && s.c.letters === wantC, `${s.c && s.c.letters} / want ${wantC}`);
  check(`${label}: the tile total is unchanged`, s.all === letters.length && !!s.v && !!s.c && s.v.letters.length + s.c.letters.length === letters.length, `${s.all} of ${letters.length}`);
  const ragged = (g) => !g || g.rows.slice(0, -1).some((n) => n !== g.rows[0]) || g.rows[g.rows.length - 1] > g.rows[0];
  check(`${label}: in each group every row but the last is full`, !ragged(s.v) && !ragged(s.c), JSON.stringify([s.v && s.v.rows, s.c && s.c.rows]));
  check(`${label}: every tile at least 44 x 44`, !!s.v && !!s.c && s.v.small + s.c.small === 0, JSON.stringify([s.v && s.v.small, s.c && s.c.small]));
  check(`${label}: no tile sticks out sideways`, !s.sideways && s.outside === 0 && (await overflow(ws)) === false, JSON.stringify({ sideways: s.sideways, outside: s.outside }));
}
const typedLetters = async (ws) => (await evalJs(ws, `((document.querySelector('[data-yk-typed] .yk-ltyped__val') || {}).textContent || '')`)).length;

async function lettermixApp(ws) {
  const { today, byLevel } = todayLetterMix();
  const easy = byLevel.easy;
  const n = easy.solutionWords.length;
  await clearStorage(ws);
  await nav(ws, '/lettermix/play');
  check('lettermix app mode detected', await evalJs(ws, `document.documentElement.classList.contains('yk-app')`));
  check('lettermix help sheet shown on first visit', await evalJs(ws, HAS('[data-yk-sheet="help"]')));
  await pressEscape(ws);
  check('lettermix has no text box', (await evalJs(ws, `document.querySelectorAll('input, textarea').length`)) === 0);
  check('lettermix: old layout header gone', !(await evalJs(ws, HAS('button[aria-label="Menu"]'))));
  check('lettermix: top bar present', await evalJs(ws, HAS('[data-yk-topbar]')));
  check('lettermix: level chips Easy, Medium, Hard', (await evalJs(ws, LM_STATUS_BTNS)) === 'Easy|Medium|Hard', await evalJs(ws, LM_STATUS_BTNS));
  check(`lettermix: pill reads 0 of ${n} found`, (await evalJs(ws, LM_PILL)) === `0 of ${n} found`, await evalJs(ws, LM_PILL));
  check('lettermix: card tag HIDDEN WORDS', (await evalJs(ws, `document.querySelector('.yk-tag').textContent.trim()`)) === 'HIDDEN WORDS');
  check(`lettermix: ${n} empty slots, one per hidden word`, (await evalJs(ws, `document.querySelectorAll('.yk-card [data-yk-slot]').length`)) === n);
  const lens = await evalJs(ws, `[...document.querySelectorAll('.yk-card [data-yk-slot]')].map((s) => s.querySelectorAll('i').length).join(',')`);
  check('lettermix: each empty slot is as long as its word', lens === easy.solutionWords.map((w) => w.length).join(','), lens);
  check('lettermix: one tile per letter in the deck', (await evalJs(ws, `${LM_TILES}.length`)) === easy.scrambledLetters.length);
  await lmSplitChecks(ws, 'lettermix 360 x 640', easy.scrambledLetters);
  const names = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] .yk-actions button')].map((b) => b.textContent.trim()).join('|')`);
  check('lettermix: actions are Hint, ⌫, Submit', names === 'Hint|⌫|Submit', names);
  const tooSmall = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] button')].filter((b) => b.getBoundingClientRect().height < 43.5).map((b) => b.textContent.trim())`);
  check('lettermix: every deck button is at least 44 px tall', tooSmall.length === 0, tooSmall.join(','));
  const actionSmall = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] .yk-actions button, .yk-status button')].filter((b) => { const r = b.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((b) => b.textContent.trim())`);
  check('lettermix: action and level buttons are at least 44 x 44', actionSmall.length === 0, actionSmall.join(','));
  const clipped = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] button, .yk-status button')].filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent.trim())`);
  check('lettermix: no button text cut off at 360 px', clipped.length === 0, clipped.join(','));
  await pageHealthy(ws, 'lettermix first visit');

  // Tap three tiles, then ⌫ removes one.
  for (let i = 0; i < 3; i++) await evalJs(ws, `${LM_TILES}[${i}].click(); true`);
  await sleep(200);
  check('lettermix: three tapped tiles show three letters', (await typedLetters(ws)) === 3, JSON.stringify(await evalJs(ws, TYPED)));
  const geo = await evalJs(ws, `(() => { const t = document.querySelector('[data-yk-typed]'); const d = document.querySelector('[data-yk-deck]');
    return { typedBottom: t.getBoundingClientRect().bottom, deckTop: d.getBoundingClientRect().top }; })()`);
  check('lettermix: typed word visible above the deck at 360 x 640', geo.typedBottom <= geo.deckTop + 0.5, JSON.stringify(geo));
  check('lettermix: ⌫ press', await evalJs(ws, CLICK_DECK('⌫')));
  await sleep(150);
  check('lettermix: ⌫ removes one letter', (await typedLetters(ws)) === 2, JSON.stringify(await evalJs(ws, TYPED)));
  // The first two tiles are not a word.
  await evalJs(ws, CLICK_DECK('Submit'));
  await sleep(100);
  check('lettermix: Submit of a non-word shows a message strip', /word|recogni/i.test(await evalJs(ws, LM_FEEDBACK)), await evalJs(ws, LM_FEEDBACK));
  check('lettermix: Submit of a non-word shakes the board', await evalJs(ws, `document.querySelector('[data-yk-board]').classList.contains('yk-shake')`));
  check('lettermix: a non-word leaves the tiles in place', (await evalJs(ws, `${LM_TILES}.length`)) === easy.scrambledLetters.length);
  // One letter then Submit: too short.
  await evalJs(ws, CLICK_DECK('⌫')); await evalJs(ws, CLICK_DECK('⌫'));
  await evalJs(ws, `${LM_TILES}[0].click(); true`);
  await evalJs(ws, CLICK_DECK('Submit'));
  await sleep(300);
  check('lettermix: one letter then Submit says to pick more', /at least 2/i.test(await evalJs(ws, LM_FEEDBACK)), await evalJs(ws, LM_FEEDBACK));
  await evalJs(ws, CLICK_DECK('⌫'));

  // Physical keys: Ctrl+C types nothing, letters select tiles, Backspace removes.
  await evalJs(ws, KEY_DOWN('c', { ctrlKey: true }));
  await sleep(100);
  check('lettermix: Ctrl+C types nothing', (await typedLetters(ws)) === 0);
  await evalJs(ws, KEY_DOWN(easy.scrambledLetters[0]));
  await sleep(100);
  check('lettermix: a letter key selects a tile', (await typedLetters(ws)) === 1);
  await evalJs(ws, KEY_DOWN('Backspace'));
  await sleep(100);
  check('lettermix: Backspace key removes it', (await typedLetters(ws)) === 0);

  // Enter on a focused control belongs to that control: ? opens help, nothing is submitted.
  for (const ch of easy.solutionWords[0]) await evalJs(ws, KEY_DOWN(ch));
  await evalJs(ws, `document.querySelector('[data-yk-help]').focus(); true`);
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' });
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await sleep(500);
  check('lettermix: Enter on the focused ? button opens help and submits nothing',
    (await evalJs(ws, HAS('[data-yk-sheet="help"]'))) && (await evalJs(ws, LM_PILL)) === `0 of ${n} found` && (await evalJs(ws, `${LM_TILES}.length`)) === easy.scrambledLetters.length, await evalJs(ws, LM_PILL));
  await pressEscape(ws);
  for (let i = 0; i < easy.solutionWords[0].length; i++) await evalJs(ws, KEY_DOWN('Backspace'));
  await sleep(100);

  // Hint: one hint, shown in the card.
  check('lettermix: Hint press', await evalJs(ws, CLICK_DECK('Hint')));
  await sleep(400);
  check('lettermix: the hint stays in the card', /letter word/i.test(await evalJs(ws, `(document.querySelector('[data-yk-hint]') || {}).textContent || ''`)));

  // Keys do nothing while the help sheet is open.
  await evalJs(ws, `document.querySelector('[data-yk-help]').click()`);
  await sleep(400);
  await evalJs(ws, KEY_DOWN(easy.scrambledLetters[0]));
  await pressEscape(ws);
  check('lettermix: keys ignored while a sheet is open', (await typedLetters(ws)) === 0);

  // Win by typing every hidden word.
  for (const w of easy.solutionWords) {
    for (const ch of w) await evalJs(ws, KEY_DOWN(ch));
    await evalJs(ws, KEY_DOWN('Enter'));
    await sleep(350);
  }
  await sleep(400);
  check('lettermix: result panel opens when every word is found', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  const panel = await evalJs(ws, PANEL_TEXT);
  check('lettermix panel: tag SOLVED', /SOLVED/.test(panel));
  check('lettermix panel: result line with one hint', panel.includes(`All ${n} words found, 1 hint`), panel.slice(0, 200));
  check('lettermix panel: 2 stars after one hint', (await evalJs(ws, LM_STARS)) === 2);
  check('lettermix panel: Next level: Medium', await evalJs(ws, `[...document.querySelectorAll('[data-yk-sheet="result"] button')].some((b) => b.textContent.trim() === 'Next level: Medium')`));
  check('lettermix panel: no ad inside the pop-up', !(await evalJs(ws, HAS('[data-yk-sheet] [data-yk-ad]'))));
  const doneToday = JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today))));
  check('lettermix: marked done for today', doneToday.includes('lettermix'), JSON.stringify(doneToday));
  const stored = JSON.parse((await evalJs(ws, `localStorage.getItem('yodoku_lettermix_completed')`)) || '{}')[`lettermix_${today}_easy`];
  check('lettermix: completion keeps the hint count', !!stored && stored.hintsUsed === 1 && stored.words.length >= n, JSON.stringify(stored));
  await pageHealthy(ws, 'lettermix result panel');
  await pressEscape(ws);
  check('lettermix: Escape closes the panel', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))));
  check('lettermix: See result reopens the panel', (await evalJs(ws, `(() => { const b = [...document.querySelectorAll('[data-yk-deck] button')].find((x) => x.textContent.trim() === 'See result'); if (!b) return false; b.click(); return true; })()`)) && await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  await evalJs(ws, CLICK_IN_PANEL('Next level: Medium'));
  await sleep(1500);
  check('lettermix: Next level opens Medium', /medium/.test(await evalJs(ws, 'location.pathname')) && (await evalJs(ws, LM_PILL)).startsWith('0 of '), await evalJs(ws, LM_PILL));
  check('lettermix: Medium starts a fresh board with tiles', (await evalJs(ws, `${LM_TILES}.length`)) === byLevel.medium.scrambledLetters.length);
  await pageHealthy(ws, 'lettermix medium');
  // Reopening the won level shows its panel again, hints kept.
  await nav(ws, '/lettermix/play');
  check('lettermix: reopening the won Easy level shows the panel with 2 stars', (await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && (await evalJs(ws, LM_STARS)) === 2);
  await pageHealthy(ws, 'lettermix reopened');

  // Stuck: leftover letters that make no word.
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['lettermix'])); localStorage.setItem('yodoku_resume_v1', JSON.stringify({ 'lettermix:easy': { d: ${JSON.stringify(today)}, t: Date.now(), s: { foundWords: ['zzz'], letters: ['q', 'q'], hintsUsed: 0 } } })); true`);
  await nav(ws, '/lettermix/play');
  const tag = await evalJs(ws, `((document.querySelector('[data-yk-sheet="result"] .yk-result__tag') || {}).textContent || '').trim()`);
  check('lettermix stuck: panel opens with tag STUCK and 0 stars', tag === 'STUCK' && (await evalJs(ws, LM_STARS)) === 0, `${tag} / ${(await evalJs(ws, PANEL_TEXT)).slice(0, 120)}`);
  check('lettermix stuck: not marked done', !JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today)))).includes('lettermix'));
  check('lettermix stuck: Try again restarts the puzzle', await evalJs(ws, CLICK_IN_PANEL('Try again')));
  await sleep(500);
  check('lettermix stuck: fresh board after Try again', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && (await evalJs(ws, `${LM_TILES}.length`)) === easy.scrambledLetters.length && (await evalJs(ws, LM_PILL)) === `0 of ${n} found`);
  await pageHealthy(ws, 'lettermix stuck');

  // Old data: a completion saved before this update has no hint count.
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['lettermix'])); localStorage.setItem('yodoku_lettermix_completed', JSON.stringify({ ${JSON.stringify(`lettermix_${today}_easy`)}: { words: ${JSON.stringify(easy.solutionWords)} } })); true`);
  await nav(ws, '/lettermix/play');
  check('lettermix old data: panel opens', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  check('lettermix old data: 3 filled stars', (await evalJs(ws, LM_STARS)) === 3);
  check('lettermix old data: counted as done today', JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today)))).includes('lettermix'));
  await pageHealthy(ws, 'lettermix old data');
}

/** The longest hard string: the letters get the free room, then scroll with a cue. */
async function lettermixHard(ws) {
  const big = bigHardLetterMix();
  const word = big.solutionWords[0];
  const GRID = `document.querySelector('.yk-ltiles')`;
  const FULL_ROWS = `(() => { const g = ${GRID}.getBoundingClientRect(); return new Set([...document.querySelectorAll('[data-yk-letter]')].filter((b) => { const r = b.getBoundingClientRect(); return r.top >= g.top - 0.5 && r.bottom <= g.bottom + 0.5; }).map((b) => b.offsetTop)).size; })()`;
  const GEO = `(() => { const t = document.querySelector('[data-yk-typed]').getBoundingClientRect(); const d = document.querySelector('[data-yk-deck]').getBoundingClientRect(); return { typedBottom: t.bottom, deckTop: d.top }; })()`;
  for (const [vp, label] of [[PHONE, '360 x 640'], [{ width: 390, height: 844 }, '390 x 844']]) {
    await setViewport(ws, vp);
    await clearStorage(ws);
    await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['lettermix'])); true`);
    await nav(ws, `/lettermix/play/${big.date}/hard`);
    check(`lettermix hard ${label}: board loaded with every tile`, (await evalJs(ws, `${LM_TILES}.length`)) === big.scrambledLetters.length, `${big.date} ${big.scrambledLetters.length}`);
    await lmSplitChecks(ws, `lettermix hard ${label}`, big.scrambledLetters);
    for (const ch of word.slice(0, 4)) await evalJs(ws, KEY_DOWN(ch));
    await sleep(300);
    const geo = await evalJs(ws, GEO);
    check(`lettermix hard ${label}: typed word above the deck`, geo.typedBottom <= geo.deckTop + 0.5, JSON.stringify(geo));
    const rows = await evalJs(ws, FULL_ROWS);
    check(`lettermix hard ${label}: at least 3 full rows of tiles visible`, rows >= 3, String(rows));
    const small = await evalJs(ws, `${LM_TILES}.filter((b) => b.getBoundingClientRect().height < 43.5).length`);
    check(`lettermix hard ${label}: every tile at least 44 px tall`, small === 0, String(small));
    check(`lettermix hard ${label}: the grid scrolls and the More letters cue shows`, (await evalJs(ws, `${GRID}.scrollHeight > ${GRID}.clientHeight + 4`)) && await evalJs(ws, HAS('[data-yk-more]')));
    if (vp.width === 390) check('lettermix hard 390 x 844: no empty gap over 48 px above the deck', geo.deckTop - geo.typedBottom <= 48, JSON.stringify(geo));
    if (vp.width === 390) {
      // The board grows without a React re-render: the grid's room must follow, both ways.
      const MAXH = `parseInt(${GRID}.style.maxHeight, 10)`;
      const FRAMES = `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`;
      const before = await evalJs(ws, MAXH);
      await evalJs(ws, `(() => { const d = document.createElement('div'); d.id = '__probe'; d.style.height = '120px'; document.querySelector('[data-yk-board]').appendChild(d); return true; })()`);
      await evalJs(ws, FRAMES); await sleep(300);
      const during = await evalJs(ws, MAXH);
      const geoDuring = await evalJs(ws, GEO);
      check('lettermix hard 390 x 844: grid room shrinks when the board grows without a re-render', during <= before - 100, `${before} -> ${during}`);
      check('lettermix hard 390 x 844: typed word still above the deck while the board is taller', geoDuring.typedBottom <= geoDuring.deckTop + 0.5, JSON.stringify(geoDuring));
      await evalJs(ws, `document.getElementById('__probe').remove(); true`);
      await evalJs(ws, FRAMES); await sleep(300);
      const after = await evalJs(ws, MAXH);
      check('lettermix hard 390 x 844: grid room grows back when the board shrinks', after === before, `${during} -> ${after}`);
    }
    await evalJs(ws, `${GRID}.scrollTop = ${GRID}.scrollHeight; true`);
    await sleep(400);
    check(`lettermix hard ${label}: scrolling reaches the last tile`, await evalJs(ws, `(() => { const g = ${GRID}.getBoundingClientRect(); const t = ${LM_TILES}.pop().getBoundingClientRect(); return t.bottom <= g.bottom + 0.5 && t.top >= g.top - 0.5; })()`));
    check(`lettermix hard ${label}: the cue is gone at the end`, !(await evalJs(ws, HAS('[data-yk-more]'))));
    await pageHealthy(ws, `lettermix hard ${label}`);
  }
  await setViewport(ws, PHONE);
  // A group whose letters are all used up keeps its name and says so, instead of vanishing or collapsing.
  const today = todayLetterMix().today;
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['lettermix'])); localStorage.setItem('yodoku_resume_v1', JSON.stringify({ 'lettermix:easy': { d: ${JSON.stringify(today)}, t: Date.now(), s: { foundWords: ['zzz'], letters: ['t', 'r', 'y', 's', 'h'], hintsUsed: 0 } } })); true`);
  await nav(ws, '/lettermix/play');
  const empty = await evalJs(ws, `(() => { const g = document.querySelector('[data-yk-deck] [data-yk-group="vowels"]'); const c = document.querySelector('[data-yk-deck] [data-yk-group="consonants"]');
    const n = g && g.querySelector('[data-yk-none]'); return { tiles: g ? g.querySelectorAll('[data-yk-letter]').length : -1, none: n ? n.textContent.trim() : '', h: n ? n.getBoundingClientRect().height : 0, cons: c ? c.querySelectorAll('[data-yk-letter]').length : -1 }; })()`);
  check('lettermix: an emptied Vowels group stays, with a "none left" note as tall as a tile', empty.tiles === 0 && /none left/i.test(empty.none) && empty.h >= 43.5 && empty.cons === 5, JSON.stringify(empty));
  await pageHealthy(ws, 'lettermix emptied group');
}

/** Narrow phones: seven tile columns from 360 px up, the action row as before, wide screens untouched. */
async function lettermixNarrow(ws) {
  const { byLevel } = todayLetterMix();
  const big = bigHardLetterMix();
  const VOW = (p) => [...p.scrambledLetters].filter((ch) => LM_VOWELS.has(ch)).length;
  const bestRows = (p, cols) => { const v = VOW(p), c = p.scrambledLetters.length - v; let best = Infinity;
    for (let a = 1; a < cols; a++) best = Math.min(best, Math.max(Math.ceil(v / a), Math.ceil(c / (cols - a)))); return best; };
  const STATE = `(() => { const tracks = (k) => getComputedStyle(document.querySelector('[data-yk-group="' + k + '"] .yk-lgroup__tiles')).gridTemplateColumns.split(' ').length;
    const g = document.querySelector('.yk-ltiles'); const rows = new Set([...document.querySelectorAll('[data-yk-letter]')].map((b) => b.offsetTop)).size;
    const d = document.querySelector('[data-yk-deck]').getBoundingClientRect(); const a = document.querySelector('[data-yk-deck] .yk-actions').getBoundingClientRect();
    const t = document.querySelector('[data-yk-typed]').getBoundingClientRect();
    return { cols: tracks('vowels') + tracks('consonants'), rows, hidden: g.scrollHeight > g.clientHeight + 4, more: !!document.querySelector('[data-yk-more]'),
      actLeft: Math.round(a.left - d.left), actRight: Math.round(d.right - a.right), deckTop: Math.round(d.top), typedBottom: t.bottom, deckTopExact: d.top }; })()`;
  for (const [vp, label, cols] of [[{ width: 360, height: 712 }, '360 x 712', 7], [{ width: 384, height: 760 }, '384 x 760', 7], [{ width: 411, height: 891 }, '411 x 891', 7], [PHONE, '360 x 640', 7]]) {
    await setViewport(ws, vp);
    for (const [p, lvl] of [[byLevel.easy, 'easy'], [big, 'hard']]) {
      await clearStorage(ws);
      await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['lettermix'])); true`);
      await nav(ws, lvl === 'easy' ? '/lettermix/play' : `/lettermix/play/${p.date}/hard`);
      const st = await evalJs(ws, STATE);
      const want = bestRows(p, cols);
      check(`lettermix narrow ${label} ${lvl}: ${cols} tile columns in all`, st.cols === cols, JSON.stringify(st));
      check(`lettermix narrow ${label} ${lvl}: ${want} rows (the fewest ${cols} columns allow)`, st.rows === want, `${st.rows} rows`);
      if (label === '360 x 712' && lvl === 'easy' && want <= 3) check('lettermix narrow 360 x 712 easy: nothing hidden, no More letters cue', !st.hidden && !st.more, JSON.stringify(st));
      check(`lettermix narrow ${label} ${lvl}: Hint / ⌫ / Submit row keeps its 16 px sides`, st.actLeft === 16 && st.actRight === 16, JSON.stringify(st));
      await lmSplitChecks(ws, `lettermix narrow ${label} ${lvl}`, p.scrambledLetters);
      for (const ch of p.solutionWords[0].slice(0, 3)) await evalJs(ws, KEY_DOWN(ch));
      await sleep(300);
      const after = await evalJs(ws, STATE);
      check(`lettermix narrow ${label} ${lvl}: no jump while typing, typed word above the deck`, after.deckTop === st.deckTop && after.typedBottom <= after.deckTopExact + 0.5, JSON.stringify([st.deckTop, after.deckTop, after.typedBottom]));
      await pageHealthy(ws, `lettermix narrow ${label} ${lvl}`);
    }
  }
  await setViewport(ws, PHONE);
}

async function lettermixWeb(ws) {
  const easy = todayLetterMix().byLevel.easy;
  await clearStorage(ws);
  await nav(ws, '/lettermix/play');
  check('lettermix web: layout header with Home link', await evalJs(ws, HAS('header a[href="/"]')));
  check('lettermix web: no text box', (await evalJs(ws, `document.querySelectorAll('input, textarea').length`)) === 0);
  await pressEscape(ws);
  await evalJs(ws, KEY_DOWN(easy.scrambledLetters[0]));
  await sleep(150);
  check('lettermix web: a letter key selects a tile', (await typedLetters(ws)) === 1);
  check('lettermix web: Menu opens', await evalJs(ws, `(() => { const m = document.querySelector('button[aria-label="Menu"]'); if (!m) return false; m.click(); return true; })()`));
  await sleep(400);
  check('lettermix web: Menu still lists Reset puzzle', await evalJs(ws, `[...document.querySelectorAll('nav button')].some((b) => b.textContent.trim() === 'Reset puzzle')`));
  await evalJs(ws, `[...document.querySelectorAll('nav button')].find((b) => b.textContent.trim() === 'Reset puzzle')?.click(); true`);
  await sleep(300);
  check('lettermix web: Reset puzzle empties the typed word', (await typedLetters(ws)) === 0);
  check('lettermix web: no ad place (this game has none)', !(await evalJs(ws, HAS('[data-yk-ad]'))));
  await pageHealthy(ws, 'lettermix web');
}

/** Pictures to compare with the drawing: help, a hint and a typed word, win panel, hard. */
async function lettermixShots(ws) {
  const { byLevel } = todayLetterMix();
  const easy = byLevel.easy;
  await setViewport(ws, { width: 390, height: 844 });
  await clearStorage(ws);
  await nav(ws, '/lettermix/play');
  await shot(ws, 'lettermix-help');
  await pressEscape(ws);
  for (const ch of easy.solutionWords[0]) await evalJs(ws, KEY_DOWN(ch));
  await evalJs(ws, KEY_DOWN('Enter'));
  await sleep(300);
  await evalJs(ws, CLICK_DECK('Hint'));
  await sleep(300);
  for (const ch of easy.solutionWords[1].slice(0, 3)) await evalJs(ws, KEY_DOWN(ch));
  await shot(ws, 'lettermix-game');
  for (const ch of easy.solutionWords[1].slice(3)) await evalJs(ws, KEY_DOWN(ch));
  await evalJs(ws, KEY_DOWN('Enter'));
  await sleep(350);
  for (const w of easy.solutionWords.slice(2)) {
    for (const ch of w) await evalJs(ws, KEY_DOWN(ch));
    await evalJs(ws, KEY_DOWN('Enter'));
    await sleep(350);
  }
  await shot(ws, 'lettermix-result');
  const big = bigHardLetterMix();
  await nav(ws, `/lettermix/play/${big.date}/hard`);
  for (const ch of big.solutionWords[0].slice(0, 4)) await evalJs(ws, KEY_DOWN(ch));
  await shot(ws, 'lettermix-hard');
  await setViewport(ws, PHONE);
  await nav(ws, `/lettermix/play/${big.date}/hard`);
  for (const ch of big.solutionWords[0].slice(0, 4)) await evalJs(ws, KEY_DOWN(ch));
  await shot(ws, 'lettermix-hard-360');
  await setViewport(ws, PHONE);
}

// ── Change by One ───────────────────────────────────────────────────────────
const CBO_PILL = `document.querySelector('.yk-pill').textContent.trim()`;
const CBO_CHIPS = `[...document.querySelectorAll('.yk-cchips button')].map((b) => b.textContent.trim()).join('|')`;
const CBO_GOAL = `((document.querySelector('[data-yk-goal]') || {}).textContent || '').trim()`;
const CBO_KEYS = `[...document.querySelectorAll('[data-yk-deck] .osk-key')].map((b) => b.textContent.trim())`;
const CBO_ACTIONS = `[...document.querySelectorAll('[data-yk-deck] .yk-actions button')].map((b) => b.textContent.trim()).join('|')`;
const CBO_FEEDBACK = `(document.querySelector('.yk-feedback') || {}).textContent || ''`;
const CBO_CHAIN = `[...document.querySelectorAll('[data-yk-row]')].map((r) => r.textContent.trim())`;
const CBO_HINTS = `(document.querySelector('[data-yk-hint]') || {}).textContent || ''`;
/** A tap on an on-screen key: these keys act on pointerdown, so a click would do nothing (see verify-player-wishlist.mjs). */
const KEY_PD = (label) => `(() => { const b = [...document.querySelectorAll('[data-yk-deck] .osk-key')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch' })); return true; })()`;
const cboChip = (len) => `(() => { const b = [...document.querySelectorAll('.yk-cchips button')].find((x) => x.textContent.trim() === '${len}'); if (!b) return false; b.click(); return true; })()`;
const cboTypedText = async (ws) => ((await evalJs(ws, TYPED)) || '').trim();
async function cboTapWord(ws, word) { for (const ch of word.toUpperCase()) await evalJs(ws, KEY_PD(ch)); await sleep(150); }
async function cboKeyWord(ws, word) { for (const ch of word) await evalJs(ws, KEY_DOWN(ch)); await sleep(150); }
const CBO_MAX = { 4: 10, 5: 12, 6: 12, 7: 14 };
const CBO_WORDS = () => JSON.parse(readFileSync(new URL('../public/words-cbo.json', import.meta.url), 'utf8'));
const cboOptimal = (len, start, end) => {
  const pairs = JSON.parse(readFileSync(new URL(`../public/cbo-pairs-${len}.json`, import.meta.url), 'utf8'));
  return pairs.find((p) => p.start_word === start && p.end_word === end).optimal_steps;
};
const oneApart = (a, b) => a.length === b.length && [...a].filter((c, i) => c !== b[i]).length === 1;
/** Today's four ladders, read off the screen by tapping each length chip. */
async function cboReadGoals(ws) {
  const goals = {};
  for (const len of [4, 5, 6, 7]) {
    await evalJs(ws, cboChip(len));
    await sleep(250);
    const [start, end] = (await evalJs(ws, CBO_GOAL)).toLowerCase().split('→').map((s) => s.trim());
    goals[len] = { start, end };
  }
  await evalJs(ws, cboChip(4));
  await sleep(250);
  return goals;
}
/** The saved game for today as the page keeps it; `won` lists the lengths already solved, `oneBefore` puts the 4-letter ladder one move from the end. */
function cboSeed(today, goals, { won = [], oneBefore = false } = {}) {
  const words = CBO_WORDS();
  const puzzles = [4, 5, 6, 7].map((len) => {
    const { start, end } = goals[len];
    const base = { length: len, start_word: start, end_word: end, maxMoves: CBO_MAX[len], optimal_steps: cboOptimal(len, start, end), errors: [] };
    if (won.includes(len)) return { ...base, currentWord: end, wordChain: [start, end], moves: 5, status: 'won' };
    if (oneBefore && len === 4) {
      const nb = words['4'].find((w) => w !== start && w !== end && oneApart(w, end));
      return { ...base, currentWord: nb, wordChain: [start, nb], moves: 1, status: 'playing' };
    }
    return { ...base, currentWord: start, wordChain: [start], moves: 0, status: 'not_started' };
  });
  return JSON.stringify({ date: today, puzzles });
}

async function changebyoneApp(ws) {
  const today = await evalJs(ws, DAY_JS(0));
  await clearStorage(ws);
  await nav(ws, '/changebyone/play');
  check('changebyone app mode detected', await evalJs(ws, `document.documentElement.classList.contains('yk-app')`));
  check('changebyone help sheet shown on first visit', await evalJs(ws, HAS('[data-yk-sheet="help"]')));
  await pressEscape(ws);
  check('changebyone has no text box', (await evalJs(ws, `document.querySelectorAll('input, textarea').length`)) === 0);
  check('changebyone: old layout header gone', !(await evalJs(ws, HAS('button[aria-label="Menu"]'))));
  check('changebyone: top bar present', await evalJs(ws, HAS('[data-yk-topbar]')));
  check('changebyone: length chips 4, 5, 6, 7', (await evalJs(ws, CBO_CHIPS)) === '4|5|6|7', await evalJs(ws, CBO_CHIPS));
  check('changebyone: pill reads 0 of 10 moves', (await evalJs(ws, CBO_PILL)) === '0 of 10 moves', await evalJs(ws, CBO_PILL));
  check('changebyone: card tag 4 LETTERS', (await evalJs(ws, `document.querySelector('.yk-tag').textContent.trim()`)) === '4 LETTERS');
  check('changebyone: goal reads START → END', /^[A-Z]{4} → [A-Z]{4}$/.test(await evalJs(ws, CBO_GOAL)), await evalJs(ws, CBO_GOAL));
  const keys = await evalJs(ws, CBO_KEYS);
  check('changebyone: keyboard has 26 letters and ⌫ but no Enter key', keys.length === 27 && keys.includes('⌫') && !keys.some((k) => /^(ENTER|GO)$/.test(k)), keys.join(''));
  check('changebyone: actions are Hint, Enter', (await evalJs(ws, CBO_ACTIONS)) === 'Hint|Enter', await evalJs(ws, CBO_ACTIONS));
  const small = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] button, .yk-status button')].filter((b) => b.getBoundingClientRect().height < 43.5).map((b) => b.textContent.trim()).join(',')`);
  check('changebyone: every deck and chip button is at least 44 px tall', small === '', small);
  const narrow = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] .yk-actions button, .yk-status button')].filter((b) => b.getBoundingClientRect().width < 43.5).map((b) => b.textContent.trim()).join(',')`);
  check('changebyone: action and chip buttons are at least 44 x 44', narrow === '', narrow);
  await pageHealthy(ws, 'changebyone first visit');

  // Tapping keys (pointerdown) fills the typed row.
  const goals = await cboReadGoals(ws);
  const start = goals[4].start;
  await cboTapWord(ws, 'qwer');
  check('changebyone: four tapped keys show QWER', (await cboTypedText(ws)) === 'QWER', await cboTypedText(ws));
  const geo = await evalJs(ws, `(() => { const t = document.querySelector('[data-yk-typed]'); const d = document.querySelector('[data-yk-deck]');
    return { typedBottom: t.getBoundingClientRect().bottom, deckTop: d.getBoundingClientRect().top }; })()`);
  check('changebyone: typed row visible above the deck at 360 x 640', geo.typedBottom <= geo.deckTop + 0.5, JSON.stringify(geo));
  await cboTapWord(ws, 't');
  check('changebyone: a fifth key adds nothing to a four-letter ladder', (await cboTypedText(ws)) === 'QWER');
  check('changebyone: ⌫ press', await evalJs(ws, KEY_PD('⌫')));
  await sleep(150);
  check('changebyone: ⌫ removes one letter', (await cboTypedText(ws)) === 'QWE', await cboTypedText(ws));
  await cboTapWord(ws, 'r');

  // A non-word, then a real word that changes two letters.
  await evalJs(ws, CLICK_DECK('Enter'));
  await sleep(120);
  check('changebyone: a non-word shows a message strip', /word/i.test(await evalJs(ws, CBO_FEEDBACK)), await evalJs(ws, CBO_FEEDBACK));
  check('changebyone: a non-word shakes the board', await evalJs(ws, `document.querySelector('[data-yk-board]').classList.contains('yk-shake')`));
  await sleep(250);
  check('changebyone: the typed row clears after Enter', (await cboTypedText(ws)) === '');
  check('changebyone: a non-word costs no move', (await evalJs(ws, CBO_PILL)) === '0 of 10 moves');
  const far = CBO_WORDS()['4'].find((w) => [...w].filter((c, i) => c !== start[i]).length >= 2);
  await cboTapWord(ws, far);
  await evalJs(ws, CLICK_DECK('Enter'));
  await sleep(300);
  check('changebyone: two letters changed says exactly one', /one letter/i.test(await evalJs(ws, CBO_FEEDBACK)), await evalJs(ws, CBO_FEEDBACK));

  // Physical keys.
  await evalJs(ws, KEY_DOWN('c', { ctrlKey: true }));
  await sleep(100);
  check('changebyone: Ctrl+C types nothing', (await cboTypedText(ws)) === '');
  await cboKeyWord(ws, 'a');
  check('changebyone: a letter key types it', (await cboTypedText(ws)) === 'A');
  await evalJs(ws, KEY_DOWN('Backspace'));
  await sleep(100);
  check('changebyone: Backspace key removes it', (await cboTypedText(ws)) === '');
  await cboKeyWord(ws, 'qwer');
  await evalJs(ws, `document.querySelector('[data-yk-help]').focus(); true`);
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' });
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await sleep(500);
  check('changebyone: Enter on the focused ? button opens help and submits nothing',
    (await evalJs(ws, HAS('[data-yk-sheet="help"]'))) && (await cboTypedText(ws)) === 'QWER', await cboTypedText(ws));
  await evalJs(ws, KEY_DOWN('x'));
  await pressEscape(ws);
  check('changebyone: keys ignored while a sheet is open', (await cboTypedText(ws)) === 'QWER', await cboTypedText(ws));
  for (let i = 0; i < 4; i++) await evalJs(ws, KEY_DOWN('Backspace'));
  await sleep(100);

  // Start over: absent-or-disabled before a move, works after one, absent on a solved ladder.
  const SO = `document.querySelector('[data-yk-startover]')`;
  check('changebyone: Start over is disabled before any move', await evalJs(ws, `!!${SO} && ${SO}.disabled`));
  check('changebyone: Start over is at least 44 x 44', await evalJs(ws, `(() => { const r = ${SO}.getBoundingClientRect(); return r.width >= 43.5 && r.height >= 43.5; })()`));
  await evalJs(ws, `localStorage.setItem('cbo_daily_${today}', ${JSON.stringify(cboSeed(today, goals, { oneBefore: true }))}); true`);
  await nav(ws, '/changebyone/play');
  check('changebyone: Start over is enabled after a move', await evalJs(ws, `!!${SO} && !${SO}.disabled`));
  await evalJs(ws, `${SO}.click(); true`);
  await sleep(300);
  check('changebyone: Start over puts the ladder back to the start word', (await evalJs(ws, CBO_PILL)) === '0 of 10 moves' && (await evalJs(ws, CBO_CHAIN)).join() === goals[4].start.toUpperCase(), JSON.stringify(await evalJs(ws, CBO_CHAIN)));
  check('changebyone: Start over is disabled again at the start', await evalJs(ws, `${SO}.disabled`));

  // Hint.
  check('changebyone: Hint press', await evalJs(ws, CLICK_DECK('Hint')));
  await sleep(500);
  check('changebyone: the hint shows in the card', /letter/i.test(await evalJs(ws, CBO_HINTS)), await evalJs(ws, CBO_HINTS));

  // Win: the 4-letter ladder one move from its end.
  await evalJs(ws, `localStorage.setItem('cbo_daily_${today}', ${JSON.stringify(cboSeed(today, goals, { oneBefore: true }))}); true`);
  await nav(ws, '/changebyone/play');
  check('changebyone: a saved game shows its moves in the pill', (await evalJs(ws, CBO_PILL)) === '1 of 10 moves', await evalJs(ws, CBO_PILL));
  check('changebyone: the ladder rows show the saved chain', (await evalJs(ws, CBO_CHAIN)).length === 2, JSON.stringify(await evalJs(ws, CBO_CHAIN)));
  await cboKeyWord(ws, goals[4].end);
  await evalJs(ws, KEY_DOWN('Enter'));
  await sleep(900);
  const best = cboOptimal(4, goals[4].start, goals[4].end);
  check('changebyone: result panel opens when the ladder is solved', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  const panel = await evalJs(ws, PANEL_TEXT);
  check('changebyone panel: tag SOLVED', /SOLVED/.test(panel));
  check('changebyone panel: result line', panel.includes(`Solved in 2 moves (best ${best})`), panel.slice(0, 200));
  check('changebyone panel: 3 stars', (await evalJs(ws, LM_STARS)) === 3, String(await evalJs(ws, LM_STARS)));
  check('changebyone panel: Next ladder: 5 letters', await evalJs(ws, `[...document.querySelectorAll('[data-yk-sheet="result"] button')].some((b) => b.textContent.trim() === 'Next ladder: 5 letters')`));
  check('changebyone panel: no ad inside the pop-up', !(await evalJs(ws, HAS('[data-yk-sheet] [data-yk-ad]'))));
  check('changebyone: marked done for today', JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today)))).includes('changebyone'));
  await pageHealthy(ws, 'changebyone result panel');
  await pressEscape(ws);
  check('changebyone: Escape closes the panel', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))));
  check('changebyone: no Start over on a solved ladder', !(await evalJs(ws, HAS('[data-yk-startover]'))));
  check('changebyone: finished board shows See result and no keyboard', (await evalJs(ws, CBO_ACTIONS)) === 'See result' && !(await evalJs(ws, HAS('[data-yk-deck] .osk-key'))), await evalJs(ws, CBO_ACTIONS));
  check('changebyone: See result reopens the panel', (await evalJs(ws, CLICK_DECK('See result'))) && await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  await evalJs(ws, CLICK_IN_PANEL('Next ladder: 5 letters'));
  await sleep(500);
  check('changebyone: Next ladder opens the 5-letter ladder', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && (await evalJs(ws, CBO_PILL)) === '0 of 12 moves' && (await evalJs(ws, `document.querySelector('.yk-tag').textContent.trim()`)) === '5 LETTERS', await evalJs(ws, CBO_PILL));
  await pageHealthy(ws, 'changebyone 5 letters');

  // Reopening: the first unsolved ladder is open, no panel; tapping the solved 4 shows its panel.
  await nav(ws, '/changebyone/play');
  check('changebyone: reopening opens the first unsolved ladder without a panel', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && (await evalJs(ws, `document.querySelector('.yk-tag').textContent.trim()`)) === '5 LETTERS');
  await evalJs(ws, cboChip(4));
  await sleep(500);
  check('changebyone: tapping the solved 4-letter chip shows its panel', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  await pressEscape(ws);

  // All four solved before the update: the 7-letter panel, and the game counts as done.
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['changebyone'])); localStorage.setItem('cbo_daily_${today}', ${JSON.stringify(cboSeed(today, goals, { won: [4, 5, 6, 7] }))}); true`);
  await nav(ws, '/changebyone/play');
  check('changebyone old data: all four solved opens the 7-letter panel', (await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && (await evalJs(ws, PANEL_TEXT)).includes('Solved in 5 moves'), (await evalJs(ws, PANEL_TEXT)).slice(0, 160));
  check('changebyone old data: counted as done today', JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today)))).includes('changebyone'));
  await pageHealthy(ws, 'changebyone old data');
  await pressEscape(ws);
  check('changebyone old data: 7 LETTERS card behind the panel', (await evalJs(ws, `document.querySelector('.yk-tag').textContent.trim()`)) === '7 LETTERS');

  // The 7-letter ladder on a small phone: typed row above the deck.
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['changebyone'])); true`);
  await nav(ws, '/changebyone/play');
  await evalJs(ws, cboChip(7));
  await sleep(300);
  await cboTapWord(ws, 'abcdefg');
  check('changebyone 7: seven tapped keys show seven letters', (await cboTypedText(ws)) === 'ABCDEFG', await cboTypedText(ws));
  const geo7 = await evalJs(ws, `(() => { const t = document.querySelector('[data-yk-typed]'); const d = document.querySelector('[data-yk-deck]');
    return { typedBottom: t.getBoundingClientRect().bottom, deckTop: d.getBoundingClientRect().top }; })()`);
  check('changebyone 7: typed row visible above the deck at 360 x 640', geo7.typedBottom <= geo7.deckTop + 0.5, JSON.stringify(geo7));
  check('changebyone 7: typed row not wider than the screen', await evalJs(ws, `document.querySelector('[data-yk-typed]').getBoundingClientRect().right <= window.innerWidth`));
  await pageHealthy(ws, 'changebyone 7 letters');
}

/** Tap a slot, then a letter: the row starts from the last word and only that slot changes. Enter still needed. */
async function changebyoneSlots(ws) {
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['changebyone'])); true`);
  await nav(ws, '/changebyone/play');
  const start = (await cboReadGoals(ws))[4].start;
  const SLOTS = `[...document.querySelectorAll('[data-yk-typed] [data-yk-cslot]')]`;
  const ST = `(() => { const s = ${SLOTS}; return { n: s.length, buttons: s.every((b) => b.tagName === 'BUTTON'), ghost: s.map((b) => b.getAttribute('data-ghost') || '').join(''),
    picked: s.map((b, i) => (b.getAttribute('aria-pressed') === 'true' ? i : -1)).filter((i) => i >= 0), small: s.filter((b) => { const r = b.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; }).length,
    chain: document.querySelectorAll('[data-yk-row]').length, pill: document.querySelector('.yk-pill').textContent.trim() }; })()`;
  const tapSlot = (i) => evalJs(ws, `(() => { const b = ${SLOTS}[${i}]; if (!b) return false; b.click(); return true; })()`);
  let st = await evalJs(ws, ST);
  check('changebyone slots: four slots, each a button of at least 44 x 44', st.n === 4 && st.buttons && st.small === 0, JSON.stringify(st));
  const NAMES = `${SLOTS}.map((b) => b.getAttribute('aria-label') || '').join('|')`;
  const named = (w) => [...w.toUpperCase()].map((c, i) => `Letter ${i + 1}, ${c}`).join('|');
  check('changebyone slots: a screen reader hears the letters of the last word', (await evalJs(ws, NAMES)) === named(start), await evalJs(ws, NAMES));
  check('changebyone slots: an empty row shows the last word as a ghost, not as text', st.ghost === start.toUpperCase() && (await cboTypedText(ws)) === '', `${st.ghost} / "${await cboTypedText(ws)}"`);
  await tapSlot(1); await sleep(150);
  st = await evalJs(ws, ST);
  check('changebyone slots: tapping slot 2 fills the row with the last word and picks that slot', (await cboTypedText(ws)) === start.toUpperCase() && JSON.stringify(st.picked) === '[1]', `${await cboTypedText(ws)} ${JSON.stringify(st.picked)}`);
  check('changebyone slots: no ghost while the row is filled', st.ghost === '', st.ghost);
  const other = start[1] === 'x' ? 'Z' : 'X';
  await evalJs(ws, KEY_PD(other)); await sleep(150);
  const want = (start.slice(0, 1) + other + start.slice(2)).toUpperCase();
  st = await evalJs(ws, ST);
  check('changebyone slots: the next letter replaces only the picked slot', (await cboTypedText(ws)) === want, await cboTypedText(ws));
  check('changebyone slots: a screen reader hears the changed letter', (await evalJs(ws, NAMES)) === named(want), await evalJs(ws, NAMES));
  check('changebyone slots: nothing is submitted by itself', st.chain === 1 && st.pill === '0 of 10 moves', JSON.stringify(st));
  await tapSlot(2); await sleep(150);
  st = await evalJs(ws, ST);
  check('changebyone slots: another slot starts again from the last word with that slot picked', (await cboTypedText(ws)) === start.toUpperCase() && JSON.stringify(st.picked) === '[2]', `${await cboTypedText(ws)} ${JSON.stringify(st.picked)}`);
  await tapSlot(2); await sleep(150);
  st = await evalJs(ws, ST);
  check('changebyone slots: tapping the picked slot again cancels to the empty row', (await cboTypedText(ws)) === '' && st.picked.length === 0 && st.ghost === start.toUpperCase(), JSON.stringify(st));
  await tapSlot(0); await sleep(100);
  await evalJs(ws, KEY_PD('⌫')); await sleep(150);
  st = await evalJs(ws, ST);
  check('changebyone slots: ⌫ after picking a slot cancels to the empty row', (await cboTypedText(ws)) === '' && st.picked.length === 0, JSON.stringify(st));
  // A real one-letter step: slot, real key, then a real Enter with the slot focused.
  const step = CBO_WORDS()['4'].find((w) => w !== start && [...w].filter((c, i) => c !== start[i]).length === 1);
  const p = [...step].findIndex((c, i) => c !== start[i]);
  await tapSlot(p); await sleep(100);
  await evalJs(ws, KEY_DOWN(step[p])); await sleep(100);
  check('changebyone slots: a real key replaces the picked slot', (await cboTypedText(ws)) === step.toUpperCase(), `${await cboTypedText(ws)} / ${step}`);
  await evalJs(ws, `${SLOTS}[${p}].focus(); true`);
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' });
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await sleep(500);
  st = await evalJs(ws, ST);
  check('changebyone slots: Enter with a slot focused submits the step', st.chain === 2 && st.pill === '1 of 10 moves' && (await cboTypedText(ws)) === '', JSON.stringify(st));
  check('changebyone slots: the ghost now shows the new last word', st.ghost === step.toUpperCase() && st.picked.length === 0, st.ghost);
  await pageHealthy(ws, 'changebyone slots');
  // Seven slots on a small phone: still 44 x 44 and inside the screen.
  await evalJs(ws, cboChip(7)); await sleep(300);
  st = await evalJs(ws, ST);
  check('changebyone slots 7: seven slot buttons of at least 44 x 44 at 360 px', st.n === 7 && st.small === 0, JSON.stringify(st));
  check('changebyone slots 7: the row fits the screen', await evalJs(ws, `(() => { const r = document.querySelector('[data-yk-typed]').getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; })()`));
  await tapSlot(6); await sleep(150);
  const geo = await evalJs(ws, `(() => { const t = document.querySelector('[data-yk-typed]'); const d = document.querySelector('[data-yk-deck]'); return { typedBottom: t.getBoundingClientRect().bottom, deckTop: d.getBoundingClientRect().top }; })()`);
  check('changebyone slots 7: typed row above the deck at 360 x 640 after a slot tap', geo.typedBottom <= geo.deckTop + 0.5, JSON.stringify(geo));
  await pageHealthy(ws, 'changebyone slots 7');
}

async function changebyoneWeb(ws) {
  await clearStorage(ws);
  await nav(ws, '/changebyone/play');
  check('changebyone web: layout header with Home link', await evalJs(ws, HAS('header a[href="/"]')));
  check('changebyone web: no text box', (await evalJs(ws, `document.querySelectorAll('input, textarea').length`)) === 0);
  await pressEscape(ws);
  await cboKeyWord(ws, 'q');
  check('changebyone web: a letter key types it', (await cboTypedText(ws)) === 'Q', await cboTypedText(ws));
  check('changebyone web: Menu opens', await evalJs(ws, `(() => { const m = document.querySelector('button[aria-label="Menu"]'); if (!m) return false; m.click(); return true; })()`));
  await sleep(400);
  check('changebyone web: Menu lists Reset puzzle', await evalJs(ws, `[...document.querySelectorAll('nav button')].some((b) => b.textContent.trim() === 'Reset puzzle')`));
  await evalJs(ws, `[...document.querySelectorAll('nav button')].find((b) => b.textContent.trim() === 'Reset puzzle')?.click(); true`);
  await sleep(300);
  check('changebyone web: Reset puzzle empties the typed row', (await cboTypedText(ws)) === '');
  check('changebyone web: no ad place before the ladder is over', !(await evalJs(ws, HAS('[data-yk-ad]'))));
  await pageHealthy(ws, 'changebyone web');
}

/** Pictures to compare with the drawing: help, game with a chain and a hint, win panel, 7 letters. */
async function changebyoneShots(ws) {
  const today = await evalJs(ws, DAY_JS(0));
  await setViewport(ws, { width: 390, height: 844 });
  await clearStorage(ws);
  await nav(ws, '/changebyone/play');
  await shot(ws, 'changebyone-help');
  await pressEscape(ws);
  const goals = await cboReadGoals(ws);
  await evalJs(ws, `localStorage.setItem('cbo_daily_${today}', ${JSON.stringify(cboSeed(today, goals, { oneBefore: true }))}); true`);
  await nav(ws, '/changebyone/play');
  await evalJs(ws, CLICK_DECK('Hint'));
  await sleep(500);
  await cboTapWord(ws, goals[4].end.slice(0, 2));
  await shot(ws, 'changebyone-game');
  await cboKeyWord(ws, goals[4].end.slice(2));
  await evalJs(ws, KEY_DOWN('Enter'));
  await sleep(900);
  await shot(ws, 'changebyone-result');
  await pressEscape(ws);
  await evalJs(ws, CLICK_DECK('See result'));
  await evalJs(ws, CLICK_IN_PANEL('Next ladder: 5 letters'));
  await sleep(400);
  await evalJs(ws, cboChip(7));
  await sleep(300);
  await cboTapWord(ws, 'plan');
  await shot(ws, 'changebyone-7');
  await setViewport(ws, PHONE);
  await nav(ws, '/changebyone/play');
  await evalJs(ws, cboChip(7));
  await sleep(300);
  await cboTapWord(ws, 'abcdefg');
  await shot(ws, 'changebyone-7-360');
}

// ── Word Pool ───────────────────────────────────────────────────────────────
const WP_CATS = () => JSON.parse(readFileSync(new URL('../public/data/wordpool-categories.json', import.meta.url), 'utf8')).categories;
const WP_TAG = `document.querySelector('.yk-tag').textContent.trim()`;
const WP_PILL = `document.querySelector('.yk-pill').textContent.trim()`;
const WP_CHIPS = `[...document.querySelectorAll('.yk-wchips button')].map((b) => b.textContent.trim()).join('|')`;
const WP_FOUND = `[...document.querySelectorAll('[data-yk-board] .yk-wfound')].map((b) => b.textContent.trim().toLowerCase())`;
const WP_HINT = `(document.querySelector('[data-yk-hint]') || {}).textContent || ''`;
const WP_HINTS_KEY = (k) => `(JSON.parse(localStorage.getItem('yodoku_wordpool_daily_hints') || '{}'))[${JSON.stringify(k)}]`;
const wpChip = (n) => `(() => { const b = [...document.querySelectorAll('.yk-wchips button')].find((x) => x.textContent.trim() === 'L${n}'); if (!b || b.disabled) return false; b.click(); return true; })()`;
async function wpTapWord(ws, word) { for (const ch of word.toUpperCase()) await evalJs(ws, KEY_PD(ch)); await sleep(150); }
async function wpKeyWord(ws, word) { for (const ch of word) await evalJs(ws, KEY_DOWN(ch)); await sleep(150); }
const wpTyped = async (ws) => ((await evalJs(ws, TYPED)) || '').trim();
/** The category on the screen now, looked up in the word lists by the card's tag. */
async function wpCategory(ws) {
  const name = await evalJs(ws, WP_TAG);
  return WP_CATS().find((c) => c.name === name);
}
const wpSeen = `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['wordpool']));`;
/** Today's (or another day's) saved level-1 words, as a real player's phone keeps them mid-level. */
const wpSession = (date, level, words) => `localStorage.setItem('yodoku_wordpool_daily_session', JSON.stringify({ '${date}_${level}': ${JSON.stringify(words)} }));`;
const wpEntry = (cat, upTo) => {
  const levels = {};
  for (const l of cat.levels.slice(0, upTo)) levels[String(l.level)] = { words: l.words, hintsUsed: 0 };
  return JSON.stringify({ levels, unlockedLevel: upTo + 1 });
};

/** Length chips in the card: words left per length for this level, a finished length marked done, the typed length lit. */
async function wordpoolLens(ws) {
  await clearStorage(ws);
  await evalJs(ws, wpSeen + ' true');
  await nav(ws, '/wordpool/play');
  const cat = await wpCategory(ws);
  check('wordpool lens: category found (check set-up)', !!cat);
  if (!cat) return;
  const words = cat.levels[0].words;
  const want = {}; for (const w of words) want[w.length] = (want[w.length] || 0) + 1;
  const CHIPS = `[...document.querySelectorAll('.yk-card [data-yk-lens] [data-yk-len]')].map((c) => ({ len: Number(c.dataset.ykLen), left: Number(c.dataset.left), done: c.hasAttribute('data-done'), lit: c.hasAttribute('data-lit'), text: c.textContent.trim(), right: c.getBoundingClientRect().right, card: c.closest('.yk-card').getBoundingClientRect().right }))`;
  const GEO = `(() => { const t = document.querySelector('[data-yk-typed]').getBoundingClientRect(); const d = document.querySelector('[data-yk-deck]').getBoundingClientRect(); return { typedBottom: t.bottom, deckTop: d.top, deckH: d.height }; })()`;
  let chips = await evalJs(ws, CHIPS);
  check('wordpool lens: one chip per word length in the card, with the words left', chips.length === Object.keys(want).length && chips.every((c) => c.left === want[c.len] && !c.done && !c.lit), JSON.stringify(chips.map((c) => [c.len, c.left, c.text])));
  check('wordpool lens: the card still gives the total', new RegExp(`${words.length} hidden words`).test(await evalJs(ws, `document.querySelector('.yk-card').textContent`)));
  check('wordpool lens: the old fixed length list is gone', !/\d of \d letters/.test(await evalJs(ws, `document.querySelector('.yk-card').textContent`)));
  check('wordpool lens: chips stay inside the card at 360 px', chips.every((c) => c.right <= c.card + 0.5), JSON.stringify(chips.map((c) => [c.right, c.card])));
  const geo0 = await evalJs(ws, GEO);
  const len = words[0].length;
  await wpKeyWord(ws, 'q'.repeat(len));
  chips = await evalJs(ws, CHIPS);
  check(`wordpool lens: typing ${len} letters lights the ${len}-letter chip only`, chips.filter((c) => c.lit).map((c) => c.len).join() === String(len), JSON.stringify(chips.map((c) => [c.len, c.lit])));
  const geo1 = await evalJs(ws, GEO);
  check('wordpool lens: no jump while typing, typed word above the deck', geo1.deckTop === geo0.deckTop && geo1.deckH === geo0.deckH && geo1.typedBottom <= geo1.deckTop + 0.5, JSON.stringify([geo0, geo1]));
  for (let i = 0; i < len; i++) await evalJs(ws, KEY_DOWN('Backspace'));
  await sleep(100);
  check('wordpool lens: nothing lit with nothing typed', (await evalJs(ws, CHIPS)).every((c) => !c.lit));
  const same = words.filter((w) => w.length === len);
  await wpKeyWord(ws, same[0]); await evalJs(ws, KEY_DOWN('Enter')); await sleep(400);
  chips = await evalJs(ws, CHIPS);
  const c1 = chips.find((c) => c.len === len);
  check(`wordpool lens: finding a ${len}-letter word counts that chip down`, !!c1 && c1.left === want[len] - 1, JSON.stringify(c1));
  for (const w of same.slice(1)) { await wpKeyWord(ws, w); await evalJs(ws, KEY_DOWN('Enter')); await sleep(400); }
  chips = await evalJs(ws, CHIPS);
  const c2 = chips.find((c) => c.len === len);
  check(`wordpool lens: all ${len}-letter words found shows that length as done`, !!c2 && c2.done && c2.left === 0 && /done|✓/i.test(c2.text), JSON.stringify(c2));
  await wpKeyWord(ws, 'q'.repeat(len));
  check(`wordpool lens: the finished ${len}-letter chip does not light up again`, (await evalJs(ws, CHIPS)).every((c) => !c.lit), JSON.stringify((await evalJs(ws, CHIPS)).map((c) => [c.len, c.lit])));
  for (let i = 0; i < len; i++) await evalJs(ws, KEY_DOWN('Backspace'));
  check('wordpool lens: other lengths unchanged', chips.filter((c) => c.len !== len).every((c) => c.left === want[c.len]), JSON.stringify(chips.map((c) => [c.len, c.left])));
  await pageHealthy(ws, 'wordpool lens');
}

async function wordpoolApp(ws) {
  const today = await evalJs(ws, DAY_JS(0));
  const yesterday = await evalJs(ws, DAY_JS(-1));
  await clearStorage(ws);
  await nav(ws, '/wordpool/play');
  check('wordpool app mode detected', await evalJs(ws, `document.documentElement.classList.contains('yk-app')`));
  check('wordpool help sheet shown on first visit', await evalJs(ws, HAS('[data-yk-sheet="help"]')));
  await pressEscape(ws);
  const cat = await wpCategory(ws);
  check('wordpool: card tag is a category name from the word lists', !!cat, await evalJs(ws, WP_TAG));
  if (!cat) return;
  const L1 = cat.levels[0];
  const total = L1.words.length;
  check('wordpool has no text box', (await evalJs(ws, `document.querySelectorAll('input, textarea').length`)) === 0);
  check('wordpool: old layout header gone', !(await evalJs(ws, HAS('button[aria-label="Menu"]'))));
  check('wordpool: top bar present', await evalJs(ws, HAS('[data-yk-topbar]')));
  check('wordpool: no inline "How to play" card', !(await evalJs(ws, `/how to play/i.test(document.querySelector('.yk-game__middle').textContent)`)));
  check('wordpool: no old day-results or "Next Level →" card', !(await evalJs(ws, `/Daily Complete|Next Level →/.test(document.body.textContent)`)));
  const wantChips = cat.levels.map((l) => `L${l.level}`).join('|');
  check('wordpool: level chips L1…', (await evalJs(ws, WP_CHIPS)) === wantChips, `${await evalJs(ws, WP_CHIPS)} vs ${wantChips}`);
  check('wordpool: locked levels are disabled', await evalJs(ws, `[...document.querySelectorAll('.yk-wchips button')].every((b, i) => b.disabled === (i > 0))`));
  check('wordpool: pill reads 0/total', (await evalJs(ws, WP_PILL)) === `0/${total}`, await evalJs(ws, WP_PILL));
  check('wordpool: card shows the level name', (await evalJs(ws, `document.querySelector('.yk-card').textContent`)).includes(L1.name));
  const keys = await evalJs(ws, CBO_KEYS);
  check('wordpool: keyboard has 26 letters and ⌫ but no Enter key', keys.length === 27 && keys.includes('⌫') && !keys.some((k) => /^(ENTER|GO|SUBMIT)$/.test(k)), keys.join(''));
  check('wordpool: actions are Hint, Enter', (await evalJs(ws, CBO_ACTIONS)) === 'Hint|Enter', await evalJs(ws, CBO_ACTIONS));
  const small = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] button, .yk-status button')].filter((b) => b.getBoundingClientRect().height < 43.5).map((b) => b.textContent.trim()).join(',')`);
  check('wordpool: every deck and chip button is at least 44 px tall', small === '', small);
  const narrow = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] .yk-actions button, .yk-status button')].filter((b) => b.getBoundingClientRect().width < 43.5).map((b) => b.textContent.trim()).join(',')`);
  check('wordpool: action and chip buttons are at least 44 x 44', narrow === '', narrow);
  await pageHealthy(ws, 'wordpool first visit');

  // Typing: on-screen keys, then physical keys.
  await wpTapWord(ws, 'zzzq');
  check('wordpool: tapped keys show in the typed word', (await wpTyped(ws)) === 'ZZZQ', await wpTyped(ws));
  const geo = await evalJs(ws, `(() => { const t = document.querySelector('[data-yk-typed]'); const d = document.querySelector('[data-yk-deck]');
    return { typedBottom: t.getBoundingClientRect().bottom, deckTop: d.getBoundingClientRect().top }; })()`);
  check('wordpool: typedVisible — typed word above the deck at 360 x 640', geo.typedBottom <= geo.deckTop + 0.5, JSON.stringify(geo));
  check('wordpool: ⌫ press', await evalJs(ws, KEY_PD('⌫')));
  await sleep(150);
  check('wordpool: ⌫ removes one letter', (await wpTyped(ws)) === 'ZZZ', await wpTyped(ws));
  await evalJs(ws, KEY_DOWN('c', { ctrlKey: true }));
  await sleep(100);
  check('wordpool: Ctrl+C types nothing', (await wpTyped(ws)) === 'ZZZ');
  await wpKeyWord(ws, 'x');
  check('wordpool: a letter key types it', (await wpTyped(ws)) === 'ZZZX', await wpTyped(ws));
  await evalJs(ws, `document.querySelector('[data-yk-help]').focus(); true`);
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' });
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await sleep(500);
  check('wordpool: Enter on the focused ? button opens help and submits nothing',
    (await evalJs(ws, HAS('[data-yk-sheet="help"]'))) && (await wpTyped(ws)) === 'ZZZX', await wpTyped(ws));
  await evalJs(ws, KEY_DOWN('y'));
  await pressEscape(ws);
  check('wordpool: keys ignored while a sheet is open', (await wpTyped(ws)) === 'ZZZX', await wpTyped(ws));

  // A wrong word, then a right one.
  await evalJs(ws, CLICK_DECK('Enter'));
  await sleep(150);
  check('wordpool: a wrong word shows a message strip', /hidden/i.test(await evalJs(ws, CBO_FEEDBACK)), await evalJs(ws, CBO_FEEDBACK));
  check('wordpool: a wrong word shakes the board', await evalJs(ws, `document.querySelector('[data-yk-board]').classList.contains('yk-shake')`));
  check('wordpool: the typed word clears after Enter', (await wpTyped(ws)) === '');
  check('wordpool: a wrong word does not count', (await evalJs(ws, WP_PILL)) === `0/${total}`);
  await wpTapWord(ws, L1.words[0]);
  await evalJs(ws, CLICK_DECK('Enter'));
  await sleep(200);
  check('wordpool: a right word counts in the pill', (await evalJs(ws, WP_PILL)) === `1/${total}`, await evalJs(ws, WP_PILL));
  check('wordpool: a right word shows as a found chip', JSON.stringify(await evalJs(ws, WP_FOUND)) === JSON.stringify([L1.words[0]]), JSON.stringify(await evalJs(ws, WP_FOUND)));
  await wpKeyWord(ws, L1.words[0]);
  await evalJs(ws, KEY_DOWN('Enter'));
  await sleep(200);
  check('wordpool: a word found twice says already found', /already/i.test(await evalJs(ws, CBO_FEEDBACK)), await evalJs(ws, CBO_FEEDBACK));

  // Hints are kept across a reload and still reveal a letter position.
  check('wordpool: Hint press', await evalJs(ws, CLICK_DECK('Hint')));
  await sleep(500);
  check('wordpool: the hint reveals a letter position', /💡/.test(await evalJs(ws, WP_HINT)) && /·/.test(await evalJs(ws, WP_HINT)) && /[A-Z]/.test((await evalJs(ws, WP_HINT)).replace('💡', '')), await evalJs(ws, WP_HINT));
  check('wordpool: the hint count is saved', (await evalJs(ws, WP_HINTS_KEY(`${today}_1`))) === 1, String(await evalJs(ws, WP_HINTS_KEY(`${today}_1`))));
  await reload(ws);
  check('wordpool: after a reload the found word is kept', (await evalJs(ws, WP_PILL)) === `1/${total}`, await evalJs(ws, WP_PILL));
  check('wordpool: after a reload the hint count is kept', (await evalJs(ws, WP_HINTS_KEY(`${today}_1`))) === 1, String(await evalJs(ws, WP_HINTS_KEY(`${today}_1`))));
  await evalJs(ws, CLICK_DECK('Hint'));
  await sleep(500);
  check('wordpool: the next hint after a reload counts on (2)', (await evalJs(ws, WP_HINTS_KEY(`${today}_1`))) === 2, String(await evalJs(ws, WP_HINTS_KEY(`${today}_1`))));
  check('wordpool: the next hint still reveals a letter position', /💡/.test(await evalJs(ws, WP_HINT)) && /·|The word is/.test(await evalJs(ws, WP_HINT)), await evalJs(ws, WP_HINT));
  await pageHealthy(ws, 'wordpool mid-level');

  // Nine found words on a small phone: the typed row and found words both stay in view.
  await clearStorage(ws);
  await evalJs(ws, `${wpSeen} ${wpSession(today, 1, L1.words.slice(0, Math.min(9, total - 1)))} true`);
  await nav(ws, '/wordpool/play');
  await wpTapWord(ws, 'plan');
  const vis = await evalJs(ws, `(() => { const mid = document.querySelector('.yk-game__middle').getBoundingClientRect(); const d = document.querySelector('[data-yk-deck]').getBoundingClientRect();
    const t = document.querySelector('[data-yk-typed]').getBoundingClientRect();
    const top = Math.max(mid.top, 0), bot = Math.min(mid.bottom, d.top);
    const chips = [...document.querySelectorAll('.yk-wfound')].filter((c) => { const r = c.getBoundingClientRect(); return r.top >= top - 0.5 && r.bottom <= bot + 0.5; }).length;
    const order = document.querySelector('.yk-wfounds').compareDocumentPosition(document.querySelector('[data-yk-typed]')) & Node.DOCUMENT_POSITION_FOLLOWING;
    return { typedBottom: t.bottom, deckTop: d.top, chips, chipsBeforeTyped: !!order }; })()`);
  check('wordpool 9 found: typed row above the deck at 360 x 640', vis.typedBottom <= vis.deckTop + 0.5, JSON.stringify(vis));
  check('wordpool 9 found: at least one found-word chip fully visible', vis.chips >= 1, JSON.stringify(vis));
  check('wordpool 9 found: found words come before the typed row', vis.chipsBeforeTyped, JSON.stringify(vis));

  // Win level 1: all but one word and one hint saved, then the last word.
  await clearStorage(ws);
  await evalJs(ws, `${wpSeen} ${wpSession(today, 1, L1.words.slice(0, -1))} localStorage.setItem('yodoku_wordpool_daily_hints', JSON.stringify({ '${today}_1': 1 })); true`);
  await nav(ws, '/wordpool/play');
  check('wordpool: a saved level shows its words in the pill', (await evalJs(ws, WP_PILL)) === `${total - 1}/${total}`, await evalJs(ws, WP_PILL));
  const last = L1.words[L1.words.length - 1];
  await wpKeyWord(ws, last);
  await evalJs(ws, KEY_DOWN('Enter'));
  await sleep(900);
  check('wordpool: result panel opens when the level is cleared', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  const panel = await evalJs(ws, PANEL_TEXT);
  check('wordpool panel: tag SOLVED', /SOLVED/.test(panel));
  check('wordpool panel: result line', panel.includes(`${total} words, 1 hint`) && !panel.includes('1 hints'), panel.slice(0, 200));
  check('wordpool panel: 2 stars for one hint', (await evalJs(ws, LM_STARS)) === 2, String(await evalJs(ws, LM_STARS)));
  check('wordpool panel: Next level: L2', await evalJs(ws, `[...document.querySelectorAll('[data-yk-sheet="result"] button')].some((b) => b.textContent.trim() === 'Next level: L2')`));
  check('wordpool panel: no ad inside the pop-up', !(await evalJs(ws, HAS('[data-yk-sheet] [data-yk-ad]'))));
  check('wordpool: marked done for today when level 1 is cleared', JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today)))).includes('wordpool'));
  check('wordpool: the level is saved with its hint count', (await evalJs(ws, `(JSON.parse(localStorage.getItem('yodoku_wordpool_daily') || '{}'))['${today}']?.levels?.['1']?.hintsUsed`)) === 1);
  check('wordpool: the mid-level hint count is cleared on completion', (await evalJs(ws, WP_HINTS_KEY(`${today}_1`))) === undefined);
  await pageHealthy(ws, 'wordpool result panel');
  await pressEscape(ws);
  check('wordpool: Escape closes the panel', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))));
  check('wordpool: finished level shows See result and no keyboard', (await evalJs(ws, CBO_ACTIONS)) === 'See result' && !(await evalJs(ws, HAS('[data-yk-deck] .osk-key'))), await evalJs(ws, CBO_ACTIONS));
  check('wordpool: See result reopens the panel', (await evalJs(ws, CLICK_DECK('See result'))) && await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  await evalJs(ws, CLICK_IN_PANEL('Next level: L2'));
  await sleep(500);
  check('wordpool: Next level opens L2', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && (await evalJs(ws, WP_PILL)) === `0/${cat.levels[1].words.length}` && (await evalJs(ws, `document.querySelector('.yk-card').textContent`)).includes(cat.levels[1].name), await evalJs(ws, WP_PILL));
  await pageHealthy(ws, 'wordpool level 2');

  // Reopening: the unlocked level resumes without a panel; tapping the cleared chip shows its panel.
  await nav(ws, '/wordpool/play');
  check('wordpool: reopening resumes the unlocked level without a panel', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && (await evalJs(ws, WP_PILL)) === `0/${cat.levels[1].words.length}`);
  await evalJs(ws, wpChip(1));
  await sleep(500);
  check('wordpool: tapping the cleared L1 chip shows its panel', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  await pressEscape(ws);

  // The whole day cleared before the update: the last level's panel, counted as done.
  await clearStorage(ws);
  await evalJs(ws, `${wpSeen} localStorage.setItem('yodoku_wordpool_daily', JSON.stringify({ '${today}': ${wpEntry(cat, cat.levels.length)} })); true`);
  await nav(ws, '/wordpool/play');
  const lastLevel = cat.levels[cat.levels.length - 1];
  check('wordpool old data: a finished day opens the last level panel', (await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && (await evalJs(ws, PANEL_TEXT)).includes(`${lastLevel.words.length} words, 0 hints`), (await evalJs(ws, PANEL_TEXT)).slice(0, 160));
  check('wordpool old data: a finished day has no "Next level"', !(await evalJs(ws, `[...document.querySelectorAll('[data-yk-sheet="result"] button')].some((b) => /^Next level/.test(b.textContent.trim()))`)));
  check('wordpool old data: counted as done today', JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today)))).includes('wordpool'));
  await pageHealthy(ws, 'wordpool finished day');
  await pressEscape(ws);
  check('wordpool old data: all level chips open, last one on', (await evalJs(ws, `[...document.querySelectorAll('.yk-wchips button')].every((b) => !b.disabled)`)) && (await evalJs(ws, `document.querySelectorAll('.yk-wchips button')[${cat.levels.length - 1}].classList.contains('is-on')`)));

  // Old session without a hint count (Review Focus 1).
  await clearStorage(ws);
  await evalJs(ws, `${wpSeen} ${wpSession(today, 1, L1.words.slice(0, 2))} true`);
  await drainErrors(ws);
  await nav(ws, '/wordpool/play');
  check('wordpool old data: a session with no hint count resumes with two words', (await evalJs(ws, WP_PILL)) === `2/${total}` && JSON.stringify(await evalJs(ws, WP_FOUND)) === JSON.stringify(L1.words.slice(0, 2)), await evalJs(ws, WP_PILL));
  await pageHealthy(ws, 'wordpool old session');

  // A past day marks that day, not today.
  await clearStorage(ws);
  await evalJs(ws, `${wpSeen} true`);
  await nav(ws, `/wordpool/${yesterday}`);
  const pcat = await wpCategory(ws);
  if (pcat) {
    const pw = pcat.levels[0].words;
    await evalJs(ws, `${wpSession(yesterday, 1, pw.slice(0, -1))} true`);
    await nav(ws, `/wordpool/${yesterday}`);
    await wpKeyWord(ws, pw[pw.length - 1]);
    await evalJs(ws, KEY_DOWN('Enter'));
    await sleep(900);
    check('wordpool past day: panel opens', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
    const d = JSON.parse(await evalJs(ws, `JSON.stringify(JSON.parse(localStorage.getItem('yodoku_done_v1') || '{}'))`));
    check('wordpool past day: marks that day, not today', (d[yesterday] || []).includes('wordpool') && !(d[today] || []).includes('wordpool'), JSON.stringify(d));
    await pageHealthy(ws, 'wordpool past day');
  } else {
    check('wordpool past day: category found', false, await evalJs(ws, WP_TAG));
  }

  // Category mode is a practice round: no done mark, no next game.
  await clearStorage(ws);
  const first = WP_CATS()[0];
  const fw = first.levels[0].words;
  await evalJs(ws, `${wpSeen} localStorage.setItem('yodoku_wordpool_session', JSON.stringify({ '${first.id}_1': ${JSON.stringify(fw.slice(0, -1))} })); true`);
  await nav(ws, `/wordpool/category/${first.id}`);
  check('wordpool category: resumes its saved words', (await evalJs(ws, WP_PILL)) === `${fw.length - 1}/${fw.length}`, await evalJs(ws, WP_PILL));
  await wpKeyWord(ws, fw[fw.length - 1]);
  await evalJs(ws, KEY_DOWN('Enter'));
  await sleep(900);
  const cpanel = await evalJs(ws, PANEL_TEXT);
  check('wordpool category: panel opens', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  check('wordpool category: practice (no Next game, no +1)', !/Next game/.test(cpanel) && !/\+1/.test(cpanel), cpanel.slice(0, 200));
  check('wordpool category: not marked done', !JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today)))).includes('wordpool'));
  await pageHealthy(ws, 'wordpool category');

  // Pages that keep the layout header in the app.
  await nav(ws, '/wordpool/previous');
  check('wordpool: Previous Games keeps the layout header in the app', await evalJs(ws, HAS('button[aria-label="Menu"]')));

  // Loading state is padded with a Back link.
  await nav(ws, '/wordpool/play', 50);
  const early = await evalJs(ws, `(() => { const s = document.querySelector('.yk-wstate'); return s ? { back: !!s.querySelector('a[href="/"]'), pad: parseFloat(getComputedStyle(s).paddingLeft) } : null; })()`);
  check('wordpool: loading state sits in a padded box with a Back link (or loaded already)', early === null || (early.back && early.pad >= 12), JSON.stringify(early));
}

async function wordpoolWeb(ws) {
  await clearStorage(ws);
  await nav(ws, '/wordpool/play');
  check('wordpool web: layout header with Home link', await evalJs(ws, HAS('header a[href="/"]')));
  check('wordpool web: no text box', (await evalJs(ws, `document.querySelectorAll('input, textarea').length`)) === 0);
  await pressEscape(ws);
  await wpKeyWord(ws, 'q');
  check('wordpool web: a letter key types it', (await wpTyped(ws)) === 'Q', await wpTyped(ws));
  check('wordpool web: Menu button present', await evalJs(ws, HAS('button[aria-label="Menu"]')));
  check('wordpool web: no ad place before the level is over', !(await evalJs(ws, HAS('[data-yk-ad]'))));
  await pageHealthy(ws, 'wordpool web');
}

/** Pictures to compare with the drawing: help, game with a hint and found words, win panel, 360 wide. */
async function wordpoolShots(ws) {
  const today = await evalJs(ws, DAY_JS(0));
  await setViewport(ws, { width: 390, height: 844 });
  await clearStorage(ws);
  await nav(ws, '/wordpool/play');
  await shot(ws, 'wordpool-help');
  await pressEscape(ws);
  const cat = await wpCategory(ws);
  const L1 = cat.levels[0];
  await evalJs(ws, `${wpSession(today, 1, L1.words.slice(0, 3))} localStorage.setItem('yodoku_wordpool_daily_hints', JSON.stringify({ '${today}_1': 1 })); true`);
  await nav(ws, '/wordpool/play');
  await evalJs(ws, CLICK_DECK('Hint'));
  await sleep(500);
  await wpTapWord(ws, L1.words[L1.words.length - 1].slice(0, 3));
  const v3 = await evalJs(ws, `(() => { const mid = document.querySelector('.yk-game__middle').getBoundingClientRect(); const d = document.querySelector('[data-yk-deck]').getBoundingClientRect();
    const inside = (r) => r.top >= Math.max(mid.top, 0) - 0.5 && r.bottom <= Math.min(mid.bottom, d.top) + 0.5;
    return { chips: [...document.querySelectorAll('.yk-wfound')].filter((c) => inside(c.getBoundingClientRect())).length, title: inside(document.querySelector('.yk-card__main').getBoundingClientRect()) }; })()`);
  check('wordpool 390 x 844 with 3 found: all three chips and the card title visible', v3.chips === 3 && v3.title, JSON.stringify(v3));
  await shot(ws, 'wordpool-game');
  await evalJs(ws, `${wpSession(today, 1, L1.words.slice(0, -1))} true`);
  await nav(ws, '/wordpool/play');
  await wpKeyWord(ws, L1.words[L1.words.length - 1]);
  await evalJs(ws, KEY_DOWN('Enter'));
  await sleep(900);
  await shot(ws, 'wordpool-result');
  await setViewport(ws, PHONE);
  await pressEscape(ws);
  await shot(ws, 'wordpool-finished-360');
  await evalJs(ws, CLICK_DECK('See result'));
  await evalJs(ws, CLICK_IN_PANEL('Next level: L2'));
  await sleep(400);
  await wpTapWord(ws, 'abcde');
  await shot(ws, 'wordpool-L2-360');
  await clearStorage(ws);
  await evalJs(ws, `${wpSeen} ${wpSession(today, 1, L1.words.slice(0, Math.min(L1.words.length - 1, 9)))} true`);
  await nav(ws, '/wordpool/play');
  await wpTapWord(ws, 'plan');
  await shot(ws, 'wordpool-many-360');
}

// ── 7 Letters ───────────────────────────────────────────────────────────────
const SV_BOARDS = () => JSON.parse(readFileSync(new URL('../public/data/seven-boards.json', import.meta.url), 'utf8')).boards;
const SV_TILES = `[...document.querySelectorAll('[data-yk-deck] [data-yk-letter]')]`;
const SV_LETTERS = `${SV_TILES}.map((b) => b.textContent.trim().toLowerCase())`;
const SV_PILL = `document.querySelector('.yk-pill').textContent.trim()`;
const SV_FOUND = `[...document.querySelectorAll('[data-yk-board] .yk-sfound')].map((b) => b.textContent.replace('★', '').trim().toLowerCase())`;
const SV_ACT = (label) => `(() => { const b = document.querySelector('[data-yk-deck] button[aria-label=${JSON.stringify(label)}]'); if (!b) return false; b.click(); return true; })()`;
const SV_STATUS_BTN = `(document.querySelector('.yk-status__left button') || {}).textContent || ''`;
const SV_CLICK_STATUS = `(() => { const b = document.querySelector('.yk-status__left button'); if (!b) return false; b.click(); return true; })()`;
const svSeen = `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['seven']));`;
const svSeed = (date, words, done) => `localStorage.setItem('yodoku_seven_letters', JSON.stringify({ '${date}': ${JSON.stringify(done ? { foundWords: words, done: true } : { foundWords: words })} }));`;
/** Same rule as sevenLettersLogic.ts, written out here so the check does not trust the app's own helper. */
const svPts = (w, b) => { const pan = w.length === 7 && [...w].every((c) => b.letters.includes(c)); return (w.length === 3 ? 1 : w.length) + (pan ? 7 : 0); };
/** Today's board, found in the data file by the seven tiles on the screen (gold one in the middle). */
async function svBoard(ws) {
  const t = await evalJs(ws, SV_LETTERS);
  if (!t || t.length !== 7) return null;
  const key = [...t].sort().join('');
  return SV_BOARDS().find((b) => b.center === t[3] && [...b.letters].sort().join('') === key) || null;
}
async function svKeyWord(ws, word) { for (const ch of word) await evalJs(ws, KEY_DOWN(ch)); await sleep(150); }
async function svSubmit(ws, word) { await svKeyWord(ws, word); await evalJs(ws, KEY_DOWN('Enter')); await sleep(250); }
const svTyped = async (ws) => ((await evalJs(ws, TYPED)) || '').trim();

/** Letters in the typed word get a mark (none fade), with "N of 7 used" or a gold-letter reminder beside the word. */
async function sevenMarks(ws) {
  await clearStorage(ws);
  await evalJs(ws, svSeen + ' true');
  await nav(ws, '/seven/play');
  const b = await svBoard(ws);
  check('seven marks: board found (check set-up)', !!b);
  if (!b) return;
  const outer = [...b.letters].filter((c) => c !== b.center);
  const ST = `(() => { const t = ${SV_TILES}; const row = document.querySelector('[data-yk-typed]'); const d = document.querySelector('[data-yk-deck]').getBoundingClientRect();
    return { used: t.filter((x) => x.hasAttribute('data-used')).map((x) => x.textContent.trim().toLowerCase()).sort().join(''),
      faded: t.filter((x) => Number(getComputedStyle(x).opacity) < 1).length, gold: getComputedStyle(t[3]).backgroundColor,
      note: row.getAttribute('data-note') || '', rowH: row.getBoundingClientRect().height, deckTop: d.top, typedBottom: row.getBoundingClientRect().bottom }; })()`;
  const s0 = await evalJs(ws, ST);
  check('seven marks: nothing marked and no note with nothing typed', s0.used === '' && s0.note === '', JSON.stringify(s0));
  await evalJs(ws, `${SV_TILES}.find((x) => x.textContent.trim().toLowerCase() === '${outer[0]}').click(); true`);
  await evalJs(ws, `${SV_TILES}.find((x) => x.textContent.trim().toLowerCase() === '${outer[0]}').click(); true`);
  await sleep(150);
  let st = await evalJs(ws, ST);
  check('seven marks: a tapped letter is marked, used twice still counts once', st.used === outer[0] && st.note === '1 of 7 used', JSON.stringify(st));
  check('seven marks: no tile fades, the gold tile stays gold', st.faded === 0 && st.gold === s0.gold, JSON.stringify(st));
  check('seven marks: the typed row text is the typed word only', (await svTyped(ws)) === (outer[0] + outer[0]).toUpperCase(), await svTyped(ws));
  check('seven marks: no jump while typing (row and deck stay put)', st.rowH === s0.rowH && st.deckTop === s0.deckTop && st.typedBottom <= st.deckTop + 0.5, JSON.stringify([s0, st]));
  await evalJs(ws, KEY_DOWN(outer[1])); await sleep(150);
  st = await evalJs(ws, ST);
  check('seven marks: three letters without the gold one show a quiet reminder', /needs the gold letter/i.test(st.note) && (await svTyped(ws)) === (outer[0] + outer[0] + outer[1]).toUpperCase(), JSON.stringify(st));
  await evalJs(ws, KEY_DOWN(b.center)); await sleep(150);
  st = await evalJs(ws, ST);
  check('seven marks: with the gold letter the count comes back (3 of 7 used)', st.note === '3 of 7 used' && st.used === [outer[0], outer[1], b.center].sort().join(''), JSON.stringify(st));
  for (let i = 0; i < 4; i++) await evalJs(ws, KEY_DOWN('Backspace'));
  await sleep(150);
  st = await evalJs(ws, ST);
  check('seven marks: cleared word, no marks and no note', st.used === '' && st.note === '', JSON.stringify(st));
  await pageHealthy(ws, 'seven marks');
}

async function sevenApp(ws) {
  const today = await evalJs(ws, DAY_JS(0));
  const yesterday = await evalJs(ws, DAY_JS(-1));
  await clearStorage(ws);
  await nav(ws, '/seven/play');
  check('seven app mode detected', await evalJs(ws, `document.documentElement.classList.contains('yk-app')`));
  check('seven help sheet shown on first visit', await evalJs(ws, HAS('[data-yk-sheet="help"]')));
  await pressEscape(ws);
  const board = await svBoard(ws);
  check('seven: deck has 7 letter tiles that match a board in the data file', !!board, JSON.stringify(await evalJs(ws, SV_LETTERS)));
  if (!board) return;
  check('seven has no text box', (await evalJs(ws, `document.querySelectorAll('input, textarea').length`)) === 0);
  check('seven: old layout header gone', !(await evalJs(ws, HAS('button[aria-label="Menu"]'))));
  check('seven: top bar present', await evalJs(ws, HAS('[data-yk-topbar]')));
  check('seven: no ad place in the app', !(await evalJs(ws, HAS('[data-yk-ad]'))));
  const gold = await evalJs(ws, `${SV_TILES}.map((b) => getComputedStyle(b).backgroundColor)`);
  check('seven: the gold letter is the middle tile, the other six are not gold', gold.length === 7 && gold[3] === 'rgb(231, 177, 10)' && gold.filter((c) => c === 'rgb(231, 177, 10)').length === 1, JSON.stringify(gold));
  const cardText = await evalJs(ws, `document.querySelector('.yk-card').textContent`);
  check('seven: card says every word uses the gold letter', cardText.includes('Every word uses the gold letter'), cardText);
  check('seven: card shows the words-to-next-tier line and the tier ladder', /words? to (Good|Solid|Great|Amazing|Mastermind|Perfect)/.test(cardText) && /Perfect/.test(cardText) && /Beginner/.test(cardText), cardText);
  check('seven: board starts with FOUND 0', /FOUND\s*0/.test(await evalJs(ws, `document.querySelector('[data-yk-board]').textContent`)));
  check('seven: status button reads Done for today and the pill reads 0 pts', (await evalJs(ws, SV_STATUS_BTN)).trim() === 'Done for today' && (await evalJs(ws, SV_PILL)) === '0 pts', `${await evalJs(ws, SV_STATUS_BTN)} / ${await evalJs(ws, SV_PILL)}`);
  const acts = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] .yk-actions button')].map((b) => (b.getAttribute('aria-label') || '') + ':' + b.textContent.trim()).join('|')`);
  check('seven: actions are Shuffle, Delete, Enter', acts === 'Shuffle letters:|Delete last letter:|:Enter', acts);
  const small = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] button, .yk-status button')].filter((b) => b.getBoundingClientRect().height < 43.5).map((b) => b.textContent.trim() || b.getAttribute('aria-label')).join(',')`);
  check('seven: every deck and status button is at least 44 px tall', small === '', small);
  const narrow = await evalJs(ws, `[...document.querySelectorAll('[data-yk-deck] .yk-actions button, .yk-status button')].filter((b) => b.getBoundingClientRect().width < 43.5).map((b) => b.textContent.trim() || b.getAttribute('aria-label')).join(',')`);
  check('seven: action and status buttons are at least 44 x 44', narrow === '', narrow);
  await pageHealthy(ws, 'seven first visit');

  // Tiles, Delete, Shuffle.
  await evalJs(ws, `${SV_TILES}[0].click(); ${SV_TILES}[1].click(); true`);
  await sleep(150);
  const two = (await evalJs(ws, SV_LETTERS)).slice(0, 2).join('').toUpperCase();
  check('seven: tapping two tiles shows two letters in the typed row', (await svTyped(ws)) === two, await svTyped(ws));
  check('seven: Delete press', await evalJs(ws, SV_ACT('Delete last letter')));
  await sleep(150);
  check('seven: Delete removes one letter', (await svTyped(ws)).length === 1, await svTyped(ws));
  await evalJs(ws, SV_ACT('Delete last letter'));
  const before = await evalJs(ws, SV_LETTERS);
  let after = before;
  for (let i = 0; i < 3 && after.join('') === before.join(''); i++) { await evalJs(ws, SV_ACT('Shuffle letters')); await sleep(150); after = await evalJs(ws, SV_LETTERS); }
  const outer = (a) => [a[0], a[1], a[2], a[4], a[5], a[6]];
  check('seven: Shuffle changes the order of the six outer tiles', outer(after).join('') !== outer(before).join(''), `${before.join('')} -> ${after.join('')}`);
  check('seven: Shuffle keeps the gold letter in the middle and the same seven letters', after[3] === before[3] && [...after].sort().join('') === [...before].sort().join(''), `${before.join('')} -> ${after.join('')}`);

  // Physical keys.
  await svKeyWord(ws, 'ca');
  check('seven: letter keys type', (await svTyped(ws)) === 'CA', await svTyped(ws));
  await evalJs(ws, KEY_DOWN('Backspace'));
  await sleep(100);
  check('seven: Backspace deletes one letter', (await svTyped(ws)) === 'C', await svTyped(ws));
  await evalJs(ws, KEY_DOWN('a', { ctrlKey: true }));
  await evalJs(ws, KEY_DOWN('a', { metaKey: true }));
  await sleep(100);
  check('seven: Ctrl+a and Cmd+a type nothing', (await svTyped(ws)) === 'C', await svTyped(ws));
  await evalJs(ws, `document.querySelector('[data-yk-help]').focus(); true`);
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' });
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await sleep(500);
  check('seven: Enter on the focused ? button opens help and submits nothing', (await evalJs(ws, HAS('[data-yk-sheet="help"]'))) && (await svTyped(ws)) === 'C', await svTyped(ws));
  await evalJs(ws, KEY_DOWN('y'));
  await pressEscape(ws);
  check('seven: keys ignored while a sheet is open', (await svTyped(ws)) === 'C', await svTyped(ws));

  // Wrong words say why.
  await evalJs(ws, KEY_DOWN('Enter'));
  await sleep(200);
  check('seven: a too-short word shows a message strip', /short|3 letters/i.test(await evalJs(ws, CBO_FEEDBACK)), await evalJs(ws, CBO_FEEDBACK));
  check('seven: a wrong word shakes the board', await evalJs(ws, `document.querySelector('[data-yk-board]').classList.contains('yk-shake')`));
  const noCenter = 'zzz';
  await svSubmit(ws, noCenter);
  check('seven: a word without the gold letter says so', /missing the gold letter/i.test(await evalJs(ws, CBO_FEEDBACK)), await evalJs(ws, CBO_FEEDBACK));
  check('seven: the typed word clears after Enter', (await svTyped(ws)) === '');
  const offLetter = [...'qzxjk'].find((c) => !board.letters.includes(c));
  await svSubmit(ws, board.center + board.center + offLetter);
  check('seven: a word with letters off the board says so', /not on the board|letters/i.test(await evalJs(ws, CBO_FEEDBACK)), await evalJs(ws, CBO_FEEDBACK));
  check('seven: wrong words do not score', (await evalJs(ws, SV_PILL)) === '0 pts');

  // A right word, then the same word again.
  const ordered = [...board.words].sort((a, b) => svPts(a, board) - svPts(b, board) || a.localeCompare(b));
  const first = ordered[0];
  await svSubmit(ws, first);
  check('seven: a right word adds its points to the pill', (await evalJs(ws, SV_PILL)) === `${svPts(first, board)} pts`, `${await evalJs(ws, SV_PILL)} vs ${svPts(first, board)}`);
  check('seven: a right word shows as a found chip and FOUND 1', JSON.stringify(await evalJs(ws, SV_FOUND)) === JSON.stringify([first]) && /FOUND\s*1/.test(await evalJs(ws, `document.querySelector('[data-yk-board]').textContent`)), JSON.stringify(await evalJs(ws, SV_FOUND)));
  check('seven: a right word shows a lime message', await evalJs(ws, HAS('.yk-feedback--good')));
  await svSubmit(ws, first);
  check('seven: a word found twice says already found', /already/i.test(await evalJs(ws, CBO_FEEDBACK)), await evalJs(ws, CBO_FEEDBACK));
  check('seven: progress is saved for today', JSON.stringify(await evalJs(ws, `(JSON.parse(localStorage.getItem('yodoku_seven_letters') || '{}'))['${today}']`)) === JSON.stringify({ foundWords: [first] }));
  await pageHealthy(ws, 'seven mid-game');

  // Done for today.
  check('seven: not marked done before Done for today', !JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today)))).includes('seven'));
  check('seven: Done for today press', await evalJs(ws, SV_CLICK_STATUS));
  await sleep(900);
  check('seven: result panel opens on Done for today', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  let panel = await evalJs(ws, PANEL_TEXT);
  check('seven panel: tag DONE', /DONE/.test(panel));
  check('seven panel: result line is tier, points and words', new RegExp(`Beginner · ${svPts(first, board)} point${svPts(first, board) === 1 ? '' : 's'} · 1 word(?!s)`).test(panel), panel.slice(0, 200));
  check('seven panel: no stars below Good', (await evalJs(ws, LM_STARS)) === 0, String(await evalJs(ws, LM_STARS)));
  check('seven panel: no missed-words reveal below Mastermind', !(await evalJs(ws, HAS('[data-yk-sheet="result"] .yk-sanswers'))));
  check('seven panel: practice round offered', await evalJs(ws, `[...document.querySelectorAll('[data-yk-sheet="result"] button')].some((b) => /practice board/i.test(b.textContent))`));
  check('seven panel: no ad inside the pop-up', !(await evalJs(ws, HAS('[data-yk-sheet] [data-yk-ad]'))));
  check('seven: marked done for today', JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today)))).includes('seven'));
  check('seven: today\'s saved entry has done: true and keeps the words', JSON.stringify(await evalJs(ws, `(JSON.parse(localStorage.getItem('yodoku_seven_letters') || '{}'))['${today}']`)) === JSON.stringify({ foundWords: [first], done: true }));
  await pageHealthy(ws, 'seven result panel');
  await pressEscape(ws);
  check('seven: Escape closes the panel', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))));
  check('seven: after the panel closes the game is still playable (keys and tiles stay)', (await evalJs(ws, `${SV_TILES}.length`)) === 7 && (await evalJs(ws, SV_STATUS_BTN)).trim() === 'See result', await evalJs(ws, SV_STATUS_BTN));
  const second = ordered[1];
  await svSubmit(ws, second);
  check('seven: a new word can be entered after closing the panel', (await evalJs(ws, SV_PILL)) === `${svPts(first, board) + svPts(second, board)} pts`, await evalJs(ws, SV_PILL));
  check('seven: a word found after Done keeps the done flag', JSON.stringify(await evalJs(ws, `(JSON.parse(localStorage.getItem('yodoku_seven_letters') || '{}'))['${today}']`)) === JSON.stringify({ foundWords: [first, second], done: true }));
  check('seven: See result reopens the panel', (await evalJs(ws, SV_CLICK_STATUS)) && await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  await pressEscape(ws);

  // Reopening a day marked done shows the panel; closing leaves the game playable.
  await nav(ws, '/seven/play');
  check('seven: reopening a day that was marked done shows the panel', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  await pressEscape(ws);
  check('seven: reopened game resumes with its two words', (await evalJs(ws, SV_PILL)) === `${svPts(first, board) + svPts(second, board)} pts` && (await evalJs(ws, SV_FOUND)).length === 2);

  // Practice round from the panel: no done mark, practice share line.
  await evalJs(ws, SV_CLICK_STATUS);
  await sleep(500);
  await evalJs(ws, CLICK_IN_PANEL('Practice board'));
  await sleep(700);
  check('seven practice: panel closes and a fresh board starts at 0 pts', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && (await evalJs(ws, SV_PILL)) === '0 pts', await evalJs(ws, SV_PILL));
  check('seven practice: card says practice', /practice/i.test(await evalJs(ws, `document.querySelector('.yk-tag').textContent`)), await evalJs(ws, `document.querySelector('.yk-tag').textContent`));
  const pboard = await svBoard(ws);
  check('seven practice: a board from the data file', !!pboard);
  if (pboard) {
    await svSubmit(ws, pboard.words[0]);
    check('seven practice: progress is not saved', JSON.stringify(await evalJs(ws, `(JSON.parse(localStorage.getItem('yodoku_seven_letters') || '{}'))['${today}']`)) === JSON.stringify({ foundWords: [first, second], done: true }));
  }
  await pageHealthy(ws, 'seven practice');

  // Many found words on a small phone: typed row stays above the deck.
  await clearStorage(ws);
  await evalJs(ws, `${svSeen} true`);
  await nav(ws, '/seven/play');
  const b2 = await svBoard(ws);
  await clearStorage(ws);
  await evalJs(ws, `${svSeen} ${svSeed(today, b2.words.slice(0, 14), false)} true`);
  await nav(ws, '/seven/play');
  await svKeyWord(ws, 'plan');
  const vis = await evalJs(ws, `(() => { const d = document.querySelector('[data-yk-deck]').getBoundingClientRect(); const t = document.querySelector('[data-yk-typed]').getBoundingClientRect();
    const order = document.querySelector('.yk-sfounds').compareDocumentPosition(document.querySelector('[data-yk-typed]')) & Node.DOCUMENT_POSITION_FOLLOWING;
    return { typedBottom: t.bottom, typedTop: t.top, deckTop: d.top, foundBeforeTyped: !!order }; })()`);
  check('seven: typedVisible — typed word above the deck at 360 x 640 with 14 words found', vis.typedBottom <= vis.deckTop + 0.5 && vis.typedTop >= 0, JSON.stringify(vis));
  check('seven: found words come before the typed row', vis.foundBeforeTyped, JSON.stringify(vis));
  check('seven: 14 found words show 14 chips', (await evalJs(ws, SV_FOUND)).length === 14);

  // Mastermind reached during the visit opens the panel by itself, once.
  const cut = Math.ceil(b2.maxScore * 0.8);
  const desc = [...b2.words].sort((a, c) => svPts(c, b2) - svPts(a, b2) || a.localeCompare(c));
  const seed = []; let total = 0;
  for (const w of desc) if (total + svPts(w, b2) < cut) { seed.push(w); total += svPts(w, b2); }
  const closer = desc.find((w) => !seed.includes(w));
  await clearStorage(ws);
  await evalJs(ws, `${svSeen} ${svSeed(today, seed, false)} true`);
  await nav(ws, '/seven/play');
  check('seven mastermind: a board just below Mastermind opens no panel', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && (await evalJs(ws, SV_PILL)) === `${total} pts`, await evalJs(ws, SV_PILL));
  await svSubmit(ws, closer);
  await sleep(700);
  check('seven mastermind: reaching Mastermind opens the panel by itself', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  panel = await evalJs(ws, PANEL_TEXT);
  check('seven mastermind panel: tag DONE, Mastermind, 3 stars', /DONE/.test(panel) && /Mastermind/.test(panel) && (await evalJs(ws, LM_STARS)) === 3, panel.slice(0, 160));
  check('seven mastermind: marked done and saved with done: true', JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today)))).includes('seven') && (await evalJs(ws, `(JSON.parse(localStorage.getItem('yodoku_seven_letters') || '{}'))['${today}'].done`)) === true);
  const listed = await evalJs(ws, `[...document.querySelectorAll('[data-yk-sheet="result"] .yk-sanswers .yk-sfound')].map((b) => b.textContent.trim().toLowerCase())`);
  // Rare words are a bonus, never shown as missed.
  const wantMissed = b2.words.filter((w) => ![...seed, closer].includes(w) && !(b2.rare ?? []).includes(w));
  check('seven mastermind panel: missed-words reveal lists only the words not found', JSON.stringify([...listed].sort()) === JSON.stringify([...wantMissed].sort()) && listed.length > 0, `${listed.length} vs ${wantMissed.length}`);
  await pressEscape(ws);
  const extra = desc.find((w) => w !== closer && !seed.includes(w));
  if (extra) {
    await svSubmit(ws, extra);
    await sleep(500);
    check('seven mastermind: the panel does not open again on the next word', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))));
  }

  // Every word found: Perfect, 3 stars, no next tier line.
  await clearStorage(ws);
  await evalJs(ws, `${svSeen} ${svSeed(today, b2.words, false)} true`);
  await nav(ws, '/seven/play');
  check('seven perfect: the card says Perfect and no next tier is offered', /Perfect/.test(await evalJs(ws, `document.querySelector('.yk-card').textContent`)) && !/words? to /.test(await evalJs(ws, `document.querySelector('.yk-card').textContent`)));
  await evalJs(ws, SV_CLICK_STATUS);
  await sleep(700);
  check('seven perfect: panel says Perfect with 3 stars', /Perfect/.test(await evalJs(ws, PANEL_TEXT)) && (await evalJs(ws, LM_STARS)) === 3, (await evalJs(ws, PANEL_TEXT)).slice(0, 160));
  await pressEscape(ws);

  // Old saved data (no done field): resumes with its words, no panel, no errors.
  await clearStorage(ws);
  await evalJs(ws, `${svSeen} true`);
  await nav(ws, '/seven/play');
  const b3 = await svBoard(ws);
  await clearStorage(ws);
  await evalJs(ws, `${svSeen} ${svSeed(today, b3.words.slice(0, 2), false)} true`);
  await drainErrors(ws);
  await nav(ws, '/seven/play');
  const want2 = b3.words.slice(0, 2).map((w) => svPts(w, b3)).reduce((a, c) => a + c, 0);
  check('seven old data: a saved entry with no done flag resumes with two words, no panel', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && (await evalJs(ws, SV_PILL)) === `${want2} pts` && JSON.stringify((await evalJs(ws, SV_FOUND)).sort()) === JSON.stringify([...b3.words.slice(0, 2)].sort()), await evalJs(ws, SV_PILL));
  check('seven old data: not counted as done', !JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today)))).includes('seven'));
  await pageHealthy(ws, 'seven old data');

  // A past day marks that day, not today.
  await clearStorage(ws);
  await evalJs(ws, `${svSeen} true`);
  await nav(ws, `/seven/play?date=${yesterday}`);
  const pb = await svBoard(ws);
  check('seven past day: opens a board', !!pb);
  if (pb) {
    check('seven past day: layout header is gone in the app', !(await evalJs(ws, HAS('button[aria-label="Menu"]'))) && (await evalJs(ws, HAS('[data-yk-topbar]'))));
    await svSubmit(ws, pb.words[0]);
    check('seven past day: a right word scores', (await evalJs(ws, SV_PILL)) === `${svPts(pb.words[0], pb)} pts`, await evalJs(ws, SV_PILL));
    await evalJs(ws, SV_CLICK_STATUS);
    await sleep(800);
    check('seven past day: panel opens', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
    const d = JSON.parse(await evalJs(ws, `JSON.stringify(JSON.parse(localStorage.getItem('yodoku_done_v1') || '{}'))`));
    check('seven past day: marks that day, not today', (d[yesterday] || []).includes('seven') && !(d[today] || []).includes('seven'), JSON.stringify(d));
    await pageHealthy(ws, 'seven past day');
  }

  // Pages that keep the layout header in the app.
  await nav(ws, '/seven/about');
  check('seven: About keeps the layout header in the app', await evalJs(ws, HAS('button[aria-label="Menu"]')));

  // Loading state is padded with a Back link.
  await nav(ws, '/seven/play', 50);
  const early = await evalJs(ws, `(() => { const s = document.querySelector('.yk-sstate'); return s ? { back: !!s.querySelector('a[href="/"]'), pad: parseFloat(getComputedStyle(s).paddingLeft) } : null; })()`);
  check('seven: loading state sits in a padded box with a Back link (or loaded already)', early === null || (early.back && early.pad >= 12), JSON.stringify(early));
}

async function sevenWeb(ws) {
  await clearStorage(ws);
  await nav(ws, '/seven/play');
  check('seven web: layout header with Home link', await evalJs(ws, HAS('header a[href="/"]')));
  check('seven web: no text box', (await evalJs(ws, `document.querySelectorAll('input, textarea').length`)) === 0);
  await pressEscape(ws);
  const board = await svBoard(ws);
  check('seven web: board with 7 tiles', !!board);
  if (!board) return;
  const first = [...board.words].sort((a, b) => svPts(a, board) - svPts(b, board) || a.localeCompare(b))[0];
  await svSubmit(ws, first);
  check('seven web: letter keys and Enter submit a word', (await evalJs(ws, SV_PILL)) === `${svPts(first, board)} pts`, await evalJs(ws, SV_PILL));
  check('seven web: Menu button present', await evalJs(ws, HAS('button[aria-label="Menu"]')));
  check('seven web: no ad place on this page (it has none)', !(await evalJs(ws, HAS('[data-yk-ad]'))));
  await pageHealthy(ws, 'seven web');
}

/** Pictures to compare with the drawing: help, game, Done panel, finished game at 360, many words at 360. */
async function sevenShots(ws) {
  const today = await evalJs(ws, DAY_JS(0));
  await setViewport(ws, { width: 390, height: 844 });
  await clearStorage(ws);
  await nav(ws, '/seven/play');
  await shot(ws, 'seven-help');
  await pressEscape(ws);
  const board = await svBoard(ws);
  await clearStorage(ws);
  await evalJs(ws, `${svSeen} ${svSeed(today, board.words.slice(0, 5), false)} true`);
  await nav(ws, '/seven/play');
  await svKeyWord(ws, board.words[8].slice(0, 3));
  await shot(ws, 'seven-game');
  await evalJs(ws, SV_CLICK_STATUS);
  await sleep(900);
  await shot(ws, 'seven-result');
  await setViewport(ws, PHONE);
  await pressEscape(ws);
  await shot(ws, 'seven-finished-360');
  await clearStorage(ws);
  await evalJs(ws, `${svSeen} ${svSeed(today, board.words.slice(0, 14), false)} true`);
  await nav(ws, '/seven/play');
  await svKeyWord(ws, 'plan');
  await shot(ws, 'seven-many-360');
}

// ── Main ────────────────────────────────────────────────────────────────────

// ── Tabs: Today, Past and the bottom tab bar (app only) ──────────────────────
const TAB_HREFS = ['/', '/past', '/stats', '/settings'];
const rectOf = (sel, i = 0) => `(() => { const e = document.querySelectorAll('${sel}')[${i}]; if (!e) return null; const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, w: r.width, h: r.height, left: r.left, right: r.right }; })()`;

async function tabsApp(ws) {
  await setViewport(ws, PHONE);
  await clearStorage(ws);
  const today = await evalJs(ws, DAY_JS(0));

  // Today tab, nothing done yet.
  await nav(ws, '/');
  check('tabs: app / has the tab bar', await evalJs(ws, HAS('[data-yk-tabbar]')));
  const hrefs = await evalJs(ws, `[...document.querySelectorAll('[data-yk-tabbar] a')].map((a) => a.getAttribute('href'))`);
  check('tabs: tab bar links /, /past, /stats, /settings', JSON.stringify(hrefs) === JSON.stringify(TAB_HREFS), JSON.stringify(hrefs));
  const labels = await evalJs(ws, `[...document.querySelectorAll('[data-yk-tabbar] a')].map((a) => a.textContent.trim())`);
  check('tabs: tab labels TODAY PAST STATS MORE', JSON.stringify(labels) === JSON.stringify(['TODAY', 'PAST', 'STATS', 'MORE']), JSON.stringify(labels));
  const small = await evalJs(ws, `[...document.querySelectorAll('[data-yk-tabbar] a')].filter((a) => { const r = a.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).length`);
  check('tabs: every tab link is at least 44 x 44 px', small === 0, `${small} too small`);
  check('tabs: Today link is the active one', await evalJs(ws, `document.querySelector('[data-yk-tabbar] a[href="/"]').getAttribute('aria-current') === 'page'`));
  check('tabs: 7 game rows', (await evalJs(ws, `document.querySelectorAll('[data-yk-row]').length`)) === 7);
  const rows = await evalJs(ws, `[...document.querySelectorAll('[data-yk-row]')].filter((a) => { const r = a.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).length`);
  check('tabs: every game row is at least 44 x 44 px', rows === 0, `${rows} too small`);
  check('tabs: nothing done shows 0 of 7', /0 of 7/.test(await evalJs(ws, `document.querySelector('[data-yk-today-count]')?.textContent || ''`)));
  check('tabs: PLAY NEXT starts with Clear the String', (await evalJs(ws, `document.querySelector('[data-yk-playnext]')?.getAttribute('href')`)) === '/lettermix/play');
  await evalJs(ws, `window.scrollTo(0, document.documentElement.scrollHeight); true`);
  await sleep(300);
  const last = await evalJs(ws, rectOf('[data-yk-row]', 6));
  const bar = await evalJs(ws, rectOf('[data-yk-tabbar]'));
  check('tabs: last game row is fully above the tab bar after scrolling down', !!last && !!bar && last.bottom <= bar.top + 0.5, `row bottom ${last?.bottom}, bar top ${bar?.top}`);
  await pageHealthy(ws, 'tabs Today (nothing done)');

  // Two games done: the count and the next game follow the done list.
  await evalJs(ws, `localStorage.setItem('yodoku_done_v1', JSON.stringify({ '${today}': ['lettermix', 'changebyone'] })); true`);
  await reload(ws);
  check('tabs: 2 done shows 2 of 7', /2 of 7/.test(await evalJs(ws, `document.querySelector('[data-yk-today-count]')?.textContent || ''`)));
  check('tabs: PLAY NEXT points to /wordpool/play', (await evalJs(ws, `document.querySelector('[data-yk-playnext]')?.getAttribute('href')`)) === '/wordpool/play');
  const segs = await evalJs(ws, `({ all: document.querySelectorAll('[data-yk-seg]').length, on: document.querySelectorAll('[data-yk-seg][data-on]').length })`);
  check('tabs: 7-part bar with 2 filled', segs.all === 7 && segs.on === 2, JSON.stringify(segs));
  check('tabs: 2 rows show a check', (await evalJs(ws, `document.querySelectorAll('[data-yk-row][data-done]').length`)) === 2);

  // Going into a game hides the bar; coming back re-reads the done list.
  await evalJs(ws, `document.querySelector('[data-yk-playnext]').click(); true`);
  await sleep(1500);
  check('tabs: PLAY NEXT opens /wordpool/play', (await evalJs(ws, 'location.pathname')) === '/wordpool/play');
  check('tabs: no tab bar inside a game', !(await evalJs(ws, HAS('[data-yk-tabbar]'))));
  await evalJs(ws, `(() => { const k = 'yodoku_done_v1'; const l = JSON.parse(localStorage.getItem(k) || '{}'); l['${today}'] = [...(l['${today}'] || []), 'wordpool']; localStorage.setItem(k, JSON.stringify(l)); window.dispatchEvent(new Event('yk-done-change')); return true; })()`);
  await evalJs(ws, `history.back(); true`);
  await sleep(1500);
  check('tabs: back on / after the game', (await evalJs(ws, 'location.pathname')) === '/');
  check('tabs: after the game the card shows 3 of 7', /3 of 7/.test(await evalJs(ws, `document.querySelector('[data-yk-today-count]')?.textContent || ''`)));
  check('tabs: PLAY NEXT moved on to ORDERLE', (await evalJs(ws, `document.querySelector('[data-yk-playnext]')?.getAttribute('href')`)) === '/orderle/play');

  await nav(ws, '/orderle/play');
  check('tabs: no tab bar inside /orderle/play', !(await evalJs(ws, HAS('[data-yk-tabbar]'))));

  // All seven done.
  await evalJs(ws, `localStorage.setItem('yodoku_done_v1', JSON.stringify({ '${today}': ['lettermix','changebyone','wordpool','orderle','fermi','quiz','seven'] })); true`);
  await nav(ws, '/');
  check('tabs: all done shows All 7 done and no PLAY NEXT', /All 7 done/.test(await evalJs(ws, `document.body.textContent`)) && !(await evalJs(ws, HAS('[data-yk-playnext]'))));

  // Past tab: the 1st of the month all done, the 2nd two games.
  await evalJs(ws, `localStorage.clear(); true`);
  const earlyInMonth = Number(today.slice(8)) <= 2;
  const month = await evalJs(ws, `(() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - ${earlyInMonth ? 1 : 0}); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); })()`);
  const d1 = `${month}-01`;
  const d2 = `${month}-02`;
  await evalJs(ws, `localStorage.setItem('yodoku_play_log', JSON.stringify({ '${d1}': ['lettermix','changebyone','wordpool','orderle','fermi','quiz','seven'], '${d2}': ['lettermix','changebyone'] })); localStorage.setItem('yodoku_full', '1'); true`); // Full on: the 2nd of the month is an old day, locked in the app without it
  await nav(ws, '/past');
  check('tabs: app /past has the tab bar with Past active', (await evalJs(ws, `document.querySelector('[data-yk-tabbar] a[aria-current="page"]')?.getAttribute('href')`)) === '/past');
  if (earlyInMonth) await evalJs(ws, `document.querySelector('[data-yk-prev]').click(); true`);
  await sleep(300);
  check('tabs: Past shows a month grid', (await evalJs(ws, `document.querySelectorAll('[data-yk-day]').length`)) >= 28);
  check('tabs: the grid starts on Monday (header row)', (await evalJs(ws, `[...document.querySelectorAll('[data-yk-weekday]')].map((e) => e.textContent.trim()[0]).join('')`)) === 'MTWTFSS');
  check('tabs: 1st (all 7) is gold', await evalJs(ws, `document.querySelector('[data-yk-day="${d1}"]')?.hasAttribute('data-gold')`));
  check('tabs: 2nd shows 2/7', /2\s*\/\s*7/.test(await evalJs(ws, `document.querySelector('[data-yk-day="${d2}"]')?.textContent || ''`)));
  check('tabs: 3rd (nothing) is not gold and shows no count', await evalJs(ws, `(() => { const e = document.querySelector('[data-yk-day="${month}-03"]'); return !!e && !e.hasAttribute('data-gold') && !/\\/7/.test(e.textContent); })()`));
  const cellSmall = await evalJs(ws, `[...document.querySelectorAll('button[data-yk-day]')].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).length`);
  check('tabs: every day button is at least 44 x 44 px', cellSmall === 0, `${cellSmall} too small`);
  await pageHealthy(ws, 'tabs Past');
  await evalJs(ws, `document.querySelector('[data-yk-day="${d2}"]').click(); true`);
  await sleep(300);
  check('tabs: day card lists 7 games', (await evalJs(ws, `document.querySelectorAll('[data-yk-daycard] a[data-yk-game]').length`)) === 7);
  check('tabs: day card marks 2 done and 5 missed', (await evalJs(ws, `document.querySelectorAll('[data-yk-daycard] a[data-yk-game][data-done]').length`)) === 2);
  const missed = await evalJs(ws, `(() => { const a = document.querySelector('[data-yk-daycard] a[data-yk-missed]'); return a ? { t: a.textContent.trim(), h: a.getAttribute('href') } : null; })()`);
  check('tabs: Play the 5 you missed links to the first missed game on that day', !!missed && /Play the 5 you missed/i.test(missed.t) && missed.h === `/wordpool/${d2}`, JSON.stringify(missed));
  const gameLinks = await evalJs(ws, `[...document.querySelectorAll('[data-yk-daycard] a[data-yk-game]')].map((a) => a.getAttribute('href'))`);
  check('tabs: day card game links carry the date', gameLinks.includes(`/lettermix/play/${d2}/easy`) && gameLinks.includes(`/changebyone/play/${d2}`) && gameLinks.includes(`/orderle/play?date=${d2}`), JSON.stringify(gameLinks));
  const cardSmall = await evalJs(ws, `[...document.querySelectorAll('[data-yk-daycard] a')].filter((a) => { const r = a.getBoundingClientRect(); return r.height < 44; }).length`);
  check('tabs: day card links are at least 44 px tall', cardSmall === 0, `${cardSmall} too short`);
  await pageHealthy(ws, 'tabs Past day card');

  // The earliest month holds the latest of the seven start dates (7 Letters, 2026-08-23).
  await nav(ws, '/past');
  for (let i = 0; i < 60 && !(await evalJs(ws, `document.querySelector('[data-yk-prev]').disabled`)); i++) {
    await evalJs(ws, `document.querySelector('[data-yk-prev]').click(); true`);
    await sleep(60);
  }
  check('tabs: Previous stops at August 2026', /August 2026/i.test(await evalJs(ws, `document.querySelector('[data-yk-month]')?.textContent || ''`)));
  check('tabs: a day before 23 Aug 2026 cannot be tapped', await evalJs(ws, `(() => { const e = document.querySelector('[data-yk-day="2026-08-22"]'); return !!e && e.tagName !== 'BUTTON' && !e.matches('a'); })()`));
  check('tabs: 23 Aug 2026 can be tapped', await evalJs(ws, `document.querySelector('[data-yk-day="2026-08-23"]')?.tagName === 'BUTTON'`));
  await nav(ws, '/past');
  const tomorrow = await evalJs(ws, DAY_JS(1));
  if (tomorrow.slice(0, 7) === today.slice(0, 7)) {
    check('tabs: a future day cannot be tapped', await evalJs(ws, `(() => { const e = document.querySelector('[data-yk-day="${tomorrow}"]'); return !!e && e.tagName !== 'BUTTON'; })()`));
  }
  check('tabs: today is marked on the grid', await evalJs(ws, `document.querySelector('[data-yk-day="${today}"]')?.hasAttribute('data-today')`));

  // Stats and Settings keep their pages and gain the bar.
  for (const [path, tab] of [['/stats', '/stats'], ['/settings', '/settings']]) {
    await nav(ws, path);
    check(`tabs: app ${path} has the tab bar`, await evalJs(ws, HAS('[data-yk-tabbar]')));
    check(`tabs: ${path} is the active tab`, (await evalJs(ws, `document.querySelector('[data-yk-tabbar] a[aria-current="page"]')?.getAttribute('href')`)) === tab);
    await pageHealthy(ws, `tabs ${path}`);
  }
  await nav(ws, '/privacy');
  check('tabs: no tab bar on /privacy', !(await evalJs(ws, HAS('[data-yk-tabbar]'))));
}

// ── Android Back on the tabs, and the "new after update" notice ──────────────
// The injected bridge makes @capacitor/app use its web version, whose listeners
// can be fired by hand: that is the phone's Back button here.
const BACK = `(Capacitor.Plugins.App.notifyListeners('backButton', {}), true)`;
const PATH = 'location.pathname';
const EXIT_TOAST = `/press back again to exit/i.test(document.body.innerText)`;
const clickTab = (href) => `(document.querySelector('[data-yk-tabbar] a[href="${href}"]').click(), true)`;

async function tabsBack(ws) {
  await setViewport(ws, PHONE);
  await clearStorage(ws);
  await nav(ws, '/');
  const back = async () => { await evalJs(ws, BACK); await sleep(450); };

  // Today -> Past -> Today -> Back: the exit toast, still on Today.
  await evalJs(ws, clickTab('/past')); await sleep(400);
  await evalJs(ws, clickTab('/')); await sleep(400);
  const histBefore = await evalJs(ws, 'history.length');
  await evalJs(ws, clickTab('/past')); await sleep(300);
  await evalJs(ws, clickTab('/')); await sleep(300);
  check('tabs back: switching tabs does not grow the history', (await evalJs(ws, 'history.length')) === histBefore, String(histBefore));
  await back();
  check('tabs back: Back on Today shows the exit toast', await evalJs(ws, EXIT_TOAST));
  check('tabs back: Back on Today stays on /', (await evalJs(ws, PATH)) === '/', await evalJs(ws, PATH));

  // Past -> Back -> Today.
  await evalJs(ws, clickTab('/past')); await sleep(400);
  await back();
  check('tabs back: Back on Past goes to /', (await evalJs(ws, PATH)) === '/', await evalJs(ws, PATH));
  // Stats and More too.
  await evalJs(ws, clickTab('/stats')); await sleep(400);
  await back();
  check('tabs back: Back on Stats goes to /', (await evalJs(ws, PATH)) === '/', await evalJs(ws, PATH));
  await evalJs(ws, clickTab('/settings')); await sleep(400);
  await back();
  check('tabs back: Back on More goes to /', (await evalJs(ws, PATH)) === '/', await evalJs(ws, PATH));

  // Game -> help sheet -> Back closes the sheet; Back again leaves the game for Today.
  await evalJs(ws, `(document.querySelector('[data-yk-row]').click(), true)`); await sleep(1500);
  check('tabs back: a row opens its game', /\/play/.test(await evalJs(ws, PATH)), await evalJs(ws, PATH));
  await evalJs(ws, `(document.querySelector('[data-yk-help]').click(), true)`); await sleep(500);
  check('tabs back: the help sheet is open', await evalJs(ws, HAS('[data-yk-sheet]')));
  await back();
  check('tabs back: Back closes the sheet and the game stays', !(await evalJs(ws, HAS('[data-yk-sheet]'))) && /\/play/.test(await evalJs(ws, PATH)), await evalJs(ws, PATH));
  await back();
  check('tabs back: Back on the game goes to /', (await evalJs(ws, PATH)) === '/', await evalJs(ws, PATH));
}

// expectWaiting false: today is inside every game's built-in supply, so nothing shows.
// expectWaiting true: run with PIN_DATE past the supply (ONLY=supply), so games are waiting.
async function tabsSupply(ws, expectWaiting) {
  await setViewport(ws, PHONE);
  await clearStorage(ws);
  await nav(ws, '/');
  const notice = await evalJs(ws, `!!document.querySelector('a[href*="play.google"]')`);
  const tags = await evalJs(ws, `document.querySelectorAll('[data-yk-new]').length`);
  if (expectWaiting) {
    check('supply: waiting games show the notice', notice === true);
    check('supply: waiting games have the tag on their row', tags > 0, String(tags));
    const fit = await evalJs(ws, `[...document.querySelectorAll('[data-yk-row]')].filter((r) => r.querySelector('[data-yk-new]')).every((r) => { const n = r.querySelector('.yk-row__name'); const b = r.getBoundingClientRect(); return n.getBoundingClientRect().height < 30 && r.scrollWidth <= b.width + 1; })`);
    check('supply: the tag does not wrap the name or overflow the row', fit === true);
  } else {
    check('supply: nothing waiting, no notice', notice === false);
    check('supply: nothing waiting, no tag', tags === 0, String(tags));
  }
  await nav(ws, '/');
}

// Update day: games finished before the update live only in each game's own
// saved data, not in yodoku_done_v1. Today must count them without opening them.
async function tabsUpdateDay(ws) {
  await setViewport(ws, PHONE);
  await clearStorage(ws);
  const today = await evalJs(ws, DAY_JS(0));
  const seed = {
    yodoku_lettermix_completed: { [`lettermix_${today}_easy`]: { words: ['seed'] } },
    yodoku_wordpool_daily: { [today]: { levels: { 1: { words: ['seed'], hintsUsed: 0 } }, unlockedLevel: 2 } },
    // ORDERLE over (counts), FERMI still going (does not).
    yodoku_resume_v1: { orderle: { d: today, t: 0, s: { over: true, won: true, attempts: 3 } }, fermi: { d: today, t: 0, s: { over: false, won: false, attempts: 2 } } },
    yodoku_quiz_done_v2: { [today]: { date: today, answers: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] } },
    // 7 Letters with words but not done (does not count).
    yodoku_seven_letters: { [today]: { foundWords: ['seed'] } },
  };
  await evalJs(ws, `(() => { const s = ${JSON.stringify(seed)}; for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); return true; })()`);
  await nav(ws, '/');
  const count = await evalJs(ws, `document.querySelector('[data-yk-today-count]')?.textContent || ''`);
  check('update day: games finished before the update count on Today (4 of 7)', /4 of 7/.test(count), count);
  check('update day: PLAY NEXT skips them and points to /changebyone/play', (await evalJs(ws, `document.querySelector('[data-yk-playnext]')?.getAttribute('href')`)) === '/changebyone/play');
  const logged = JSON.parse(await evalJs(ws, DONE_FOR(`'${today}'`))).sort();
  check('update day: they are written into the done list', JSON.stringify(logged) === JSON.stringify(['lettermix', 'orderle', 'quiz', 'wordpool']), JSON.stringify(logged));
  // A 7 Letters day ended with Done for today counts too.
  await evalJs(ws, `(() => { localStorage.setItem('yodoku_seven_letters', JSON.stringify({ '${today}': { foundWords: ['seed'], done: true } })); return true; })()`);
  await reload(ws);
  const count2 = await evalJs(ws, `document.querySelector('[data-yk-today-count]')?.textContent || ''`);
  check('update day: a 7 Letters day marked done counts (5 of 7)', /5 of 7/.test(count2), count2);
  await pageHealthy(ws, 'tabs update day');
}

// Midnight: a game played for one day while the app stays open past midnight
// must still go into that day's play log (the streak), not only the new day's.
const CLOCK_SHIFT = `(() => { const R = Date; const off = () => Number(sessionStorage.getItem('__clockOff') || 0);
  class D extends R { constructor(...a) { if (a.length === 0) super(R.now() + off()); else super(...a); } static now() { return R.now() + off(); } }
  window.Date = D; })();`;
async function playLogMidnight(ws) {
  await setViewport(ws, PHONE);
  const shift = await send(ws, 'Page.addScriptToEvaluateOnNewDocument', { source: CLOCK_SHIFT });
  await clearStorage(ws);
  await nav(ws, '/');
  const day1 = await evalJs(ws, DAY_JS(0));
  // Played day 1's quiz after the last write of the log, then the clock passes midnight.
  await evalJs(ws, `(() => { localStorage.setItem('yodoku_quiz_done_v2', JSON.stringify({ '${day1}': { date: '${day1}', answers: [0,0,0,0,0,0,0,0,0,0] } })); sessionStorage.setItem('__clockOff', String(24 * 3600 * 1000)); return true; })()`);
  const day2 = await evalJs(ws, DAY_JS(0));
  check('midnight: the test clock moved to the next day', day2 !== day1, `${day1} -> ${day2}`);
  // Same session: open Stats through the tab bar (it writes the log).
  await evalJs(ws, `document.querySelector('[data-yk-tabbar] a[href="/stats"]').click(); true`);
  await sleep(1500);
  const LOG = `JSON.parse(localStorage.getItem('yodoku_play_log') || '{}')`;
  const log = await evalJs(ws, LOG);
  check('midnight: the day played before midnight is in the play log', (log[day1] || []).includes('quiz'), JSON.stringify(log));
  // A new session that starts after midnight does not fill in the day before.
  await evalJs(ws, `localStorage.removeItem('yodoku_play_log'); true`);
  await reload(ws);
  await nav(ws, '/stats');
  const fresh = await evalJs(ws, LOG);
  check('midnight: a new session after midnight does not credit the day before', !(day1 in fresh), JSON.stringify(fresh));
  await evalJs(ws, `sessionStorage.removeItem('__clockOff'); true`);
  await send(ws, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: shift.identifier });
  await nav(ws, '/');
}

async function tabsWeb(ws) {
  await clearStorage(ws);
  await nav(ws, '/');
  check('tabs web: / has no tab bar', !(await evalJs(ws, HAS('[data-yk-tabbar]'))));
  check('tabs web: / keeps the existing Home (no Today tab)', !(await evalJs(ws, HAS('[data-yk-today-count], [data-yk-row]'))));
  await nav(ws, '/past');
  check('tabs web: /past goes back to /', (await evalJs(ws, 'location.pathname')) === '/');
  await nav(ws, '/stats');
  check('tabs web: /stats has no tab bar', !(await evalJs(ws, HAS('[data-yk-tabbar]'))));
}

async function tabsShots(ws) {
  await clearStorage(ws);
  const today = await evalJs(ws, DAY_JS(0));
  const month = today.slice(0, 7);
  await evalJs(ws, `localStorage.setItem('yodoku_done_v1', JSON.stringify({ '${today}': ['lettermix', 'changebyone'] }));
    localStorage.setItem('yodoku_play_log', JSON.stringify({ '${month}-01': ['lettermix','changebyone','wordpool','orderle','fermi','quiz','seven'], '${month}-02': ['lettermix','changebyone'], '${month}-03': ['quiz'], '${month}-05': ['lettermix','changebyone','wordpool','orderle','fermi','quiz'] })); true`);
  for (const [w, h] of [[360, 640], [390, 844]]) {
    await setViewport(ws, { width: w, height: h });
    await nav(ws, '/');
    await shot(ws, `tabs-today-${w}`);
    await nav(ws, '/past');
    await evalJs(ws, `(document.querySelector('[data-yk-day="${month}-02"]') || {click(){}}).click(); true`);
    await shot(ws, `tabs-past-${w}`);
  }
  await setViewport(ws, PHONE);
}

// ── Final-review fixes (one block of checks per finding) ────────────────────
const WORDS_CBO = () => JSON.parse(readFileSync(new URL('../public/words-cbo.json', import.meta.url), 'utf8'));
const subLetters = (sub, whole) => { const c = {}; for (const ch of whole) c[ch] = (c[ch] || 0) + 1; for (const ch of sub) { if (!c[ch]) return false; c[ch]--; } return true; };
/** A real word that uses up (nearly all of) one solution word's letters but is not a solution word: the "bonus" that spoils a level. */
function spoilerFor(puzzle) {
  const words = WORDS_CBO();
  for (const w of puzzle.solutionWords) {
    for (const len of [w.length, w.length - 1]) {
      if (len < 2) continue;
      const x = (words[String(len)] || []).find((c) => !puzzle.solutionWords.includes(c) && subLetters(c, w));
      if (x) return { target: w, bonus: x };
    }
  }
  return null;
}
const LM_START_OVER = `[...document.querySelectorAll('.yk-status button')].filter((b) => b.textContent.trim() === 'Start over')`;
const LM_TAG = `((document.querySelector('[data-yk-sheet="result"] .yk-result__tag') || {}).textContent || '').trim()`;
async function lmKeyWord(ws, w) { for (const ch of w) await evalJs(ws, KEY_DOWN(ch)); await evalJs(ws, KEY_DOWN('Enter')); await sleep(350); }

/** Finding 1: Clear the String must always let the player start over. */
async function lettermixRestart(ws) {
  const { byLevel } = todayLetterMix();
  const easy = byLevel.easy;
  const n = easy.solutionWords.length;
  const spoil = spoilerFor(easy);
  check('lettermix restart: a real spoiler word exists for today\'s Easy (check set-up)', !!spoil, JSON.stringify(spoil));
  if (!spoil) return;
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['lettermix'])); true`);
  await nav(ws, '/lettermix/play');
  check('lettermix restart: no Start over before any word is found', (await evalJs(ws, `${LM_START_OVER}.length`)) === 0);
  await lmKeyWord(ws, easy.solutionWords[0]);
  check('lettermix restart: Start over shows after one word', (await evalJs(ws, `${LM_START_OVER}.length`)) === 1);
  const geo = await evalJs(ws, `(() => { const b = ${LM_START_OVER}[0]; if (!b) return null; const r = b.getBoundingClientRect(); const c = getComputedStyle(b);
    return { w: r.width, h: r.height, bg: c.backgroundColor, ink: c.color, border: c.borderTopColor }; })()`);
  check('lettermix restart: Start over is white on ink and at least 44 x 44', !!geo && geo.w >= 43.5 && geo.h >= 43.5 && geo.bg === 'rgb(255, 255, 255)' && geo.ink === 'rgb(20, 20, 20)', JSON.stringify(geo));
  check('lettermix restart: Start over is in the status row beside the level chips', (await evalJs(ws, LM_STATUS_BTNS)) === 'Easy|Medium|Hard|Start over', await evalJs(ws, LM_STATUS_BTNS));
  // Start over: the full string and 0 found.
  await evalJs(ws, `${LM_START_OVER}[0].click(); true`);
  await sleep(400);
  check('lettermix restart: Start over restores every tile and "0 of N found"', (await evalJs(ws, `${LM_TILES}.length`)) === easy.scrambledLetters.length && (await evalJs(ws, LM_PILL)) === `0 of ${n} found`, `${await evalJs(ws, `${LM_TILES}.length`)} / ${await evalJs(ws, LM_PILL)}`);
  check('lettermix restart: Start over is gone again with nothing found', (await evalJs(ws, `${LM_START_OVER}.length`)) === 0);
  // The spoiler path (fresh start, so it does not lean on Start over): every solution word but one, then a real bonus word that uses its letters.
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['lettermix'])); true`);
  await nav(ws, '/lettermix/play');
  for (const w of easy.solutionWords) if (w !== spoil.target) await lmKeyWord(ws, w);
  await lmKeyWord(ws, spoil.bonus);
  await sleep(400);
  const left = await evalJs(ws, `${LM_TILES}.length`);
  check('lettermix restart: spoiler leaves fewer than 2 tiles and the level unwon', left < 2 || (await evalJs(ws, HAS('[data-yk-sheet="result"]'))), `${left} tiles, ${await evalJs(ws, LM_PILL)}`);
  check('lettermix restart: the Stuck panel opens (tag STUCK) with Try again', (await evalJs(ws, LM_TAG)) === 'STUCK' && /Try again/.test(await evalJs(ws, PANEL_TEXT)), `${await evalJs(ws, LM_TAG)} / ${(await evalJs(ws, PANEL_TEXT)).slice(0, 100)}`);
  await evalJs(ws, CLICK_IN_PANEL('Try again'));
  await sleep(400);
  check('lettermix restart: Try again restores the full string', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && (await evalJs(ws, `${LM_TILES}.length`)) === easy.scrambledLetters.length && (await evalJs(ws, LM_PILL)) === `0 of ${n} found`);
  // After a reload the stuck state is still reachable (saved), not a dead end.
  for (const w of easy.solutionWords) if (w !== spoil.target) await lmKeyWord(ws, w);
  await lmKeyWord(ws, spoil.bonus);
  await sleep(300);
  await reload(ws);
  check('lettermix restart: after a reload the Stuck panel is still there', (await evalJs(ws, LM_TAG)) === 'STUCK', await evalJs(ws, LM_TAG));
  await pressEscape(ws);
  check('lettermix restart: with the panel closed Start over is still offered', (await evalJs(ws, `${LM_START_OVER}.length`)) === 1);
  await evalJs(ws, `${LM_START_OVER}[0].click(); true`);
  await sleep(400);
  check('lettermix restart: Start over after a stuck level gives the full string', (await evalJs(ws, `${LM_TILES}.length`)) === easy.scrambledLetters.length && (await evalJs(ws, LM_PILL)) === `0 of ${n} found`);
  // Won level: no Start over.
  for (const w of easy.solutionWords) await lmKeyWord(ws, w);
  await sleep(400);
  check('lettermix restart: result panel on the won level', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  await pressEscape(ws);
  check('lettermix restart: no Start over on a won level', (await evalJs(ws, `${LM_START_OVER}.length`)) === 0);
  // Help line.
  await evalJs(ws, `document.querySelector('[data-yk-help]').click()`);
  await sleep(400);
  const help = await evalJs(ws, `(document.querySelector('[data-yk-sheet="help"]') || {}).textContent || ''`);
  check('lettermix restart: help says what Start over does', /Start over/.test(help) && /full string/i.test(help), help.slice(-200));
  await pressEscape(ws);
  await pageHealthy(ws, 'lettermix restart');
}

/** One real share from the open result panel; returns the share text's lines. */
async function sharedLines(ws) {
  await evalJs(ws, STUB_SHARE);
  await evalJs(ws, CLICK_IN_PANEL('Share'));
  await sleep(700);
  await evalJs(ws, CLICK_IN_PANEL('Share', true));
  await sleep(700);
  const s = JSON.parse((await evalJs(ws, 'JSON.stringify(window.__shared)')) || 'null');
  return s ? s.text.split('\n') : [];
}

/** Finding 7 (Clear the String): the share names a level that is not Easy. */
async function lettermixShare(ws) {
  const { today, byLevel } = todayLetterMix();
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['lettermix'])); localStorage.setItem('yodoku_lettermix_completed', JSON.stringify({ ${JSON.stringify(`lettermix_${today}_medium`)}: { words: ${JSON.stringify(byLevel.medium.solutionWords)}, hintsUsed: 0 }, ${JSON.stringify(`lettermix_${today}_easy`)}: { words: ${JSON.stringify(byLevel.easy.solutionWords)}, hintsUsed: 0 } })); true`);
  await nav(ws, '/lettermix/play/medium');
  check('lettermix share: Medium panel is open', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  const m = await sharedLines(ws);
  check('lettermix share: Medium result line starts with "Medium · "', /^[★☆]{3} Medium · All \d+ words found/.test(m[1] || ''), JSON.stringify(m));
  await nav(ws, '/lettermix/play');
  const e = await sharedLines(ws);
  check('lettermix share: Easy (the counting level) share has no level name', /^[★☆]{3} All \d+ words found/.test(e[1] || ''), JSON.stringify(e));
}

/** Finding 7 and 8: Change by One shares name the ladder, and the panel shows no hint line. */
async function changebyoneShare(ws) {
  const today = await evalJs(ws, DAY_JS(0));
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['changebyone'])); true`);
  await nav(ws, '/changebyone/play');
  const goals = await cboReadGoals(ws);
  await evalJs(ws, `localStorage.setItem('cbo_daily_${today}', ${JSON.stringify(cboSeed(today, goals, { won: [4, 5, 6, 7] }))}); localStorage.setItem('cbo_hintsUsed', JSON.stringify({ 4: 2, 7: 3 })); true`);
  await nav(ws, '/changebyone/play');
  check('changebyone share: the 7-letter panel is open', (await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && (await evalJs(ws, PANEL_TEXT)).includes('Solved in'));
  check('changebyone panel: no hint line (hints are not saved per day)', !/hints? used/i.test(await evalJs(ws, PANEL_TEXT)), (await evalJs(ws, PANEL_TEXT)).slice(0, 220));
  const s7 = await sharedLines(ws);
  check('changebyone share: the 7-letter share starts with "7 letters · "', /^[★☆]{3} 7 letters · Solved in \d+ moves?/.test(s7[1] || ''), JSON.stringify(s7));
  await pressEscape(ws);
  await evalJs(ws, cboChip(4));
  await sleep(500);
  check('changebyone share: the 4-letter panel is open', await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  const s4 = await sharedLines(ws);
  check('changebyone share: the 4-letter (counting) share has no ladder name', /^[★☆]{3} Solved in \d+ moves?/.test(s4[1] || ''), JSON.stringify(s4));
  check('changebyone panel: no hint line on the 4-letter panel either', !/hints? used/i.test(await evalJs(ws, PANEL_TEXT)));
}

/** Finding 7 (Word Pool): the share names a level above L1. */
async function wordpoolShare(ws) {
  const today = await evalJs(ws, DAY_JS(0));
  await clearStorage(ws);
  await evalJs(ws, `${wpSeen} true`);
  await nav(ws, '/wordpool/play');
  const cat = await wpCategory(ws);
  if (!cat) { check('wordpool share: category found', false); return; }
  await evalJs(ws, `localStorage.setItem('yodoku_wordpool_daily', JSON.stringify({ '${today}': ${wpEntry(cat, cat.levels.length)} })); true`);
  await nav(ws, '/wordpool/play');
  const last = cat.levels[cat.levels.length - 1];
  check('wordpool share: the last level panel is open', (await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && last.level >= 2);
  const s = await sharedLines(ws);
  check(`wordpool share: an L${last.level} share starts with "L${last.level} · "`, new RegExp(`^[★☆]{3} L${last.level} · \\d+ words?, \\d+ hints?`).test(s[1] || ''), JSON.stringify(s));
  await pressEscape(ws);
  await evalJs(ws, wpChip(1));
  await sleep(500);
  const s1 = await sharedLines(ws);
  check('wordpool share: the L1 (counting) share has no level name', /^[★☆]{3} \d+ words?, \d+ hints?/.test(s1[1] || ''), JSON.stringify(s1));
}

/** Finding 3 is checked inside orderleApp; finding 4: the Quiz loading and error boxes. */
async function quizStates(ws) {
  for (const mode of ['hang', 'fail']) {
    const patch = `(() => { const f = window.fetch; window.fetch = (u, ...r) => String(u).includes('quiz-bank') ? ${mode === 'hang' ? 'new Promise(() => {})' : 'Promise.reject(new Error("x"))'} : f(u, ...r); })();`;
    const id = await send(ws, 'Page.addScriptToEvaluateOnNewDocument', { source: patch });
    await nav(ws, '/quiz/play', 1500);
    const s = await evalJs(ws, `(() => { const e = document.querySelector('.yk-qstate'); if (!e) return null;
      const a = [...e.querySelectorAll('a')].find((x) => /Back/.test(x.textContent));
      return { pad: parseFloat(getComputedStyle(e).paddingLeft), back: a ? a.getAttribute('href') : null, text: e.textContent.slice(0, 60), h: a ? a.getBoundingClientRect().height : 0 }; })()`);
    check(`quiz app ${mode === 'hang' ? 'loading' : 'error'} state: padded box with a Back link to /`, !!s && s.pad >= 12 && s.back === '/' && s.h >= 43.5, JSON.stringify(s));
    await send(ws, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: id.identifier });
  }
  await nav(ws, '/quiz/play');
}

/** Finding 5: a Mastermind or Perfect reached before the update counts as done, silently. */
async function sevenAutoDone(ws) {
  const today = await evalJs(ws, DAY_JS(0));
  await clearStorage(ws);
  await nav(ws, '/seven/play');
  await pressEscape(ws);
  const board = await svBoard(ws);
  check('seven auto-done: today\'s board found (check set-up)', !!board);
  if (!board) return;
  await evalJs(ws, `${svSeen} ${svSeed(today, board.words, false)} localStorage.removeItem('yodoku_done_v1'); true`);
  await nav(ws, '/seven/play');
  const done = JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today))));
  check('seven auto-done: a saved score at Mastermind counts as done after loading', done.includes('seven'), JSON.stringify(done));
  check('seven auto-done: no panel pops up on load', !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))));
  const saved = JSON.parse((await evalJs(ws, `localStorage.getItem('yodoku_seven_letters')`)) || '{}')[today];
  check('seven auto-done: the saved entry is marked done', !!saved && saved.done === true, JSON.stringify(saved && { done: saved.done, n: saved.foundWords.length }));
  check('seven auto-done: the board stays playable (typed row and tiles there)', (await evalJs(ws, HAS('[data-yk-typed]'))) && (await evalJs(ws, `${SV_TILES}.length`)) === 7);
  // A low score stays undone.
  const few = [...board.words].sort((a, b) => a.length - b.length).slice(0, 3);
  await evalJs(ws, `${svSeed(today, few, false)} localStorage.removeItem('yodoku_done_v1'); true`);
  await nav(ws, '/seven/play');
  check('seven auto-done: a low saved score is not counted as done', !JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(today)))).includes('seven'));
  await pageHealthy(ws, 'seven auto-done');
}

/** Finding 6: the status row stays in view (sticky, with its own background) at 360 x 640. */
const STATUS_VIEW = `(() => { const mid = document.querySelector('.yk-game__middle').getBoundingClientRect();
  const btns = [...document.querySelectorAll('.yk-status button:not([data-yk-help])')];
  const bad = btns.filter((b) => { const r = b.getBoundingClientRect(); return r.top < mid.top - 0.5 || r.bottom > mid.bottom + 0.5; }).map((b) => b.textContent.trim());
  const onTop = btns.filter((b) => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !(e && (e === b || b.contains(e))); }).map((b) => b.textContent.trim());
  const t = document.querySelector('[data-yk-typed]'); const d = document.querySelector('[data-yk-deck]');
  return { n: btns.length, bad, onTop, typedBottom: t ? t.getBoundingClientRect().bottom : 0, deckTop: d ? d.getBoundingClientRect().top : 0 }; })()`;
async function expectStatusInView(ws, label) {
  await evalJs(ws, `(() => { const m = document.querySelector('.yk-game__middle'); m.scrollTop = m.scrollHeight; return true; })()`);
  await sleep(250);
  const v = await evalJs(ws, STATUS_VIEW);
  check(`${label}: status row buttons stay inside the visible middle area`, v.n >= 1 && v.bad.length === 0, JSON.stringify(v));
  check(`${label}: nothing covers the status row buttons when scrolled`, v.onTop.length === 0, JSON.stringify(v.onTop));
  check(`${label}: typed row still above the deck`, v.typedBottom <= v.deckTop + 0.5, JSON.stringify(v));
}
async function stickyStatus(ws) {
  const today = await evalJs(ws, DAY_JS(0));
  // Every game: sticky with a solid background.
  for (const route of ['orderle', 'fermi', 'quiz', 'lettermix', 'changebyone', 'wordpool', 'seven']) {
    await clearStorage(ws);
    await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['orderle', 'fermi', 'quiz', 'lettermix', 'changebyone', 'wordpool', 'seven'])); true`);
    await nav(ws, `/${route}/play`, 1800);
    const st = await evalJs(ws, `(() => { const s = document.querySelector('.yk-status'); if (!s) return null; const c = getComputedStyle(s); return { pos: c.position, top: c.top, bg: c.backgroundColor, z: c.zIndex }; })()`);
    check(`${route}: the status row is sticky at the top with a solid background`, !!st && st.pos === 'sticky' && st.top === '0px' && st.bg === 'rgb(246, 243, 236)' && Number(st.z) >= 1, JSON.stringify(st));
  }
  // 7 Letters with 14 found words.
  await clearStorage(ws);
  await nav(ws, '/seven/play');
  await pressEscape(ws);
  const board = await svBoard(ws);
  if (board) {
    const words = [...board.words].sort((a, b) => a.length - b.length).slice(0, 14);
    await evalJs(ws, `${svSeen} ${svSeed(today, words, false)} true`);
    await nav(ws, '/seven/play');
    await svKeyWord(ws, board.center + board.center + board.center);
    await expectStatusInView(ws, 'seven 14 words');
  } else check('seven 14 words: board found', false);
  // Word Pool with 9 found words.
  await clearStorage(ws);
  await evalJs(ws, `${wpSeen} true`);
  await nav(ws, '/wordpool/play');
  const cat = await wpCategory(ws);
  if (cat) {
    const L1 = cat.levels[0];
    await evalJs(ws, `${wpSession(today, 1, L1.words.slice(0, Math.min(9, L1.words.length - 1)))} true`);
    await nav(ws, '/wordpool/play');
    await wpTapWord(ws, 'plan');
    await expectStatusInView(ws, 'wordpool 9 words');
  } else check('wordpool 9 words: category found', false);
  // Clear the String Hard, typed.
  const big = bigHardLetterMix();
  await clearStorage(ws);
  await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['lettermix'])); true`);
  await nav(ws, `/lettermix/play/${big.date}/hard`);
  for (const ch of big.solutionWords[0].slice(0, 4)) await evalJs(ws, KEY_DOWN(ch));
  await sleep(300);
  await expectStatusInView(ws, 'lettermix hard typed');
}

// ── Website: physical keys after "?" and Got it (real mouse and key events) ──
async function realClick(ws, elExpr) {
  const r = await evalJs(ws, `(() => { const el = ${elExpr}; if (!el) return null; el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
  if (!r) return false;
  await send(ws, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
  await send(ws, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 });
  await send(ws, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', clickCount: 1 });
  await sleep(600);
  return true;
}
/** A key the way a keyboard sends it: goes to whatever really has the focus. */
async function realKey(ws, key) {
  const enter = key === 'Enter';
  const back = key === 'Backspace';
  const vk = enter ? 13 : back ? 8 : key.toUpperCase().charCodeAt(0);
  const base = { key, code: enter ? 'Enter' : back ? 'Backspace' : /^\d$/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(back ? {} : { text: enter ? '\r' : key }) });
  await send(ws, 'Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await sleep(350);
}
async function keysAfterHelpWeb(ws) {
  const HELP_BTN = `document.querySelector('button[data-yk-help]')`;
  const GOT_IT = `[...document.querySelectorAll('[data-yk-sheet="help"] button')].find((b) => /^Got it/.test(b.textContent.trim()))`;
  const FEED = `((document.querySelector('.yk-feedback') || {}).textContent || '').trim()`;
  for (const g of ['seven', 'changebyone', 'fermi']) {
    await clearStorage(ws);
    await evalJs(ws, `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['${g}'])); true`);
    await nav(ws, `/${g}/play`);
    let ch = 'a';
    if (g === 'seven') { const b = await svBoard(ws); ch = b ? b.center : 'a'; }
    if (g === 'fermi') ch = '5';
    const before = await evalJs(ws, TYPED);
    check(`${g} web keys: click ? opens help`, (await realClick(ws, HELP_BTN)) && await evalJs(ws, HAS('[data-yk-sheet="help"]')));
    check(`${g} web keys: click Got it closes help`, (await realClick(ws, GOT_IT)) && !(await evalJs(ws, HAS('[data-yk-sheet="help"]'))));
    await realKey(ws, ch);
    const typed = await evalJs(ws, TYPED);
    check(`${g} web keys: after ? and Got it a typed ${g === 'fermi' ? 'digit' : 'letter'} appears in the typed row`, typed !== before && typed.toUpperCase().includes(ch.toUpperCase()), JSON.stringify({ before, typed }));
    await realKey(ws, 'Backspace');
    const afterBack = await evalJs(ws, TYPED);
    check(`${g} web keys: Backspace takes the typed ${g === 'fermi' ? 'digit' : 'letter'} away again`, afterBack === before, JSON.stringify({ before, afterBack }));
    await realKey(ws, ch);
    await realKey(ws, 'Enter');
    const submitted = g === 'fermi' ? (await evalJs(ws, FERMI_ROWS)) === 1 : (await evalJs(ws, FEED)) !== '';
    check(`${g} web keys: Enter then submits and does not reopen help`, !(await evalJs(ws, HAS('[data-yk-sheet="help"]'))) && submitted, JSON.stringify({ feed: await evalJs(ws, FEED), rows: await evalJs(ws, FERMI_ROWS), typed: await evalJs(ws, TYPED) }));
  }
}

// ── Money: the full-screen ad at the break (Android app) ────────────────────
// A fake ad plugin stands in for Google AdMob (the app takes it from
// window.CapacitorCustomPlatform.plugins.YkAdsFake). It records every call in
// window.__ads; prepare answers "ready" unless sessionStorage.__adsNoFill is '1',
// and show closes the ad after 50 ms. sessionStorage.__adsConsent = 'fail' makes
// consent fail; __adsShow = 'hang' makes show never end, 'late' ends it after
// 1500 ms. __adsPrivacy = 'required' makes consent report that Google's privacy
// options are required (the "Ad choices" row in More); __adsAfter = 'none' makes
// the privacy options form end with ads no longer allowed. The ad time limit is 500 ms here (60 s in the app). The web pass gets
// the same fake on a platform named 'web' (what a plain browser is), so a call
// would show up there too.
const ADS_SHOW_LIMIT_MS = 500;
const ADS_FAKE = (web) => `(() => {
  ${web ? "window.CapacitorCustomPlatform = { name: 'web', plugins: {} };" : ''}
  const calls = (window.__ads = []);
  const note = (name, arg) => calls.push({ name, arg: arg === undefined ? null : arg, at: performance.now() });
  const mode = (k) => sessionStorage.getItem(k);
  window.CapacitorCustomPlatform.plugins.YkAdsFake = {
    showTimeoutMs: ${ADS_SHOW_LIMIT_MS},
    init: async () => { note('init'); },
    consent: async () => { note('consent'); if (mode('__adsConsent') === 'fail') throw new Error('offline'); return { privacyOptionsRequired: mode('__adsPrivacy') === 'required' }; },
    privacyOptions: async () => { note('privacyOptions'); return mode('__adsAfter') !== 'none'; },
    prepare: async (id) => { note('prepare', id); return mode('__adsNoFill') !== '1'; },
    show: () => {
      note('show');
      if (mode('__adsShow') === 'hang') return new Promise(() => {});
      const ms = mode('__adsShow') === 'late' ? 1500 : 50;
      return new Promise((r) => setTimeout(() => { note('closed'); r(true); }, ms));
    },
  };
})();`;
const adCalls = async (ws) => JSON.parse((await evalJs(ws, 'JSON.stringify(window.__ads || [])')) || '[]');
const FULL_TEXT_ADS = `document.body.innerText`;
const callNames = (calls) => calls.map((c) => c.name).join(',');
const countOf = (calls, name) => calls.filter((c) => c.name === name).length;
const adLog = async (ws) => JSON.parse((await evalJs(ws, `localStorage.getItem('yodoku_ad_log')`)) || 'null');
const ALL_HELP_SEEN = `localStorage.setItem('yodoku_help_seen_v1', JSON.stringify(['lettermix', 'changebyone', 'wordpool', 'orderle', 'fermi', 'quiz', 'seven']));`;
/** A log that lets the next break show an ad: not the day's first break, the last ad long ago. */
const AD_LOG_OPEN = (today) => `localStorage.setItem('yodoku_ad_log', JSON.stringify({ day: '${today}', breaks: 5, shown: 1, lastShownAt: 0 }));`;
const FULL_TOAST = `/no ads with yodoku full/i.test(document.body.innerText)`;
/** Tap "Next game" in the result panel (`taps` times at once), then wait at most `wait` ms for the next page. */
const TAP_NEXT = (wait, taps = 1) => `(async () => {
  const a = [...document.querySelectorAll('[data-yk-sheet="result"] a')].find((x) => /^Next game/.test(x.textContent.trim()));
  if (!a) return null;
  const want = new URL(a.href).pathname; const from = location.pathname; const t0 = performance.now();
  for (let i = 0; i < ${taps}; i++) a.click();
  while (location.pathname === from && performance.now() - t0 < ${wait}) await new Promise((r) => setTimeout(r, 10));
  const at = performance.now();
  return { want, from, path: location.pathname, ms: Math.round(at - t0), at };
})()`;

/** Open ORDERLE `back` days ago (0 = today) and win it on this visit. Returns the swaps it took: more than 0 means it was not finished when it opened. */
async function finishOrderle(ws, back) {
  await nav(ws, back ? `/orderle/play?date=${await evalJs(ws, DAY_JS(-back))}` : '/orderle/play');
  return solveBoard(ws);
}
const ORDERLE_SEE_RESULT = `(() => { const b = [...document.querySelectorAll('[data-yk-board] button')].find((x) => x.textContent.trim() === 'See result'); if (!b) return false; b.click(); return true; })()`;

async function moneyAdsApp(ws) {
  const fake = await send(ws, 'Page.addScriptToEvaluateOnNewDocument', { source: ADS_FAKE(false) });
  await setViewport(ws, PHONE);
  await clearStorage(ws);
  const today = await evalJs(ws, DAY_JS(0));
  await evalJs(ws, `${ALL_HELP_SEEN} true`);
  await nav(ws, '/orderle/play');
  const boot = await adCalls(ws);
  check('ads: at launch the app asks for consent, starts the ad SDK and loads one ad, in that order', callNames(boot) === 'consent,init,prepare', callNames(boot));
  const prepId = (boot.find((c) => c.name === 'prepare') || {}).arg;
  check('ads: the ad loaded is a full-screen ad unit id', /^ca-app-pub-\d+\/\d+$/.test(prepId || ''), String(prepId));

  // Finish today's ORDERLE on this visit, the way orderleApp does: its result panel opens.
  const swaps = await solveBoard(ws);
  check('ads: today\'s ORDERLE won on this visit, result panel open', swaps > 0, `${swaps} swaps`);
  check('ads: no ad at app start, during play or when the panel opens', countOf(await adCalls(ws), 'show') === 0);

  // 1. The first break of the day is free.
  const t1 = await evalJs(ws, TAP_NEXT(3000));
  check('ads first break free: "Next game" opens the next game', !!t1 && t1.path === t1.want && t1.want !== '/orderle/play', JSON.stringify(t1));
  check('ads first break free: no ad shown', countOf(await adCalls(ws), 'show') === 0, callNames(await adCalls(ws)));
  const log1 = await adLog(ws);
  check('ads first break free: one break counted for today', !!log1 && log1.day === today && log1.breaks === 1 && log1.shown === 0, JSON.stringify(log1));

  // 2. A game that was already finished when its screen opened is never a break:
  // from Today the won ORDERLE opens on its panel; close it, "See result", close
  // again, "See result" and "Next game". With 1 break counted, any break would show an ad.
  await nav(ws, '/');
  const rowOpened = await evalJs(ws, `(() => { const a = [...document.querySelectorAll('[data-yk-row]')].find((x) => x.getAttribute('href') === '/orderle/play'); if (!a) return false; a.click(); return true; })()`);
  await sleep(1500);
  const autoOpen = (await evalJs(ws, 'location.pathname')) === '/orderle/play' && await evalJs(ws, HAS('[data-yk-sheet="result"]'));
  await pressEscape(ws); await sleep(400);
  const closedA = !(await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  const seenA = await evalJs(ws, ORDERLE_SEE_RESULT); await sleep(400);
  const reopenedA = await evalJs(ws, HAS('[data-yk-sheet="result"]'));
  await pressEscape(ws); await sleep(400);
  const closedB = !(await evalJs(ws, HAS('[data-yk-sheet="result"]')));
  const seenB = await evalJs(ws, ORDERLE_SEE_RESULT); await sleep(400);
  const tA = await evalJs(ws, TAP_NEXT(3000));
  await sleep(150);
  const cA = await adCalls(ws);
  const logA = await adLog(ws);
  check('ads already finished: from Today the won ORDERLE opens on its result panel', rowOpened && autoOpen);
  check('ads already finished: close, "See result", close, "See result", then "Next game" opens the next game',
    closedA && seenA && reopenedA && closedB && seenB && !!tA && tA.path === tA.want, JSON.stringify({ closedA, seenA, reopenedA, closedB, seenB, tA }));
  check('ads already finished: no ad shown', countOf(cA, 'show') === 0, callNames(cA));
  check('ads already finished: the day\'s break count is unchanged (1 break, 0 ads)', JSON.stringify(logA) === JSON.stringify(log1), JSON.stringify({ log1, logA }));

  // 3. A second game finished on its visit (yesterday's ORDERLE) is a break: the
  // second break of the day shows the ad, then the next game opens, then the toast.
  const s2 = await finishOrderle(ws, 1);
  check('ads second game: yesterday\'s ORDERLE won on this visit', s2 > 0, `${s2} swaps`);
  const t2 = await evalJs(ws, TAP_NEXT(3000));
  await sleep(150);
  const c2 = await adCalls(ws);
  const closed = c2.find((c) => c.name === 'closed');
  check('ads second break shows: one ad shown', countOf(c2, 'show') === 1, callNames(c2));
  check('ads second break shows: the next game opens once the ad has closed', !!t2 && t2.path === t2.want && !!closed && closed.at <= t2.at, JSON.stringify({ t2, closed }));
  check('ads second break shows: then the toast "No ads with Yodoku Full" appears', await evalJs(ws, FULL_TOAST));
  await sleep(500); // the toast has settled
  const covered = await evalJs(ws, `(() => { const t = document.querySelector('[data-yk-toast] a'); if (!t) return ['no toast'];
    const r = t.getBoundingClientRect(); const out = r.left < 0 || r.right > innerWidth || r.top < 0 ? ['off the screen'] : [];
    for (const b of document.querySelectorAll('button, a')) { if (b === t) continue; const q = b.getBoundingClientRect(); if (q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top) out.push(b.textContent.trim() || b.getAttribute('aria-label')); }
    return out; })()`);
  check('ads toast: on the screen and over no other button', covered.length === 0, covered.join(','));
  check('ads second break shows: the next ad is loaded after it closed', !!closed && c2.filter((c) => c.name === 'prepare' && c.at >= closed.at).length === 1, callNames(c2));
  const log2 = await adLog(ws);
  check('ads second break shows: 2 breaks and 1 ad counted', !!log2 && log2.breaks === 2 && log2.shown === 1 && log2.lastShownAt > 0, JSON.stringify(log2));
  const tapped = await evalJs(ws, `(() => { const a = document.querySelector('[data-yk-toast] a'); if (!a) return false; a.click(); return true; })()`);
  await sleep(600);
  const there = await evalJs(ws, 'location.pathname + location.hash');
  check('ads toast: tapping it opens /settings#full', tapped && there === '/settings#full', there);

  // 4. A break right after an ad: the 3-minute gap holds the next one back.
  const s3 = await finishOrderle(ws, 2);
  const t3 = await evalJs(ws, TAP_NEXT(3000));
  check('ads gap: a third game won right after the ad shows no ad, the next game opens', s3 > 0 && countOf(await adCalls(ws), 'show') === 0 && !!t3 && t3.path === t3.want, JSON.stringify({ s3, t3 }));
  const log3 = await adLog(ws);
  check('ads gap: the break still counts (3 breaks, 1 ad)', !!log3 && log3.breaks === 3 && log3.shown === 1, JSON.stringify(log3));

  // 5. The toast shows once per app session: a second ad in the same session brings
  // none. The second ad follows a practice round won in that session (no page load).
  await evalJs(ws, `${AD_LOG_OPEN(today)} true`);
  const s4 = await finishOrderle(ws, 3);
  await evalJs(ws, TAP_NEXT(3000));
  await sleep(150);
  const firstToast = await evalJs(ws, FULL_TOAST);
  await sleep(5000); // the toast leaves after a few seconds
  await evalJs(ws, 'history.back(); true');
  await sleep(1500);
  const practiced = await evalJs(ws, CLICK_IN_PANEL('Practice another'));
  await sleep(800);
  await evalJs(ws, `${AD_LOG_OPEN(today)} true`);
  const s4b = await solveBoard(ws);
  await pressEscape(ws);
  await sleep(300);
  check('ads toast once per session: two ads in one session, the toast only after the first',
    s4 > 0 && firstToast && practiced && s4b > 0 && countOf(await adCalls(ws), 'show') === 2 && !(await evalJs(ws, FULL_TOAST)),
    JSON.stringify({ s4, firstToast, practiced, s4b, calls: callNames(await adCalls(ws)) }));

  // 6. No ad ready at the break: the player moves on at once, with no ad.
  await evalJs(ws, `sessionStorage.setItem('__adsNoFill', '1'); ${AD_LOG_OPEN(today)} true`);
  const s5 = await finishOrderle(ws, 4);
  const t5 = await evalJs(ws, TAP_NEXT(1000));
  check('ads no ad ready: "Next game" opens the next game within 1 s', s5 > 0 && !!t5 && t5.path === t5.want && t5.ms <= 1000, JSON.stringify({ s5, t5 }));
  check('ads no ad ready: no ad shown', countOf(await adCalls(ws), 'show') === 0, callNames(await adCalls(ws)));
  await evalJs(ws, `sessionStorage.removeItem('__adsNoFill'); true`);

  // 7. Yodoku Full owners: the ad plugin is never even started.
  await evalJs(ws, `localStorage.setItem('yodoku_full', '1'); ${AD_LOG_OPEN(today)} true`);
  const s6 = await finishOrderle(ws, 5);
  const t6 = await evalJs(ws, TAP_NEXT(3000));
  const c6 = await adCalls(ws);
  check('ads Full owner: no init and no show', countOf(c6, 'init') === 0 && countOf(c6, 'show') === 0, callNames(c6));
  check('ads Full owner: "Next game" opens the next game', s6 > 0 && !!t6 && t6.path === t6.want, JSON.stringify({ s6, t6 }));
  await evalJs(ws, `localStorage.removeItem('yodoku_full'); true`);

  // 8. Closing the panel is the break too. One finish, one break: "See result"
  // and closing again afterwards is no second break.
  await evalJs(ws, `${AD_LOG_OPEN(today)} true`);
  const s7 = await finishOrderle(ws, 6);
  await pressEscape(ws);
  await sleep(150);
  const log7 = await adLog(ws);
  check('ads close: closing the result panel of a game won on this visit is a break that can show the ad',
    s7 > 0 && !(await evalJs(ws, HAS('[data-yk-sheet="result"]'))) && countOf(await adCalls(ws), 'show') === 1 && !!log7 && log7.breaks === 6,
    JSON.stringify({ s7, calls: callNames(await adCalls(ws)), log7 }));
  await evalJs(ws, `${AD_LOG_OPEN(today)} true`);
  const seen7 = await evalJs(ws, ORDERLE_SEE_RESULT); await sleep(400);
  await pressEscape(ws); await sleep(300);
  check('ads one finish, one break: "See result" and closing again shows no second ad and counts no break',
    seen7 && countOf(await adCalls(ws), 'show') === 1 && (await adLog(ws) || {}).breaks === 5, JSON.stringify({ seen7, calls: callNames(await adCalls(ws)), log: await adLog(ws) }));

  // 9. Two quick taps on "Next game" count one break and show one ad.
  await evalJs(ws, `${AD_LOG_OPEN(today)} true`);
  const s8 = await finishOrderle(ws, 7);
  const t8 = await evalJs(ws, TAP_NEXT(3000, 2));
  await sleep(150);
  const log8 = await adLog(ws);
  check('ads one break per panel: two quick taps on "Next game" count one break and show one ad',
    s8 > 0 && countOf(await adCalls(ws), 'show') === 1 && !!log8 && log8.breaks === 6 && !!t8 && t8.path === t8.want, JSON.stringify({ s8, calls: callNames(await adCalls(ws)), log8, t8 }));

  // The last 7 days are all won now: start over with empty storage for the rest.
  await clearStorage(ws);
  await evalJs(ws, `${ALL_HELP_SEEN} true`);

  // 9b. The panel's second button ("Practice another" here; "Try again", "Next
  // level", "Play again" in other games) leaves the panel too: it is the break.
  // Two quick taps: one break, one ad, and the new round starts once the ad has closed.
  await evalJs(ws, `${AD_LOG_OPEN(today)} true`);
  const s2nd = await finishOrderle(ws, 1);
  const t2nd = await evalJs(ws, `(async () => {
    const b = [...document.querySelectorAll('[data-yk-sheet="result"] button')].find((x) => x.textContent.trim() === 'Practice another');
    if (!b) return null;
    const t0 = performance.now();
    b.click(); b.click();
    while (document.querySelector('[data-yk-sheet="result"]') && performance.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 10));
    return { gone: !document.querySelector('[data-yk-sheet="result"]'), at: performance.now() };
  })()`);
  await sleep(300);
  const c2nd = await adCalls(ws);
  const closed2nd = c2nd.find((c) => c.name === 'closed');
  const log2nd = await adLog(ws);
  check('ads second button: "Practice another" on a game won on this visit is a break that shows the ad (two taps, one ad, one break)',
    s2nd > 0 && countOf(c2nd, 'show') === 1 && !!log2nd && log2nd.breaks === 6 && log2nd.shown === 2, JSON.stringify({ s2nd, calls: callNames(c2nd), log2nd }));
  check('ads second button: the practice round opens once the ad has closed',
    !!t2nd && t2nd.gone && !!closed2nd && closed2nd.at <= t2nd.at, JSON.stringify({ t2nd, closed2nd }));
  await clearStorage(ws);
  await evalJs(ws, `${ALL_HELP_SEEN} true`);

  // 10. The consent question fails (offline): no ads at all this session.
  await evalJs(ws, `sessionStorage.setItem('__adsConsent', 'fail'); localStorage.setItem('yodoku_ad_log', JSON.stringify({ day: '${today}', breaks: 1, shown: 0, lastShownAt: 0 })); true`);
  const s9 = await finishOrderle(ws, 0);
  const c9 = await adCalls(ws);
  check('ads consent fails: no init and no ad loaded', callNames(c9) === 'consent', callNames(c9));
  const t9 = await evalJs(ws, TAP_NEXT(3000));
  const log9 = await adLog(ws);
  check('ads consent fails: the second break of the day shows no ad, the next game opens',
    s9 > 0 && countOf(await adCalls(ws), 'show') === 0 && !!log9 && log9.breaks === 2 && log9.shown === 0 && !!t9 && t9.path === t9.want, JSON.stringify({ s9, calls: callNames(await adCalls(ws)), log9, t9 }));
  await evalJs(ws, `sessionStorage.removeItem('__adsConsent'); true`);

  // 11. An ad that never closes: "Next game" still moves on after the time limit.
  await evalJs(ws, `sessionStorage.setItem('__adsShow', 'hang'); ${AD_LOG_OPEN(today)} true`);
  const s10 = await finishOrderle(ws, 1);
  const t10 = await evalJs(ws, TAP_NEXT(5000));
  const log10 = await adLog(ws);
  check('ads show never ends: "Next game" opens the next game after the time limit',
    s10 > 0 && countOf(await adCalls(ws), 'show') === 1 && !!t10 && t10.path === t10.want && t10.ms >= ADS_SHOW_LIMIT_MS - 50 && t10.ms < ADS_SHOW_LIMIT_MS + 1500, JSON.stringify({ s10, calls: callNames(await adCalls(ws)), t10 }));
  check('ads show never ends: it counts as one ad (the gap applies)', !!log10 && log10.breaks === 6 && log10.shown === 2 && log10.lastShownAt > 0, JSON.stringify(log10));

  // 12. The ad closes only after the time limit: the late close changes nothing.
  await evalJs(ws, `sessionStorage.setItem('__adsShow', 'late'); ${AD_LOG_OPEN(today)} true`);
  const s11 = await finishOrderle(ws, 2);
  const t11 = await evalJs(ws, TAP_NEXT(5000));
  const log11a = await adLog(ws);
  await sleep(2000); // the fake's close arrives at 1500 ms
  const c11 = await adCalls(ws);
  const log11b = await adLog(ws);
  check('ads late close: "Next game" moves on at the time limit, before the ad closes',
    s11 > 0 && !!t11 && t11.path === t11.want && t11.ms < 1500 && countOf(c11, 'closed') === 1, JSON.stringify({ s11, t11, calls: callNames(c11) }));
  check('ads late close: the ad is counted once, the late close changes nothing',
    !!log11a && log11a.shown === 2 && JSON.stringify(log11a) === JSON.stringify(log11b) && (await evalJs(ws, 'location.pathname')) === t11.want,
    JSON.stringify({ log11a, log11b }));
  await evalJs(ws, `sessionStorage.removeItem('__adsShow'); true`);

  // 13. "Ad choices" in More: only where Google says privacy options are required.
  const AD_ROW = `/ad choices/i.test(document.body.innerText)`;
  await clearStorage(ws);
  await evalJs(ws, `${ALL_HELP_SEEN} sessionStorage.setItem('__adsPrivacy', 'required'); true`);
  await nav(ws, '/settings');
  await sleep(800);
  const rowShown = await evalJs(ws, AD_ROW);
  const rowText = await evalJs(ws, `/change what you allowed for ads/i.test(document.body.innerText)`);
  const rowTapped = await evalJs(ws, CLICK_TEXT('button, a', '/Ad choices/'));
  await sleep(400);
  check('ads choices: privacy options REQUIRED: the row "Ad choices" is in More and its tap opens the form once',
    rowShown && rowText && rowTapped && countOf(await adCalls(ws), 'privacyOptions') === 1, JSON.stringify({ rowShown, rowText, rowTapped, calls: callNames(await adCalls(ws)) }));

  // The form ended with "no ads": the next eligible break shows none (no page load in between).
  await evalJs(ws, `sessionStorage.setItem('__adsAfter', 'none'); ${AD_LOG_OPEN(today)} true`);
  await evalJs(ws, CLICK_TEXT('button, a', '/Ad choices/'));
  await sleep(400);
  await evalJs(ws, `history.pushState({}, '', '/orderle/play?date=${await evalJs(ws, DAY_JS(-3))}'); dispatchEvent(new PopStateEvent('popstate')); true`);
  await sleep(800);
  const sc = await solveBoard(ws);
  const tc = await evalJs(ws, TAP_NEXT(3000));
  await sleep(150);
  const cc = await adCalls(ws);
  check('ads choices: after the form answered "no ads", the next eligible break shows no ad and the next game opens',
    countOf(cc, 'privacyOptions') === 2 && sc > 0 && countOf(cc, 'show') === 0 && !!tc && tc.path === tc.want, JSON.stringify({ sc, calls: callNames(cc), tc }));
  await evalJs(ws, `sessionStorage.removeItem('__adsAfter'); true`);

  // Not required (or unknown): no row.
  await evalJs(ws, `sessionStorage.removeItem('__adsPrivacy'); true`);
  await nav(ws, '/settings');
  await sleep(800);
  check('ads choices: privacy options NOT_REQUIRED: no "Ad choices" row', !(await evalJs(ws, AD_ROW)) && /Yodoku Full/.test(await evalJs(ws, FULL_TEXT_ADS)));

  // A Full owner: no row (the ad layer does not even start).
  await evalJs(ws, `sessionStorage.setItem('__adsPrivacy', 'required'); localStorage.setItem('yodoku_full', '1'); true`);
  await nav(ws, '/settings');
  await sleep(800);
  check('ads choices: Full owner: no "Ad choices" row', !(await evalJs(ws, AD_ROW)) && countOf(await adCalls(ws), 'consent') === 0, callNames(await adCalls(ws)));
  await evalJs(ws, `localStorage.removeItem('yodoku_full'); sessionStorage.removeItem('__adsPrivacy'); true`);
  await pageHealthy(ws, 'ads');
  await send(ws, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: fake.identifier });
}

async function moneyAdsWeb(ws) {
  const fake = await send(ws, 'Page.addScriptToEvaluateOnNewDocument', { source: ADS_FAKE(true) });
  await clearStorage(ws);
  await evalJs(ws, `${ALL_HELP_SEEN} true`);
  await nav(ws, '/orderle/play');
  check('ads web: the website, not the app', !(await evalJs(ws, `document.documentElement.classList.contains('yk-app')`)));
  const swaps = await solveBoard(ws);
  check('ads web: ORDERLE won, result panel open', swaps >= 0, `${swaps} swaps`);
  const t = await evalJs(ws, TAP_NEXT(3000));
  check('ads web: "Next game" is a plain link to the next game', !!t && t.path === t.want, JSON.stringify(t));
  const calls1 = await adCalls(ws);
  await nav(ws, '/orderle/play');
  await pressEscape(ws);
  const calls2 = await adCalls(ws);
  check('ads web: the website never calls the ad plugin', calls1.length === 0 && calls2.length === 0, callNames([...calls1, ...calls2]));
  check('ads web: no ad log on the website', (await adLog(ws)) === null);
  const admob = await evalJs(ws, `[...[...document.scripts].map((s) => s.src), ...performance.getEntriesByType('resource').map((e) => e.name)].filter((u) => /admob/i.test(u))`);
  check('ads web: no AdMob script on the page', admob.length === 0, admob.join(' '));
  await evalJs(ws, `sessionStorage.setItem('__adsPrivacy', 'required'); true`);
  await nav(ws, '/settings');
  await sleep(800);
  check('ads choices web: no "Ad choices" row on the website', !(await evalJs(ws, `/ad choices/i.test(document.body.innerText)`)) && /Privacy Policy/.test(await evalJs(ws, FULL_TEXT_ADS)) && (await adCalls(ws)).length === 0);
  await evalJs(ws, `sessionStorage.removeItem('__adsPrivacy'); true`);
  await pageHealthy(ws, 'ads web');
  await send(ws, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: fake.identifier });
}

// ── Money: Yodoku Full on screen (locks, Past, More) ────────────────────────
// A fake store stands in for Google Play (the app takes it from
// window.CapacitorCustomPlatform.plugins.YkStoreFake). sessionStorage picks its
// answers: __storePrice ('none' = no price; default €2.99), __storeBuy (default
// 'bought'), __storeOwned (what owned() answers; default 'notOwned'), __storeWait
// (ms before owned() answers; 'never' = no answer at all). It records
// every call in window.__store, and a buy takes 400 ms so a second tap can be tried.
const STORE_FAKE = `(() => {
  const calls = (window.__store = []);
  const mode = (k, d) => sessionStorage.getItem(k) || d;
  window.CapacitorCustomPlatform.plugins.YkStoreFake = {
    init: async () => { calls.push('init'); return true; },
    price: () => (mode('__storePrice', '€2.99') === 'none' ? null : mode('__storePrice', '€2.99')),
    owned: async () => {
      calls.push('owned');
      const wait = mode('__storeWait', '0');
      if (wait === 'never') return new Promise(() => {});
      if (wait !== '0') await new Promise((r) => setTimeout(r, Number(wait)));
      return mode('__storeOwned', 'notOwned');
    },
    buy: () => { calls.push('buy'); return new Promise((r) => setTimeout(() => r(mode('__storeBuy', 'bought')), 400)); },
  };
})();`;
const STORE_SET = (o) => `${Object.entries(o).map(([k, v]) => `sessionStorage.setItem('__store${k}', '${v}');`).join(' ')} true`;
const storeCalls = async (ws) => JSON.parse((await evalJs(ws, 'JSON.stringify(window.__store || [])')) || '[]');
const LOCK_CARD = `(() => { const s = document.querySelector('section[aria-label="Locked puzzle"]'); return s ? s.innerText : null; })()`;
const CLICK_TEXT = (sel, re) => `(() => { const b = [...document.querySelectorAll('${sel}')].find((x) => ${re}.test(x.textContent.trim())); if (!b || b.disabled) return false; b.click(); return true; })()`;
const FULL_TEXT = `(() => document.body.innerText)()`;

/** A new phone (nothing remembered): the ads wait for Google Play's answer, but never for long. */
async function moneyNewPhone(ws) {
  const fakes = [];
  for (const source of [ADS_FAKE(false), STORE_FAKE]) fakes.push(await send(ws, 'Page.addScriptToEvaluateOnNewDocument', { source }));
  await setViewport(ws, PHONE);
  await clearStorage(ws);
  await evalJs(ws, STORE_SET({ Owned: 'owned', Wait: '900' }));
  await nav(ws, '/');
  await sleep(2500);
  check('new phone: Google Play says this player owns Full', (await evalJs(ws, `localStorage.getItem('yodoku_full')`)) === '1');
  check('new phone: a buyer gets no ad question and no ad is loaded', callNames(await adCalls(ws)) === '', callNames(await adCalls(ws)));

  await evalJs(ws, `localStorage.clear(); true`);
  await evalJs(ws, STORE_SET({ Owned: 'notOwned', Wait: 'never' }));
  await nav(ws, '/');
  await sleep(5000);
  check('new phone: without an answer from Google Play the ads still start within 5 seconds', callNames(await adCalls(ws)) === 'consent,init,prepare', callNames(await adCalls(ws)));
  await evalJs(ws, `sessionStorage.clear(); localStorage.clear(); true`);
  for (const f of fakes) await send(ws, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: f.identifier });
}

async function moneyFullApp(ws) {
  const fake = await send(ws, 'Page.addScriptToEvaluateOnNewDocument', { source: STORE_FAKE });
  await setViewport(ws, PHONE);
  await clearStorage(ws);
  await evalJs(ws, `${ALL_HELP_SEEN} true`);
  const old = await evalJs(ws, DAY_JS(-10));
  const edge = await evalJs(ws, DAY_JS(-7));
  const oldUrl = `/orderle/play?date=${old}`;

  // Lock card, free window.
  await nav(ws, oldUrl);
  const card = await evalJs(ws, LOCK_CARD);
  check('full lock: day -10 shows the lock card, not the board', !!card && !(await evalJs(ws, HAS('[data-yk-board]'))), String(card).slice(0, 80));
  check('full lock: title and body are the exact copy', !!card && card.includes('This day is in Yodoku Full') && card.includes('Today and the last 7 days are free. Yodoku Full opens every past day of all seven games and removes the ads. One payment, no subscription.'));
  check('full lock: the button reads "Get Yodoku Full – €2.99"', !!card && card.includes('Get Yodoku Full – €2.99'), String(card));
  check('full lock: "Restore purchase" and "Play today\'s puzzle" are there, no link to /plus', !!card && /Restore purchase/i.test(card) && /Play today/i.test(card) && !(await evalJs(ws, `!!document.querySelector('a[href="/plus"], a[href^="/plus#"]')`)));
  await nav(ws, `/orderle/play?date=${edge}`);
  check('full free window: day -7 opens the board', (await evalJs(ws, LOCK_CARD)) === null && await evalJs(ws, HAS('[data-yk-board]')));

  // Past: Locked before buying.
  const openPastDay = async (date) => {
    await nav(ws, '/past');
    if (date.slice(0, 7) !== (await evalJs(ws, DAY_JS(0))).slice(0, 7)) { await evalJs(ws, `document.querySelector('[data-yk-prev]').click(); true`); await sleep(300); }
    await evalJs(ws, `document.querySelector('[data-yk-day="${date}"]').click(); true`);
    await sleep(400);
  };
  const cardLabels = `[...document.querySelectorAll('[data-yk-daycard] a[data-yk-game] .yk-mono')].map((e) => e.textContent.trim()).join(',')`;
  await openPastDay(old);
  const lockedLabels = await evalJs(ws, cardLabels);
  check('full Past: day -10 shows "Locked" on all 7 games', lockedLabels === Array(7).fill('Locked').join(','), lockedLabels);
  check('full Past: the bottom button reads "Open with Yodoku Full"', await evalJs(ws, `!![...document.querySelectorAll('[data-yk-daycard] button')].find((b) => /^open with yodoku full$/i.test(b.textContent.trim()))`));
  await evalJs(ws, CLICK_TEXT('[data-yk-daycard] button', '/^open with yodoku full$/i'));
  await sleep(500);
  check('full Past: that button opens the offer with the price', /Get Yodoku Full – €2\.99/.test(await evalJs(ws, FULL_TEXT)));
  await openPastDay(edge);
  check('full Past: day -7 is not locked', !/Locked/.test(await evalJs(ws, cardLabels)), await evalJs(ws, cardLabels));

  // More (Settings): the group with the price.
  await nav(ws, '/settings');
  const groupText = await evalJs(ws, `(() => { const g = document.getElementById('full'); return g ? g.innerText : null; })()`);
  check('full More: the Yodoku Full group (id "full") shows the price button and Restore', !!groupText && /Yodoku Full/i.test(groupText) && groupText.includes('Get Yodoku Full – €2.99') && /Restore purchase/.test(groupText), String(groupText));
  check('full More: it is the first group', await evalJs(ws, `document.querySelector('main section') === document.getElementById('full')`));

  // Pending: the line shows and the board stays locked.
  await evalJs(ws, STORE_SET({ Buy: 'pending' }));
  await nav(ws, oldUrl);
  await evalJs(ws, CLICK_TEXT('button', '/^get yodoku full/i'));
  await sleep(900);
  const pend = await evalJs(ws, FULL_TEXT);
  check('full pending: "Waiting for Google Play to confirm your payment." shows, the board stays locked',
    pend.includes('Waiting for Google Play to confirm your payment.') && (await evalJs(ws, LOCK_CARD)) !== null && !(await evalJs(ws, HAS('[data-yk-board]'))));
  check('full pending: Full is not on', (await evalJs(ws, `localStorage.getItem('yodoku_full')`)) !== '1');

  // Missing product: no price, buy answers 'unavailable'.
  await evalJs(ws, STORE_SET({ Buy: 'unavailable', Price: 'none' }));
  await nav(ws, oldUrl);
  const noPrice = await evalJs(ws, `[...document.querySelectorAll('button')].map((b) => b.textContent.trim()).find((t) => /^get yodoku full/i.test(t))`);
  check('full missing product: the button reads "Get Yodoku Full" with no amount', noPrice === 'Get Yodoku Full', String(noPrice));
  await evalJs(ws, CLICK_TEXT('button', '/^get yodoku full/i'));
  await sleep(900);
  check('full missing product: tapping shows "Not available right now. Try again later."', (await evalJs(ws, FULL_TEXT)).includes('Not available right now. Try again later.'));

  // Buy: the board appears without a reload; a second tap while paying starts no second purchase.
  await evalJs(ws, STORE_SET({ Buy: 'bought', Price: '€2.99' }));
  await nav(ws, oldUrl);
  await evalJs(ws, `window.__marker = 1; true`);
  await evalJs(ws, `(() => { const b = [...document.querySelectorAll('button')].find((x) => /^get yodoku full/i.test(x.textContent.trim())); b.click(); b.click(); return true; })()`);
  await sleep(100);
  const disabledWhilePaying = await evalJs(ws, `[...document.querySelectorAll('button')].filter((x) => /^(get yodoku full|restore purchase)/i.test(x.textContent.trim())).every((x) => x.disabled)`);
  await sleep(1200);
  check('full buy: the buttons are disabled while the payment is open, and only one purchase started', disabledWhilePaying && (await storeCalls(ws)).filter((c) => c === 'buy').length === 1, JSON.stringify(await storeCalls(ws)));
  check('full buy: the board appears without a reload, Full is remembered', await evalJs(ws, HAS('[data-yk-board]')) && (await evalJs(ws, 'window.__marker')) === 1 && (await evalJs(ws, `localStorage.getItem('yodoku_full')`)) === '1');

  // Past after buying.
  await openPastDay(old);
  const afterLabels = await evalJs(ws, cardLabels);
  check('full Past after buying: day -10 shows Done/Missed, not Locked', /^(Done|Missed)(,(Done|Missed)){6}$/.test(afterLabels), afterLabels);

  // More after buying: owned line; one "not owned" answer from Restore keeps Full on.
  await evalJs(ws, STORE_SET({ Owned: 'notOwned' }));
  await nav(ws, '/settings');
  const owned = await evalJs(ws, `document.getElementById('full')?.innerText || ''`);
  check('full More after buying: "Yodoku Full is on: no ads, every past day open." and Restore', owned.includes('Yodoku Full is on: no ads, every past day open.') && /Restore purchase/.test(owned) && !/Get Yodoku Full/.test(owned), owned);
  await evalJs(ws, CLICK_TEXT('#full button', '/^restore purchase$/i'));
  await sleep(700);
  const afterRestore = await evalJs(ws, `document.getElementById('full')?.innerText || ''`);
  check('full More restore: "No Yodoku Full purchase found on this Google account." shows and Full stays on',
    afterRestore.includes('No Yodoku Full purchase found on this Google account.') && (await evalJs(ws, `localStorage.getItem('yodoku_full')`)) === '1', afterRestore);
  await pageHealthy(ws, 'full');
  await send(ws, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: fake.identifier });
}

async function moneyFullWeb(ws) {
  // The website plays today only (decided 2026-12-17): every past day points to the app,
  // whatever this browser remembers about Yodoku Full. Nothing is sold on the website.
  await clearStorage(ws);
  await evalJs(ws, `${ALL_HELP_SEEN} localStorage.setItem('yodoku_full', '1'); true`);
  const old = await evalJs(ws, DAY_JS(-10));
  const yesterday = await evalJs(ws, DAY_JS(-1));
  await nav(ws, `/orderle/play?date=${old}`);
  const card = await evalJs(ws, LOCK_CARD);
  check('web lock: an old day shows the app card, not the board', !!card && !(await evalJs(ws, HAS('[data-yk-board]'))), String(card).slice(0, 80));
  check('web lock: the card points to the app and sells nothing', !!card && card.includes('Past days are in the Yodoku app') && /Coming soon to Google Play|Get it on Google Play/.test(card) && !/Get Yodoku Full|Restore purchase/i.test(card), String(card));
  await nav(ws, `/orderle/play?date=${yesterday}`);
  check('web lock: yesterday is locked too', !!(await evalJs(ws, LOCK_CARD)) && !(await evalJs(ws, HAS('[data-yk-board]'))));
  await nav(ws, '/orderle/play');
  check('web lock: today opens the board', (await evalJs(ws, LOCK_CARD)) === null && await evalJs(ws, HAS('[data-yk-board]')));
  check('web lock: no link to the old /plus page', !(await evalJs(ws, `!!document.querySelector('a[href="/plus"], a[href^="/plus#"]')`)));
  await nav(ws, '/settings');
  check('full web: Settings has no Yodoku Full group', !(await evalJs(ws, HAS('#full'))) && !/yodoku full/i.test(await evalJs(ws, FULL_TEXT)));
  for (const path of CALENDARS) {
    await nav(ws, path);
    const locks = await evalJs(ws, WEB_LOCKS);
    const text = await evalJs(ws, FULL_TEXT);
    check(`web lock: ${path} shows past days locked and sells nothing`, locks > 0 && !/Get Yodoku Full|Yodoku\+/i.test(text), `${locks} locked`);
  }
}

// ── Money: each game's calendar follows Yodoku Full at once ─────────────────
// Locked days open the lock sheet (LockSheet.tsx): a "🔒 FULL" badge in the
// list calendars, a button titled "Locked day …" in the month grids. On the
// website the list badge reads "🔒 APP" instead.
const CALENDARS = ['/orderle/calendar', '/fermi/calendar', '/quiz/archive', '/seven/archive', '/changebyone/calendar', '/lettermix/calendar', '/wordpool/previous'];
const LOCKED_LIST = `[...document.querySelectorAll('button')].filter((b) => /🔒 FULL/.test(b.textContent) || /^Locked day/.test(b.title || ''))`;
const LOCKED_OPENERS = `${LOCKED_LIST}.length`;
const WEB_LOCKS = `[...document.querySelectorAll('button')].filter((b) => /🔒 APP/.test(b.textContent) || /^Locked day/.test(b.title || '')).length`;

async function moneyFullCalendars(ws) {
  const fake = await send(ws, 'Page.addScriptToEvaluateOnNewDocument', { source: STORE_FAKE });
  await setViewport(ws, PHONE);
  await clearStorage(ws);
  await evalJs(ws, `${ALL_HELP_SEEN} true`);
  for (const path of CALENDARS) {
    await evalJs(ws, `localStorage.removeItem('yodoku_full'); true`);
    await nav(ws, path);
    let before = await evalJs(ws, LOCKED_OPENERS);
    if (!before && await evalJs(ws, HAS('[aria-label="Previous month"]'))) {
      await evalJs(ws, `document.querySelector('[aria-label="Previous month"]').click(); true`);
      await sleep(400);
      before = await evalJs(ws, LOCKED_OPENERS);
    }
    const opened = await evalJs(ws, `(() => { const b = ${LOCKED_LIST}[0]; if (!b) return false; b.click(); return true; })()`);
    await sleep(500);
    const bought = await evalJs(ws, CLICK_TEXT('[data-yk-full-offer] button', '/^get yodoku full/i'));
    await sleep(1200);
    const after = await evalJs(ws, LOCKED_OPENERS);
    const on = (await evalJs(ws, `localStorage.getItem('yodoku_full')`)) === '1';
    check(`full calendar ${path}: a buy in its lock sheet opens every locked day at once, without a revisit`,
      before > 0 && opened && bought && on && after === 0, JSON.stringify({ before, opened, bought, on, after }));
  }
  await pageHealthy(ws, 'full calendars');
  await send(ws, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: fake.identifier });
}

// ── Money: Past keeps the player's own results on locked days ───────────────
// A version 4 player finished ORDERLE and FERMI 10 days ago, before Full existed.
async function moneyPastLocks(ws) {
  await setViewport(ws, PHONE);
  await clearStorage(ws);
  const today = await evalJs(ws, DAY_JS(0));
  const old = await evalJs(ws, DAY_JS(-10));
  const lastLocked = await evalJs(ws, DAY_JS(-8));
  await evalJs(ws, `${ALL_HELP_SEEN} localStorage.setItem('yodoku_done_v1', JSON.stringify({ '${old}': ['orderle', 'fermi'] })); true`);
  const GRID = `[...document.querySelectorAll('button[data-yk-day]')].map((b) => ({ d: b.getAttribute('data-yk-day'), lock: !!b.querySelector('[data-yk-lock]'), label: b.getAttribute('aria-label') || '' }))`;
  const gridRight = (cells) => cells.length > 0 && cells.every((c) => c.lock === (c.d <= lastLocked && c.d !== today) && /locked/i.test(c.label) === c.lock);
  const showMonth = async (date) => {
    await nav(ws, '/past');
    if (date.slice(0, 7) !== today.slice(0, 7)) { await evalJs(ws, `document.querySelector('[data-yk-prev]').click(); true`); await sleep(300); }
  };

  await showMonth(today);
  const thisMonth = await evalJs(ws, GRID);
  await evalJs(ws, `document.querySelector('[data-yk-prev]').click(); true`);
  await sleep(300);
  const lastMonth = await evalJs(ws, GRID);
  check('full Past grid: every day older than 7 shows a small lock (and says "locked"), the last 7 days and today do not',
    gridRight(thisMonth) && gridRight(lastMonth) && [...thisMonth, ...lastMonth].some((c) => c.lock) && [...thisMonth, ...lastMonth].some((c) => !c.lock),
    JSON.stringify([...thisMonth, ...lastMonth].filter((c) => c.lock !== (c.d <= lastLocked && c.d !== today)).slice(0, 4)));

  await showMonth(old);
  await evalJs(ws, `document.querySelector('[data-yk-day="${old}"]').click(); true`);
  await sleep(400);
  const labels = await evalJs(ws, `Object.fromEntries([...document.querySelectorAll('[data-yk-daycard] a[data-yk-game]')].map((a) => [a.getAttribute('data-yk-game'), a.querySelector('.yk-mono').textContent.trim()]))`);
  const others = Object.entries(labels).filter(([id]) => id !== 'orderle' && id !== 'fermi').map(([, l]) => l);
  check('full Past locked day: the player\'s own finished games still say "Done", the others "Locked"',
    labels.orderle === 'Done' && labels.fermi === 'Done' && others.length === 5 && others.every((l) => l === 'Locked'), JSON.stringify(labels));
  check('full Past locked day: "2 of 7 done" and the button "Open with Yodoku Full" stay',
    /2 of 7 done/.test(await evalJs(ws, `document.querySelector('[data-yk-daycard]').innerText`)) && await evalJs(ws, HAS('[data-yk-daycard] [data-yk-open-full]')));
  await evalJs(ws, `document.querySelector('[data-yk-daycard] a[data-yk-game="orderle"]').click(); true`);
  await sleep(1500);
  check('full Past locked day: opening a finished game still needs Full (the lock card, not the board)',
    (await evalJs(ws, 'location.pathname + location.search')) === `/orderle/play?date=${old}` && (await evalJs(ws, LOCK_CARD)) !== null && !(await evalJs(ws, HAS('[data-yk-board]'))),
    await evalJs(ws, 'location.pathname + location.search'));

  // Full owners: no lock anywhere, the card as before.
  await evalJs(ws, `localStorage.setItem('yodoku_full', '1'); true`);
  await showMonth(old);
  const ownerLocks = await evalJs(ws, `document.querySelectorAll('[data-yk-lock]').length`);
  await evalJs(ws, `document.querySelector('[data-yk-day="${old}"]').click(); true`);
  await sleep(400);
  const ownerLabels = await evalJs(ws, `[...document.querySelectorAll('[data-yk-daycard] a[data-yk-game]')].map((a) => a.getAttribute('data-yk-game') + ':' + a.querySelector('.yk-mono').textContent.trim()).join(',')`);
  check('full Past Full owner: no lock in the grid, the card says Done and Missed, no "Open with Yodoku Full"',
    ownerLocks === 0 && /orderle:Done/.test(ownerLabels) && /fermi:Done/.test(ownerLabels) && !/Locked/.test(ownerLabels) && !(await evalJs(ws, HAS('[data-yk-open-full]'))),
    JSON.stringify({ ownerLocks, ownerLabels }));
  await pageHealthy(ws, 'full Past locks');
}

// ── Money: the app's own AdMob door (ads.ts) with a fake native plugin ──────
// Capacitor's core sends a plugin's calls to window.Capacitor.nativePromise and
// nativeCallback when window.Capacitor.PluginHeaders names the plugin (what the
// Android app's bridge does). So this fake stands in for the native AdMob plugin
// and the app runs its real googleAdsPort, not YkAdsFake. sessionStorage
// __admobInit = 'reject' makes initialize() fail (the plugin can reject after
// Google's SDK itself started); __admobPrepare = 'fail' makes loading an ad fail.
// Every call is recorded in window.__admob.
const ADMOB_NATIVE_FAKE = `(() => {
  const calls = (window.__admob = []);
  const mode = (k) => sessionStorage.getItem(k);
  const listeners = new Map();
  let nextId = 1;
  const note = (name, arg) => calls.push({ name, arg: arg === undefined ? null : arg, at: performance.now() });
  const promised = ['requestConsentInfo', 'showConsentForm', 'showPrivacyOptionsForm', 'initialize', 'prepareInterstitial', 'showInterstitial', 'removeListener', 'removeAllListeners'];
  window.Capacitor.PluginHeaders = [{ name: 'AdMob', methods: [...promised.map((name) => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }];
  window.Capacitor.nativePromise = async (plugin, method, options) => {
    if (plugin !== 'AdMob') throw new Error('not faked: ' + plugin);
    note(method, options && options.adId);
    if (method === 'requestConsentInfo') return { status: 'NOT_REQUIRED', isConsentFormAvailable: false, canRequestAds: true, privacyOptionsRequirementStatus: 'NOT_REQUIRED' };
    if (method === 'initialize' && mode('__admobInit') === 'reject') throw new Error('banner parent view');
    if (method === 'prepareInterstitial') { if (mode('__admobPrepare') === 'fail') throw new Error('no fill'); return { adUnitId: options.adId }; }
    if (method === 'showInterstitial') setTimeout(() => { note('dismissed'); for (const l of listeners.values()) if (l.eventName === 'interstitialAdDismissed') l.cb({}); }, 50);
    if (method === 'removeListener') listeners.delete(options.callbackId);
    return undefined;
  };
  window.Capacitor.nativeCallback = (plugin, method, options, cb) => { const id = String(nextId++); listeners.set(id, { eventName: options.eventName, cb }); return id; };
})();`;

async function moneyAdsRealPlugin(ws) {
  const fake = await send(ws, 'Page.addScriptToEvaluateOnNewDocument', { source: ADMOB_NATIVE_FAKE });
  await setViewport(ws, PHONE);
  const admobCalls = async () => JSON.parse((await evalJs(ws, 'JSON.stringify(window.__admob || [])')) || '[]');
  const run = async (modes, wait) => {
    await clearStorage(ws);
    const today = await evalJs(ws, DAY_JS(0));
    await evalJs(ws, `${ALL_HELP_SEEN} ${AD_LOG_OPEN(today)} ${Object.entries(modes).map(([k, v]) => `sessionStorage.setItem('${k}', '${v}');`).join(' ')} true`);
    const swaps = await finishOrderle(ws, 0);
    const boot = await admobCalls();
    const t = await evalJs(ws, TAP_NEXT(wait));
    await sleep(200);
    return { swaps, boot, t, calls: await admobCalls() };
  };
  const loaded = (calls) => calls.filter((c) => c.name === 'prepareInterstitial' && /^ca-app-pub-\d+\/\d+$/.test(c.arg || '')).length;
  const prepares = (calls) => calls.filter((c) => c.name === 'prepareInterstitial').length;

  const a = await run({}, 3000);
  check('ads real plugin: the app\'s own AdMob door asks consent, starts the SDK and loads one ad',
    a.swaps > 0 && countOf(a.boot, 'requestConsentInfo') === 1 && countOf(a.boot, 'initialize') === 1 && loaded(a.boot) === 1, callNames(a.boot));
  check('ads real plugin: the next eligible break shows it, then the next game opens',
    countOf(a.calls, 'showInterstitial') === 1 && countOf(a.calls, 'dismissed') === 1 && !!a.t && a.t.path === a.t.want, JSON.stringify({ calls: callNames(a.calls), t: a.t }));

  const b = await run({ __admobInit: 'reject' }, 3000);
  check('ads real plugin, initialize rejects: an ad is still loaded (counted as started)',
    b.swaps > 0 && countOf(b.boot, 'initialize') === 1 && loaded(b.boot) === 1, callNames(b.boot));
  check('ads real plugin, initialize rejects: the next eligible break shows that ad, then the next game opens',
    countOf(b.calls, 'showInterstitial') === 1 && !!b.t && b.t.path === b.t.want, JSON.stringify({ calls: callNames(b.calls), t: b.t }));

  const c = await run({ __admobInit: 'reject', __admobPrepare: 'fail' }, 1000);
  check('ads real plugin, initialize rejects and loading fails: no ad, "Next game" opens the next game within 1 s',
    c.swaps > 0 && prepares(c.calls) >= 1 && countOf(c.calls, 'showInterstitial') === 0 && !!c.t && c.t.path === c.t.want && c.t.ms <= 1000,
    JSON.stringify({ calls: callNames(c.calls), t: c.t }));
  await pageHealthy(ws, 'ads real plugin');
  await send(ws, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: fake.identifier });
}

async function main() {
  const profile =`${process.env.TEMP || process.env.TMP || '/tmp'}/yodoku-app-layout-${Date.now()}`;
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`,
    // Only this computer: a test must not reach the ad company or count as a visitor.
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost', 'about:blank'], { stdio: 'ignore' });
  try {
    await sleep(2800);
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    const page = list.find((t) => t.type === 'page');
    if (!page) throw new Error('No Chrome page target');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

    await send(ws, 'Page.enable');
    await send(ws, 'Runtime.enable');
    await send(ws, 'Emulation.setFocusEmulationEnabled', { enabled: true });
    if (process.env.PIN_DATE) {
      await send(ws, 'Page.addScriptToEvaluateOnNewDocument', {
        source: `(() => { const R = Date; const off = new R('${process.env.PIN_DATE}T12:00:00').getTime() - R.now();
          class D extends R { constructor(...a) { if (a.length === 0) super(R.now() + off); else super(...a); } static now() { return R.now() + off; } }
          window.Date = D; })();`,
      });
    }
    await send(ws, 'Page.addScriptToEvaluateOnNewDocument', {
      source: "window.__errs=[];window.addEventListener('error',e=>window.__errs.push({m:String(e.message),f:String(e.filename||'')}));window.addEventListener('unhandledrejection',e=>window.__errs.push({m:'rej:'+String(e.reason),f:''}));",
    });
    await setViewport(ws, PHONE);
    // The first page must be a real one, so the pinned clock (PIN_DATE) is already in it when a group reads today's date.
    if (process.env.PIN_DATE) await nav(ws, '/', 1200);

    // App pass.
    const bridge = await send(ws, 'Page.addScriptToEvaluateOnNewDocument', { source: APP_BRIDGE });
    console.log('── app pass');
    if (!ONLY || ONLY === 'orderle') await orderleApp(ws);
    if (!ONLY || ONLY === 'fermi') await fermiApp(ws);
    if (!ONLY || ONLY === 'fermi' || ONLY === 'fermirange') await fermiRange(ws);
    if (!ONLY || ONLY === 'quiz') await quizApp(ws);
    if (!ONLY || ONLY === 'quiz') await quizStates(ws);
    if (!ONLY || ONLY === 'quiz' || ONLY === 'quizkeys') await quizKeys(ws);
    if (!ONLY || ONLY === 'lettermix') await lettermixApp(ws);
    if (!ONLY || ONLY === 'lettermix') await lettermixHard(ws);
    if (!ONLY || ONLY === 'lettermix') await lettermixRestart(ws);
    if (!ONLY || ONLY === 'lettermix') await lettermixShare(ws);
    if (!ONLY || ONLY === 'lettermix' || ONLY === 'lmnarrow') await lettermixNarrow(ws);
    if (!ONLY || ONLY === 'changebyone') await changebyoneApp(ws);
    if (!ONLY || ONLY === 'changebyone') await changebyoneShare(ws);
    if (!ONLY || ONLY === 'changebyone' || ONLY === 'cboslots') await changebyoneSlots(ws);
    if (!ONLY || ONLY === 'wordpool') await wordpoolApp(ws);
    if (!ONLY || ONLY === 'wordpool') await wordpoolShare(ws);
    if (!ONLY || ONLY === 'wordpool' || ONLY === 'wplens') await wordpoolLens(ws);
    if (!ONLY || ONLY === 'seven') await sevenApp(ws);
    if (!ONLY || ONLY === 'seven') await sevenAutoDone(ws);
    if (!ONLY || ONLY === 'seven' || ONLY === 'sevenmarks') await sevenMarks(ws);
    if (!ONLY || ONLY === 'sticky') await stickyStatus(ws);
    if (!ONLY || ONLY === 'tabs') await tabsApp(ws);
    if (!ONLY || ONLY === 'tabs') await tabsBack(ws);
    if (!ONLY || ONLY === 'tabs') await tabsSupply(ws, false);
    if (!ONLY || ONLY === 'tabs') await tabsUpdateDay(ws);
    if (!ONLY || ONLY === 'tabs') await playLogMidnight(ws);
    if (ONLY === 'supply') await tabsSupply(ws, true);
    if (!ONLY || ONLY === 'money') await moneyAdsApp(ws);
    if (!ONLY || ONLY === 'money') await moneyNewPhone(ws);
    if (!ONLY || ONLY === 'money') await moneyFullApp(ws);
    if (!ONLY || ONLY === 'money') await moneyFullCalendars(ws);
    if (!ONLY || ONLY === 'money') await moneyPastLocks(ws);
    if (!ONLY || ONLY === 'money') await moneyAdsRealPlugin(ws);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await orderleShots(ws);
      await pageHealthy(ws, 'orderle pictures, last page');
      await fermiShots(ws);
      await pageHealthy(ws, 'fermi pictures, last page');
      await quizShots(ws);
      await pageHealthy(ws, 'quiz pictures, last page');
      await lettermixShots(ws);
      await pageHealthy(ws, 'lettermix pictures, last page');
      await changebyoneShots(ws);
      await pageHealthy(ws, 'changebyone pictures, last page');
      await wordpoolShots(ws);
      await pageHealthy(ws, 'wordpool pictures, last page');
      await sevenShots(ws);
      await pageHealthy(ws, 'seven pictures, last page');
      await tabsShots(ws);
      await pageHealthy(ws, 'tabs pictures, last page');
    }
    await send(ws, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: bridge.identifier });

    // Web pass.
    console.log('── web pass');
    if (!ONLY || ONLY === 'orderle') await orderleWeb(ws);
    if (!ONLY || ONLY === 'fermi') await fermiWeb(ws);
    if (!ONLY || ONLY === 'quiz') await quizWeb(ws);
    if (!ONLY || ONLY === 'lettermix') await lettermixWeb(ws);
    if (!ONLY || ONLY === 'changebyone') await changebyoneWeb(ws);
    if (!ONLY || ONLY === 'wordpool') await wordpoolWeb(ws);
    if (!ONLY || ONLY === 'seven') await sevenWeb(ws);
    if (!ONLY || ONLY === 'tabs') await tabsWeb(ws);
    if (!ONLY || ONLY === 'keys') await keysAfterHelpWeb(ws);
    if (!ONLY || ONLY === 'money') await moneyAdsWeb(ws);
    if (!ONLY || ONLY === 'money') await moneyFullWeb(ws);

    ws.close();
  } finally {
    chrome.kill();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length} checks, ${failed.length} failed.`);
  if (failed.length) {
    console.log('FAILED: ' + failed.map((f) => f.label).join(' | '));
    process.exit(1);
  }
  console.log('ALL CHECKS PASSED');
}

main().catch((e) => { console.error(e); process.exit(1); });
