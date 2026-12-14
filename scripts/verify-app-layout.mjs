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
//
// Groups are added per game (one per task of the app-layout plan).

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9231);
const BASE = process.argv[2] || 'http://127.0.0.1:4176';
const SHOTS = process.argv[3] || '';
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

// ── Main ────────────────────────────────────────────────────────────────────

async function main() {
  const profile = `${process.env.TEMP || process.env.TMP || '/tmp'}/yodoku-app-layout-${Date.now()}`;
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
    await send(ws, 'Page.addScriptToEvaluateOnNewDocument', {
      source: "window.__errs=[];window.addEventListener('error',e=>window.__errs.push({m:String(e.message),f:String(e.filename||'')}));window.addEventListener('unhandledrejection',e=>window.__errs.push({m:'rej:'+String(e.reason),f:''}));",
    });
    await setViewport(ws, PHONE);

    // App pass.
    const bridge = await send(ws, 'Page.addScriptToEvaluateOnNewDocument', { source: APP_BRIDGE });
    console.log('── app pass');
    await orderleApp(ws);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await orderleShots(ws);
      await pageHealthy(ws, 'orderle pictures, last page');
    }
    await send(ws, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: bridge.identifier });

    // Web pass.
    console.log('── web pass');
    await orderleWeb(ws);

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
