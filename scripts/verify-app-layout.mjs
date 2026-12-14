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
import { mkdirSync, writeFileSync } from 'node:fs';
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
  await pressEscape(ws);
  await pageHealthy(ws, 'orderle reopened');

  // A past day: marks that day, never today.
  const yesterday = await evalJs(ws, DAY_JS(-1));
  const todayBefore = await evalJs(ws, DONE_FOR(JSON.stringify(today)));
  await nav(ws, `/orderle/play?date=${yesterday}`);
  const pastSwaps = await swapUntilResult(ws);
  check('orderle past day: result panel opens when over', pastSwaps >= 0, `after ${pastSwaps} swaps`);
  const doneYesterday = JSON.parse(await evalJs(ws, DONE_FOR(JSON.stringify(yesterday))));
  check('orderle past day: marked done for that day', doneYesterday.includes('orderle'), JSON.stringify(doneYesterday));
  const todayAfter = await evalJs(ws, DONE_FOR(JSON.stringify(today)));
  check("orderle past day: today's list unchanged", todayAfter === todayBefore, `${todayBefore} -> ${todayAfter}`);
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
