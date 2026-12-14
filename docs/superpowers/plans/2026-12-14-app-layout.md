# App layout (bottom tabs, one game screen, pop-up panels) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the Android app a bottom tab bar (Today, Past, Stats, More) and move all seven games onto one shared game screen with shared Win / Not solved / How to play panels, with the phone keyboard never opening.

**Architecture:** Pure, import-free rule modules (stars, share text, game list, done log, overlay stack) carry every value the spec pins and are tested with plain `node`. A small kit in `src/components/game/` (screen frame, feedback strip, sheet, result panel, help sheet) is used by every game page on both website and app; the frame shows its own top bar only in the app, where the game layouts hide their old header. App-only tab screens live in `src/pages/app/` and are chosen in `App.tsx` with `isNativeApp()`.

**Tech Stack:** React 19, TypeScript, Vite 7, Tailwind 4, React Router 7, Capacitor 8 (Android `app.yodoku`). Tests are `node scripts/*.mjs` (Node 22 type stripping, explicit `.ts` imports) plus headless-Chrome checks over the DevTools protocol.

**Spec:** `docs/superpowers/specs/2026-12-14-app-layout-design.md`. Drawings: https://claude.ai/artifact/SdsJ59RBQotTi7UgFj47b2 (artboards named in the spec).

## Global Constraints

- Branch `feat/app-polish`. Never push, never merge to `main`, never build a release or upload to Play: each needs the owner's new yes.
- `git add` with explicit paths only. Never commit `YODOKU-ONE-YEAR-PLAN.md`, `docs/AUDIT-2026-12-12.md`, `docs/PRE-PRODUCTION-FIXES-2026-12-12.md`, `docs/review/`, `docs/reviews/`. Never open `.env*`, keystores or `android/keystore.properties`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- No `<input>` or `<textarea>` anywhere inside a game screen. Physical keys work through a `window` `keydown` listener that ignores events with Ctrl, Meta or Alt held and does nothing while a sheet or panel is open (`hasOverlay()` from `src/utils/overlayStack.ts`); this also applies to the existing listeners in ORDERLE, Change by One and Word Pool.
- Colours: ink `#141414`, paper `#f6f3ec`, lime `#d9f24b`, muted `#5f5e5a`. Game accents: lettermix `#ff5a5f`, changebyone `#5bc9ff`, wordpool `#7aa7ff`, orderle `#39c96b`, fermi `#ff6b35`, quiz `#a78bfa`, seven `#e7b10a`. A game's accent is used only for its name, card tag, progress segment and small accents.
- Cards: white, 2.5 px ink border, hard `4px 4px 0 #141414` shadow. Inter for text, JetBrains Mono for labels (both already bundled).
- Every button at least 44 × 44 px; letter keys may be narrower but at least 44 px tall. Nothing cut off or scrolling sideways at 360 px width.
- Sound only through `playSound` / `useSoundOnRise` (`src/utils/sound.ts`), vibration only through `hapticTap` (`src/utils/nativeShell.ts`), so the Settings switches keep working.
- Existing localStorage keys keep their meaning; new fields are optional and old data must load. The streak (`yodoku_play_log`, `recordToday()`, `getDailySummary()`) is not changed.
- The website keeps its layout header (← Home, Menu) and its `AdSlot`s; the bottom tab bar, Today tab and Past tab are app-only.
- `npx cap sync android` rewrites two gradle files with line-ending changes only: revert them before committing. Never use port 9333.

## Review Focus

1. **Saved data from before the update** (progress mid-game, games finished earlier today, Clear the String completions without a hint count, Word Pool sessions without a hint count) loads without errors; a game finished before the update shows its panel on reopen and is then counted as done. Tests: Task 5 step 6 and Task 7 step 6.
2. **Phone Back or Escape while a sheet or panel is open** closes only that sheet or panel, never leaves the game. Tests: `overlayStack` in Task 1; Escape checks in Task 2 step 1.
3. **Small phone (360 × 640) in a typing game:** the typed word and the question stay visible above the bottom deck. Tests: the `typedVisible` check added in Tasks 3, 5, 6, 7, 8.
4. **Desktop website with a real keyboard:** FERMI and 7 Letters still accept digits/letters, Backspace and Enter after their text boxes are removed, and Ctrl+C or keys pressed while a panel is open do nothing. Tests: the keydown checks in Task 3 step 1 and Task 8 step 1.
5. **Playing a past day** marks that date as done, not today, and changes neither today's "n of 7" nor the streak. Tests: `doneIdsFor` in Task 1; past-day ORDERLE check in Task 2 step 1.

---

## File map

| File | Responsibility |
|---|---|
| `src/utils/gameMeta.ts` (new, import-free) | `GameId`, game order, names, kinds, accents, today/past paths |
| `src/utils/stars.ts` (new, import-free) | All 0–3 star rules |
| `src/utils/shareText.ts` (new, import-free) | The one share text format |
| `src/utils/doneLog.ts` (new, import-free) | "Done" per date (`yodoku_done_v1`), first-time help (`yodoku_help_seen_v1`) |
| `src/utils/overlayStack.ts` (new, import-free) | Which sheet/panel is on top, for Back and Escape |
| `scripts/test-app-core.mjs` (new) | Node tests for the five modules above |
| `src/components/game/GameScreen.tsx`, `game.css` | The five-part frame |
| `src/components/game/useFeedback.ts`, `FeedbackStrip.tsx` | Messages, shake, sound, vibration |
| `src/components/game/Sheet.tsx` | Overlay primitive (dim, focus, Escape, Back) |
| `src/components/game/ResultPanel.tsx` | Win / Not solved / Done panel |
| `src/components/game/HowToPlaySheet.tsx` | Help sheet |
| `src/components/game/useDoneIds.ts` | Live list of done games for a date |
| `scripts/verify-app-layout.mjs` (new) | Headless-Chrome checks, app mode and web mode |
| `src/components/app/AppTabBar.tsx`, `src/pages/app/TodayTab.tsx`, `src/pages/app/PastTab.tsx` (new) | App-only tabs |
| Each game page and layout | Moved onto the kit (one task per game) |

---

### Task 1: Shared rules as pure modules

**Files:**
- Create: `src/utils/gameMeta.ts`, `src/utils/stars.ts`, `src/utils/shareText.ts`, `src/utils/doneLog.ts`, `src/utils/overlayStack.ts`
- Test: `scripts/test-app-core.mjs`; Modify: `package.json` (append `&& node scripts/test-app-core.mjs` to `"test"`)

**Interfaces:**
- Consumes: `GAME_IDS` from `src/utils/playLogCore.ts` (test only).
- Produces (all five files have no imports):
  - `gameMeta.ts`: `type GameId = 'lettermix'|'changebyone'|'wordpool'|'orderle'|'fermi'|'quiz'|'seven'`; `GAME_ORDER: readonly GameId[]` (that order); `GAME_META: Record<GameId, { name: string; kind: string; accent: string; initial: string }>`; `gamePath(id: GameId, date?: string): string`; `gameNumber(id: GameId): number` (1–7).
  - `stars.ts`: `type Stars = 0|1|2|3`; `starsByHints(hints: number): Stars`; `starsChangeByOne(moves: number, optimal: number): Stars`; `starsOrderle(won: boolean, attempts: number, optimal: number): Stars`; `starsFermi(won: boolean, attempts: number): Stars`; `starsQuiz(correct: number, total: number): Stars`; `starsSeven(tierLabel: string): Stars`.
  - `shareText.ts`: `formatShareDate(date: string): string`; `buildShareText(o: { gameName: string; date: string; stars: number; resultLine: string; streak: number }): string`.
  - `doneLog.ts`: `DONE_KEY = 'yodoku_done_v1'`, `HELP_KEY = 'yodoku_help_seen_v1'`, `DONE_EVENT = 'yk-done-change'`; `type DoneLog = Record<string, string[]>`; `readDoneLog(raw: string | null): DoneLog`; `addDone(log: DoneLog, date: string, id: string): DoneLog | null` (null when already present); `doneIdsFor(playLog: Record<string, string[]>, doneLog: DoneLog, date: string): string[]`; `nextUndone(order: readonly string[], done: readonly string[], after?: string): string | null`; `loadDoneLog(): DoneLog`; `isDone(id: string, date: string): boolean`; `markDone(id: string, date: string): void`; `helpSeen(id: string): boolean`; `markHelpSeen(id: string): void`.
  - `overlayStack.ts`: `pushOverlay(close: () => void): () => void` (returns a remover); `closeTopOverlay(): boolean`; `hasOverlay(): boolean` (game keydown listeners use it to do nothing while a sheet or panel is open).
  - `nextUndone` searches the order starting just after `after` and wrapping round; `after` itself is never returned.

- [ ] **Step 1: Write the failing test `scripts/test-app-core.mjs`**

Same style as `scripts/test-quiz-storage.mjs`: install a fake `globalThis.localStorage` (Map-backed) and a minimal `globalThis.window` with `dispatchEvent` that counts calls, then `await import('../src/utils/<file>.ts')` for each module. Print `FAIL: <label>` and set `process.exitCode = 1` on any failure, else `ALL CHECKS PASSED`. Assertions:

```js
// gameMeta
eq(GAME_ORDER, GAME_IDS)                                    // from playLogCore.ts
eq(GAME_META.lettermix.name, 'Clear the String'); eq(GAME_META.seven.name, '7 Letters')
eq(GAME_META.orderle.kind, 'Put in order'); eq(GAME_META.changebyone.kind, 'Word ladder')
eq(gameNumber('orderle'), 4)
eq(gamePath('orderle'), '/orderle/play'); eq(gamePath('orderle', '2026-12-01'), '/orderle/play?date=2026-12-01')
eq(gamePath('lettermix', '2026-12-01'), '/lettermix/play/2026-12-01/easy')
eq(gamePath('changebyone', '2026-12-01'), '/changebyone/play/2026-12-01')
eq(gamePath('wordpool'), '/wordpool/play'); eq(gamePath('wordpool', '2026-12-01'), '/wordpool/2026-12-01')
eq(gamePath('seven', '2026-12-01'), '/seven/play?date=2026-12-01')
// stars
eq([0,1,2,3,9].map(starsByHints), [3,2,2,1,1])
eq([5,7,8,9,12].map(m => starsChangeByOne(m, 5)), [3,3,2,2,1])
eq(starsOrderle(true,3,3), 3); eq(starsOrderle(true,4,3), 2); eq(starsOrderle(true,6,3), 1); eq(starsOrderle(false,6,3), 0)
eq([1,2,3,4,5,6].map(a => starsFermi(true,a)), [3,3,2,2,1,1]); eq(starsFermi(false,6), 0)
eq([10,9,8,6,5,3,2,0].map(c => starsQuiz(c,10)), [3,3,2,2,1,1,0,0])
eq(['Perfect','Mastermind','Amazing','Great','Solid','Good','Beginner'].map(starsSeven), [3,3,2,2,1,1,0])
// shareText
eq(formatShareDate('2026-12-14'), '14 Dec 2026'); eq(formatShareDate('2027-01-03'), '3 Jan 2027')
eq(buildShareText({ gameName: 'ORDERLE', date: '2026-12-14', stars: 2, resultLine: 'Solved in 4 of 6 tries', streak: 12 }),
   'Yodoku · ORDERLE · 14 Dec 2026\n★★☆ Solved in 4 of 6 tries\n🔥 12 days\nyodoku.app')
eq(buildShareText({ gameName: 'FERMI', date: '2026-12-14', stars: 0, resultLine: 'Not solved', streak: 1 }).split('\n')[2], '🔥 1 day')
eq(buildShareText({ gameName: 'FERMI', date: '2026-12-14', stars: 0, resultLine: 'Not solved', streak: 0 }).split('\n').length, 3) // no streak line
// doneLog (pure)
eq(readDoneLog(null), {}); eq(readDoneLog('not json'), {}); eq(readDoneLog('{"2026-12-14":["quiz",5]}'), { '2026-12-14': ['quiz'] })
eq(addDone({}, '2026-12-14', 'quiz'), { '2026-12-14': ['quiz'] }); eq(addDone({ '2026-12-14': ['quiz'] }, '2026-12-14', 'quiz'), null)
eq(doneIdsFor({ '2026-12-13': ['quiz','seven'] }, { '2026-12-13': ['seven','fermi'] }, '2026-12-13').sort(), ['fermi','quiz','seven'])
eq(doneIdsFor({}, {}, '2026-12-13'), [])
eq(nextUndone(GAME_ORDER, ['lettermix','changebyone']), 'wordpool')
eq(nextUndone(GAME_ORDER, ['wordpool'], 'seven'), 'lettermix')        // wraps after the current game
eq(nextUndone(GAME_ORDER, [...GAME_ORDER]), null)
// doneLog (storage)
markDone('orderle', '2026-12-13'); eq(isDone('orderle', '2026-12-13'), true); eq(isDone('orderle', '2026-12-14'), false)
eq(eventsDispatched, 1); markDone('orderle', '2026-12-13'); eq(eventsDispatched, 1)   // no event when unchanged
eq(helpSeen('fermi'), false); markHelpSeen('fermi'); eq(helpSeen('fermi'), true)
// overlayStack
const closed = []; const rmA = pushOverlay(() => closed.push('a')); pushOverlay(() => closed.push('b'))
eq(hasOverlay(), true)
eq(closeTopOverlay(), true); eq(closed, ['b'])     // closes only the top one
rmA(); eq(closeTopOverlay(), false); eq(hasOverlay(), false)   // nothing left
eq(nextUndone(GAME_ORDER, [], 'seven'), 'lettermix'); eq(nextUndone(['a','b'], ['b'], 'a'), null)   // never returns `after`
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `node scripts/test-app-core.mjs`
Expected: error `Cannot find module …/src/utils/gameMeta.ts`.

- [ ] **Step 3: Implement the five modules**

Values: names `Clear the String`, `Change by One`, `Word Pool`, `ORDERLE`, `FERMI`, `Quiz Master`, `7 Letters`; kinds `Words`, `Word ladder`, `Categories`, `Put in order`, `Estimate`, `Trivia`, `Make words`; initials `C`, `C`, `W`, `O`, `F`, `Q`, `7`. `starsQuiz` works on `correct / total` (≥ 0.9 → 3, ≥ 0.6 → 2, ≥ 0.3 → 1), compared in whole numbers (`correct * 10 >= total * 9`, and so on) so no rounding slips in. `starsSeven` matches the labels in `TIER_LADDER` of `src/utils/sevenLettersLogic.ts`. `formatShareDate` splits the string (no `Date` parsing, so no time-zone shift). `markDone` keeps the newest 800 dates, writes `DONE_KEY`, and calls `window.dispatchEvent(new Event(DONE_EVENT))` only when the log changed and `window` exists. Bad JSON or wrong shapes read as empty.

- [ ] **Step 4: Run the tests**

Run: `node scripts/test-app-core.mjs && npm test`
Expected: `ALL CHECKS PASSED`, then every existing test passes.

- [ ] **Step 5: Commit**

```bash
git add src/utils/gameMeta.ts src/utils/stars.ts src/utils/shareText.ts src/utils/doneLog.ts src/utils/overlayStack.ts scripts/test-app-core.mjs package.json
git commit -m "App layout: shared rules for stars, share text, done games and panels"
```

---

### Task 2: The game screen kit, and ORDERLE on it

**Files:**
- Create: `src/components/game/GameScreen.tsx`, `src/components/game/game.css`, `src/components/game/useFeedback.ts`, `src/components/game/FeedbackStrip.tsx`, `src/components/game/Sheet.tsx`, `src/components/game/ResultPanel.tsx`, `src/components/game/HowToPlaySheet.tsx`, `src/components/game/useDoneIds.ts`, `scripts/verify-app-layout.mjs`
- Modify: `src/components/NativeShell.tsx` (back-button handler, ~:45-65), `src/pages/OrderlePage.tsx`, `src/layouts/OrderleLayout.tsx`

**Interfaces:**
- Consumes: everything Task 1 produces; `ShareCardModal` (`{open, onClose, options: ShareCardOptions, shareText}`); `AdSlot({slot, minHeight?})`; `currentStreak`, `recordToday` (`playLog.ts`, `playLogCore.ts`); `getTodayDateStr()` (`dailySeed.ts`); `isNativeApp()` (`platform.ts`); `playSound`, `hapticTap`.
- Produces:
  - `useDoneIds(date: string): string[]` — `loadDoneLog()[date] ?? []`, re-read on `DONE_EVENT`.
  - `useFeedback(): { feedback: Feedback | null; say(text: string, kind: 'bad' | 'good' | 'info'): void }` with `type Feedback = { text: string; kind: 'bad'|'good'|'info'; id: number }`. `say` shows the text for 1.6 s; `'bad'` also plays `bad`, calls `hapticTap()` and makes the board shake; `'good'` plays `good`. Games stop calling `playSound('bad'|'good')` themselves where they now call `say`; `win` sounds stay where they are.
  - `<GameScreen game date cardTag card status pill feedback onHelp deck? actions?>{board}</GameScreen>` with props `{ game: GameId; date: string; cardTag: string; card: ReactNode; status: ReactNode; pill: ReactNode; feedback: Feedback | null; onHelp: () => void; deck?: ReactNode; actions?: ReactNode; children: ReactNode }`. Board wrapper carries `data-yk-board`; deck wrapper `data-yk-deck`; top bar `data-yk-topbar`; help button `data-yk-help`.
  - `<Sheet open onClose kind="help" | "result">` — `role="dialog"`, `aria-modal`, dims the screen, closes on Escape and on Back via `pushOverlay` while open, attribute `data-yk-sheet={kind}`.
  - `<ResultPanel summary date onClose shareCard adSlot? secondary?>` with `type ResultSummary = { game: GameId; outcome: 'solved' | 'notSolved' | 'stuck' | 'done'; stars: Stars; title: string; resultLine: string; answer?: ReactNode; bestAttempt?: string }`, `shareCard: Omit<ShareCardOptions, 'lines'>`, `secondary?: { label: string; onClick: () => void }`.
  - `<HowToPlaySheet game open onClose steps stars>` with `steps: [ReactNode, ReactNode, ReactNode]`, `stars: { label: string; value: string }[]`.
  - `useHelp(game: GameId): { helpOpen: boolean; openHelp(): void; closeHelp(): void }` (exported from `HowToPlaySheet.tsx`): starts open when `!helpSeen(game)`; `closeHelp` calls `markHelpSeen(game)`.

- [ ] **Step 1: Write the failing check `scripts/verify-app-layout.mjs`**

Copy the CDP helpers (`send`, `check`, `evalJs`, `nav`, `drainErrors`, `overflow`) from `scripts/verify-player-wishlist.mjs`. Usage `node scripts/verify-app-layout.mjs http://127.0.0.1:4176`; CDP port 9231; viewport 360 × 640. Two passes: **app mode** injects the Capacitor bridge before page scripts exactly as `scripts/verify-native-shell.mjs` part (e) does with `Page.addScriptToEvaluateOnNewDocument` (do not use `?native=1`: it is lost on the first in-app navigation); if the injected bridge makes Capacitor plugin calls throw, extend the stub so those calls resolve quietly rather than filtering errors out, and if that cannot be done, filter only errors that name a Capacitor plugin and list them in the report; **web mode** injects nothing. Clear localStorage between groups. Groups are added per task; this task adds `orderle`:

- app `/orderle/play`, fresh storage: `[data-yk-sheet="help"]` present; `[data-yk-topbar]` present; `document.querySelectorAll('button[aria-label="Menu"], input, textarea').length === 0` (the old layout header is gone); press Escape → sheet gone and `JSON.parse(localStorage.yodoku_help_seen_v1)` includes `orderle`; reload → no help sheet.
- swap tiles 1 and 2 by clicking until `[data-yk-sheet="result"]` appears (at most 8 swaps) → `loadDoneLog` storage for today includes `orderle`; reload → result panel shown again; press Escape → board visible, no panel.
- app `/orderle/play?date=<yesterday>` played to the end the same way → `yodoku_done_v1[<yesterday>]` includes `orderle` and today's list did not change.
- web `/orderle/play`: page has the layout's `header` with `a[href="/"]`, no `[data-yk-topbar]`, has `[data-yk-help]`.
- every page in both passes: `overflow(ws) === false`, `drainErrors(ws)` empty.

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm run build`, start `node scripts/serve-dist.mjs 4176` in the background, then `node scripts/verify-app-layout.mjs http://127.0.0.1:4176`. ("Restart the server" in later tasks means: stop that background server, rebuild, start it again.)
Expected: `FAIL: orderle help sheet shown on first visit` (and other orderle failures).

- [ ] **Step 3: Build the kit**

- `GameScreen`: in the app (`isNativeApp()`), a column of `height: 100dvh`: ink top bar (Back `<Link to="/">`, name in accent mono 18/800, `Game {gameNumber} of 7 · {kind}`, `?` button, 7 segments from `useDoneIds(date)`: lime = done, accent = this game, `#3a3a3a` = not yet), then a scrolling middle (status row, card with accent tag, board), then the deck (white, 2.5 px ink top border, bottom padding `env(safe-area-inset-bottom)`), with the feedback strip sitting directly above the deck. On the website: no top bar, normal page flow, the `?` button at the right end of the status row.
- `game.css`: `.yk-shake` keyframe (about 300 ms, ±6 px), turned off under `@media (prefers-reduced-motion: reduce)`.
- `ResultPanel`: layout as the drawings "Win panel" and "Not solved panel": tilted tag (`SOLVED` lime for solved; `OUT OF TRIES` white for notSolved; `STUCK` white for stuck; `DONE` lime for done), game name, title, result line, three stars (middle larger; empty dashed when not earned), for notSolved/stuck the answer and best attempt, then streak row (`{n} days in a row` with `+1` when today was its first done game; for notSolved/stuck `Streak safe: {n} days` and `Playing counts, winning is a bonus`), today's 7-part bar, lime `Next game: {name} →` (target `nextUndone(GAME_ORDER, done, game)`, where `done` is `useDoneIds(date)` for today and `doneIdsFor(loadPlayLog(), loadDoneLog(), date)` for a past date; links `gamePath(id)` for today and `gamePath(id, date)` for a past date; hidden when null), `secondary` as a white button, then Share and Today. Share opens `ShareCardModal` with `shareText = buildShareText({ gameName: GAME_META[game].name.toUpperCase(), date, stars, resultLine, streak })` and `options = { ...shareCard, lines: [stars as ★/☆, resultLine] }`. On mount it calls `recordToday()`. When not in the app and `adSlot` is given, `<AdSlot slot={adSlot} />` sits under the buttons.
- `NativeShell` back handler: first `if (closeTopOverlay()) return;`, then the existing behaviour.

- [ ] **Step 4: Move ORDERLE onto the kit**

In `OrderleLayout.tsx`, when `isNativeApp()` return `<Outlet />` only (no header, no `<main>` padding). In `OrderlePage.tsx`: status `Tap two tiles to swap them`; pill `{maxAttempts - attempts} tries left`; card tag = the puzzle's category field if it has one, else `ORDERLE`, card text "Put these in order, first to last" + `puzzle.rule`; board = numbered tiles with the right-spot dot, then a dashed line `After your last swap: {n} of {N} are in the right spot` and the line `Every swap is one try and is checked at once.`; no deck, no actions. When `state.over`: open the ResultPanel (`title` "Perfect order" when `attempts === optimal`, else "In order"; result line `Solved in {attempts} of {maxAttempts} tries`, or for a loss `Not solved` with `answer` = the correct order and `bestAttempt` = `{best} of {N} in the right spot`), stars `starsOrderle(won, attempts, optimal)`, `adSlot="orderle-results"`, `secondary` = the existing practice round. Call `markDone('orderle', date)` when `over` for daily and archive kinds (not practice). Reopening an over game opens the panel; closing it shows the board read-only. Help steps from the drawing "How to play panel"; stars rows `Fewest swaps possible / 3 stars`, `One swap more / 2 stars`, `Any other win / 1 star`. Remove the old inline results card, its `handleShare` copy button and the old rule panel; keep `shareOrderleText` in `orderleLogic.ts` (unused, untouched).

- [ ] **Step 5: Run the checks**

Run: `npm test && npm run build`, restart the server, `node scripts/verify-app-layout.mjs http://127.0.0.1:4176`
Expected: all orderle checks `ok`, `ALL CHECKS PASSED`.

- [ ] **Step 6: Look at it**

Screenshot `/orderle/play` in app mode at 390 × 844 (same CDP session, `Page.captureScreenshot`) and compare with the artboard "Game screen: ORDERLE"; fix visible differences in spacing, sizes and colours.

- [ ] **Step 7: Commit**

```bash
git add src/components/game src/components/NativeShell.tsx src/pages/OrderlePage.tsx src/layouts/OrderleLayout.tsx scripts/verify-app-layout.mjs
git commit -m "App layout: shared game screen and panels, ORDERLE moved onto it"
```

---

### Task 3: FERMI on the game screen, no phone keyboard

**Files:** Modify `src/pages/FermiPage.tsx`, `src/layouts/FermiLayout.tsx`, `scripts/verify-app-layout.mjs`

**Interfaces:** Consumes the Task 2 kit; `readNumber` (`numberInput.ts`), `formatNumber`, `fermiFeedback` (`fermiLogic.ts`); `starsFermi`.

- [ ] **Step 1: Add the `fermi` group to the check**

app `/fermi/play`: `input, textarea` count 0; close help; dispatch keydown `3` then `Enter` → one guess row in `[data-yk-board]`; click pad buttons `7`, `million`, then `Guess` → a second row; Ctrl+`3` adds nothing to `[data-yk-typed]`; `typedVisible`: at 360 × 640 the `[data-yk-typed]` box's bottom ≤ `[data-yk-deck]` top. web `/fermi/play`: keydown `5`, `Enter` → one guess row.

- [ ] **Step 2: Run it to make sure it fails**

Expected: `FAIL: fermi has no text box` (and others).

- [ ] **Step 3: Rebuild the page on the kit**

Layout: app → `<Outlet />` only. Status `Within 5% wins`; pill `{6 - attempts} tries left`; card tag = question category, question text and unit line ("Answer in beats"); board = guess rows (`{n} · {formatted}` + `Higher ↑` / `Lower ↓` chip coloured by `fermiColor`), then the typed display `data-yk-typed` (`inputVal` or grey `e.g. 7 million`, with a caret). Deck = the existing 15-button pad; actions = one lime `Guess` (flex 1); no Hint. Remove the `<input>`, the `<form>` and the focus-after-guess effect. Add a `window` keydown listener: `0-9`, `.`, `,` append; Backspace deletes; Enter submits. Not-a-number goes through `say('Not a number', 'bad')`. Result: title builder's choice, result line `Solved in {attempts} of 6 guesses`, loss `Not solved` + answer `formatNumber(answer)` + unit + best attempt `Your best guess: {x}, {pct}% off`; `adSlot="fermi-results"`; secondary = practice round; `markDone('fermi', date)` when over (not practice). Help: three steps from the FERMI About text; stars `1–2 guesses / 3`, `3–4 / 2`, `5–6 / 1`.

- [ ] **Step 4: Run the checks** — `npm test && npm run build`, restart server, run verify. Expected: `ALL CHECKS PASSED`.

- [ ] **Step 5: Look at it** — screenshot vs artboard "Game screen: FERMI".

- [ ] **Step 6: Commit** — `git add src/pages/FermiPage.tsx src/layouts/FermiLayout.tsx scripts/verify-app-layout.mjs`, message `App layout: FERMI on the shared screen, number pad only`.

---

### Task 4: Quiz Master on the game screen, one streak

**Files:** Modify `src/pages/QuizPage.tsx`, `src/layouts/QuizLayout.tsx`, `scripts/verify-app-layout.mjs`

**Interfaces:** Consumes the kit; `scoreQuiz`, `verdict` (`quizLogic.ts`); `starsQuiz`.

- [ ] **Step 1: Add the `quiz` group** — app `/quiz/play`: no `input`; page text has no `Streak:`; click answer A → feedback strip in the card shows the explanation (keep the wording `verify-player-wishlist.mjs` checks); `Next question` advances to `Question 2 of 10`; answer all 10 → result panel tag `DONE`; `yodoku_done_v1[today]` includes `quiz`; `localStorage.yodoku_quiz_streak` unchanged from its seeded value.
- [ ] **Step 2: Run it to make sure it fails.**
- [ ] **Step 3: Rebuild the page on the kit** — status `Question {n} of 10`; pill `{correct} right`; card = category tag, question, the existing `q.hint` line before answering, the lime explanation strip after; deck = four answer buttons A–D (selected right = lime with check, wrong = red-tinted), actions = one lime `Next question →` (last question: `See result`). Remove the `bumpStreak` call and the streak line; leave `quizStorage.ts` as it is. Result: outcome `done`, title `verdict(score, total)`, result line `{score} of {total} right`, stars `starsQuiz(score, total)`, `adSlot="quiz-results"`, secondary `Play again` → existing `handleReplay`. `markDone('quiz', date)` in `finish`. Keep `ResumeBanner`. Help steps from the Quiz About text; stars `9–10 right / 3`, `6–8 / 2`, `3–5 / 1`.
- [ ] **Step 4: Run the checks** (also `node scripts/test-quiz-storage.mjs`). Expected: pass.
- [ ] **Step 5: Look at it** — vs artboard "Game screen: Quiz Master".
- [ ] **Step 6: Commit** — `App layout: Quiz Master on the shared screen, one streak`.

---

### Task 5: Clear the String on the game screen

**Files:** Modify `src/pages/LetterMixPage.tsx`, `src/layouts/LetterMixLayout.tsx`, `src/utils/storage.ts:9,41`, `scripts/verify-app-layout.mjs`

**Interfaces:** Consumes the kit; `starsByHints`. Changes `LetterMixCompleted` to `Record<string, { words: string[]; hintsUsed?: number }>` and `setLetterMixCompleted(date: string, level: string, words: string[], hintsUsed?: number)`.

- [ ] **Step 1: Add the `lettermix` group** — app `/lettermix/play`: no `input`; level chips Easy/Medium/Hard; tap three letter tiles → `[data-yk-typed]` shows three letters; `⌫` removes one; `typedVisible`; Submit of a non-word → feedback strip text and board has `.yk-shake`.
- [ ] **Step 2: Run it to make sure it fails.**
- [ ] **Step 3: Store hints with completion** — pass `hintsUsed` where the page writes the completion (~:285); on reopen read it (missing → 0).
- [ ] **Step 4: Rebuild the page on the kit** — layout in app: `<Outlet context={{ setResetHandler }} />` only (keep the outlet context). Status = level chips (`switchLevel`); pill `{found} of {total} found`; card tag `HIDDEN WORDS` = found words plus empty slots sized to each unfound solution word; board = typed display `data-yk-typed`; deck = letter tiles in a 6-column grid; actions = `Hint`, `⌫` (removes last selected letter), lime `Submit`. Wrong / already found / too short through `say`. Win: title builder's choice, result line `All {total} words found` + `, {h} hints` when any, stars `starsByHints(hintsUsed)`, secondary `Next level: Medium` / `Next level: Hard` when one exists. Stuck (`isStuck`): outcome `stuck`, stars 0, secondary `Try again` → `handleReset`. `markDone('lettermix', date)` when the Easy level is won. Remove the rules modal, the old `ResultsPanel` and the "Stuck!" card. Help steps from the old rules modal text; stars `No hints / 3`, `1–2 hints / 2`, `3 or more / 1`.
- [ ] **Step 5: Run the checks.**
- [ ] **Step 6: Old-data check (Review Focus 1)** — add: seed `yodoku_lettermix_completed` with `{"lettermix_<today>_easy":{"words":[…the real Easy solution words read from /data/lettermix-puzzles.json…]}}` (no `hintsUsed`), open `/lettermix/play` → result panel with 3 filled stars, no console errors, and `yodoku_done_v1[today]` now includes `lettermix`. Run verify; expected pass.
- [ ] **Step 7: Look at it** — vs artboard "Game screen: Clear the String".
- [ ] **Step 8: Commit** — include `src/utils/storage.ts`; message `App layout: Clear the String on the shared screen`.

---

### Task 6: Change by One on the game screen

**Files:** Modify `src/pages/ChangeByOnePage.tsx`, `src/layouts/ChangeByOneLayout.tsx`, `src/components/OnScreenKeyboard.tsx`, `scripts/verify-app-layout.mjs`

**Interfaces:** Consumes the kit; `starsChangeByOne`. Changes `OnScreenKeyboard` props to `theme: 'cbo' | 'wp' | 'yk'` and adds `showEnter?: boolean` (default `true`).

- [ ] **Step 1: Add the `changebyone` group** — app `/changebyone/play`: no `input`; chips 4–7; keyboard keys fire on `pointerdown` (dispatch `pointerdown`, not `click`, as the note in `verify-player-wishlist.mjs` explains): type four letters → `[data-yk-typed]` shows them; the keyboard has no Enter key; the actions row has `Hint` and `Enter`; `typedVisible`.
- [ ] **Step 2: Run it to make sure it fails.**
- [ ] **Step 3: Add the `yk` keyboard theme** — white keys, 2 px ink border, ink text, ⌫ key; with `showEnter={false}` the Enter key is not drawn. The `cbo` and `wp` themes stay as they are.
- [ ] **Step 4: Rebuild the page on the kit** — status = length chips (`activeLength`); pill `{moves} of {maxMoves} moves`; card tag `{n} LETTERS`, goal `START → END`; board = ladder rows with the typed row `data-yk-typed`; deck = `<OnScreenKeyboard theme="yk" showEnter={false} … />`; actions `Hint`, lime `Enter`. Messages (not a word, not one letter changed, out of moves → chain reset) through `say`. A ladder won → ResultPanel for that ladder: result line `Solved in {moves} moves (best {optimal})`, stars `starsChangeByOne(moves, optimal)`, secondary `Next ladder: {n} letters` when another is unsolved. Reopening shows the panel only when the active ladder is solved (all four solved → the 7-letter ladder's panel). `markDone('changebyone', date)` when the 4-letter ladder is won. Remove `RulesModal`, the combined `ResultsPanel` and the per-ladder win box. Help from the old `RulesModal` text; stars `Best moves + 2 or fewer / 3`, `+ 4 or fewer / 2`, `More / 1`. Do not change the `[]` load effect or the `cbo_hintsUsed` key (both noted as existing issues in the final report).
- [ ] **Step 5: Run the checks.**
- [ ] **Step 6: Look at it** — vs artboard "Game screen: Change by One".
- [ ] **Step 7: Commit** — `App layout: Change by One on the shared screen`.

---

### Task 7: Word Pool on the game screen

**Files:** Modify `src/pages/WordPoolPage.tsx`, `src/layouts/WordPoolLayout.tsx`, `src/utils/storage.ts` (WP daily section), `scripts/verify-app-layout.mjs`

**Interfaces:** Consumes the kit and the Task 6 keyboard props; `starsByHints`. Adds `WP_DAILY_HINTS = 'yodoku_wordpool_daily_hints'`, `getWordPoolDailySessionHints(date: string, levelNum: number): number`, `saveWordPoolDailySessionHints(date: string, levelNum: number, n: number): void` (key `"<date>_<level>"`, cleared with the session words on level completion).

- [ ] **Step 1: Add the `wordpool` group** — app `/wordpool/play`: no `input`; no inline "How to play" card; chips L1…; type a word on the keyboard → `[data-yk-typed]`; press `Hint` → reload → the hint count is kept (read `yodoku_wordpool_daily_hints`); the hint still reveals a letter position (the wording `verify-player-wishlist.mjs` checks); `typedVisible`.
- [ ] **Step 2: Run it to make sure it fails.**
- [ ] **Step 3: Keep mid-level hints** — add the two storage functions; load on mount instead of resetting `hintsUsed` to 0 (~:171); save on every hint (~:310).
- [ ] **Step 4: Rebuild the page on the kit** — status = level chips (locked levels disabled, `switchLevel`); pill `{found}/{total}`; card tag = category name, level name and description; board = found word chips and `data-yk-typed`; deck = `<OnScreenKeyboard theme="yk" showEnter={false} … />`; actions `Hint`, lime `Enter`. Messages through `say`. Level complete → ResultPanel: result line `{total} words, {h} hints`, stars `starsByHints(h)`, secondary `Next level: L{n+1}` when one exists. Reopening shows the last level's panel only when the whole day is complete; otherwise the unlocked level resumes. `markDone('wordpool', date)` when L1 is complete (daily only, not `/wordpool/category/…`). Remove the inline "How to play" card, `DailyResultsPanel` and the per-level completion card; the day-level star rule goes. Help from the old inline text; stars `No hints / 3`, `1–2 hints / 2`, `3 or more / 1`.
- [ ] **Step 5: Run the checks** (also `node scripts/test-wordpool-hints.mjs`).
- [ ] **Step 6: Old-data check (Review Focus 1)** — add: seed `yodoku_wordpool_daily_session` with two found words for today's L1 and no hints key → the page resumes with those two words, pill `2/{total}`, no console errors. Run verify; expected pass.
- [ ] **Step 7: Look at it** — vs artboard "Game screen: Word Pool".
- [ ] **Step 8: Commit** — include `src/utils/storage.ts`; message `App layout: Word Pool on the shared screen`.

---

### Task 8: 7 Letters on the game screen, with an end

**Files:** Modify `src/pages/SevenLettersPage.tsx`, `src/layouts/SevenLettersLayout.tsx`, `scripts/verify-app-layout.mjs`

**Interfaces:** Consumes the kit; `tierFor`, `tierCutoffs`, `wordsToNextTier`, `nextTier` (`sevenLettersLogic.ts`); `starsSeven`. The saved entry in `yodoku_seven_letters[date]` becomes `{ foundWords: string[]; done?: true }`.

- [ ] **Step 1: Add the `seven` group** — app `/seven/play`: no `input`; deck has 7 letter tiles with the gold one in the middle; tap two tiles → `[data-yk-typed]` shows two letters; Delete removes one; Shuffle changes the order of the six outer tiles and keeps the gold one in the middle; keydown letters type, Backspace deletes; Ctrl+`a` types nothing; `Done for today` → result panel tag `DONE`; `yodoku_done_v1[today]` includes `seven`; after closing the panel a new word can still be entered; `typedVisible`. web `/seven/play`: keydown letters + Enter submits.
- [ ] **Step 2: Run it to make sure it fails.**
- [ ] **Step 3: Rebuild the page on the kit** — status left = white `Done for today` button, pill `{score} pts`; card = rank card (tier label, progress bar to the next tier, the existing "words to next tier" line that `verify-player-wishlist.mjs` checks) and the line `Every word uses the gold letter`; board = `FOUND {n}` chips and `data-yk-typed`; deck = 7 letter tiles (gold centre `#e7b10a`); actions = Shuffle (icon), Delete (icon), lime `Enter` (flex 1). Remove the `<input>` and its `onKeyDown`; add a `window` keydown listener (`a–z`, Backspace, Enter). Messages (too short, missing gold letter, not in the list, already found) through `say`. The panel opens on `Done for today`, and once by itself when Mastermind is first reached during this visit; both set `done: true` (today's saved entry) and call `markDone('seven', date)` (not in practice). Panel: outcome `done`, title = tier label, result line `{tier} · {score} points · {n} words`, stars `starsSeven(tier)`, secondary = the existing practice round. Reopening a day with `done` shows the panel; closing it leaves the game playable (spec rule 4). Help: three steps (make words from the letters, every word uses the gold letter, a word using all seven scores a bonus); stars `Mastermind or Perfect / 3`, `Great or Amazing / 2`, `Good or Solid / 1`.
- [ ] **Step 4: Run the checks** (also `node scripts/test-seven-tiers.mjs`).
- [ ] **Step 5: Look at it** — vs artboard "Game screen: 7 Letters".
- [ ] **Step 6: Commit** — `App layout: 7 Letters on the shared screen, with Done for today`.

---

### Task 9: App tabs: Today, Past, tab bar

**Files:**
- Create: `src/components/app/AppTabBar.tsx`, `src/pages/app/TodayTab.tsx`, `src/pages/app/PastTab.tsx`
- Modify: `src/App.tsx` (index route and a new `past` route under `HomeLayout`, :171-178), `src/layouts/HomeLayout.tsx`, `scripts/verify-app-layout.mjs`

**Interfaces:** Consumes `GAME_ORDER`, `GAME_META`, `gamePath`, `loadDoneLog`, `doneIdsFor`, `nextUndone`, `useDoneIds`, `loadPlayLog`, `recordToday`, `currentStreak`, `getTodayDateStr`, `NextDailyCountdown`.

- [ ] **Step 1: Add the `tabs` group** — app `/`: `[data-yk-tabbar]` with 4 links `/`, `/past`, `/stats`, `/settings`; 7 game rows; seed `yodoku_done_v1[today] = ['lettermix','changebyone']` → text `2 of 7` and the `PLAY NEXT` link points to `/wordpool/play`; inside `/orderle/play` there is no tab bar. app `/past`: a month grid; seed `yodoku_play_log` with all 7 ids on the 1st of this month and 2 ids on the 2nd → the 1st has `data-gold`, the 2nd shows `2/7`; click the 2nd → day card lists 7 games and `Play the 5 you missed` links to `gamePath(<first missed>, <that date>)`. web `/`: no tab bar, the existing Home; web `/past` redirects to `/`.
- [ ] **Step 2: Run it to make sure it fails.**
- [ ] **Step 3: Build the tabs** — `AppTabBar` as in the drawings (white bar, 2.5 px ink top border, icon + label TODAY/PAST/STATS/MORE, active icon in a lime pill, bottom padding `env(safe-area-inset-bottom)`), shown by `HomeLayout` only when `isNativeApp()` and the path is `/`, `/past`, `/stats` or `/settings`. `App.tsx`: index element = `isNativeApp() ? <TodayTab /> : <Home />`; `past` element = `isNativeApp() ? <PastTab /> : <Navigate to="/" replace />` (both lazy like the other pages). `TodayTab` as artboard "Today tab": ink header (CSS Y sticker as in the drawing, `YODOKU`, streak chip `currentStreak(recordToday(), today)`), date line and `<NextDailyCountdown />`, the TODAY card (`{n} of 7` from `useDoneIds(today)`, 7-part bar, lime `PLAY NEXT {NAME}` → `gamePath(nextUndone(...))`, or `All 7 done` when null), then 7 rows (accent tile with initial, name, kind, check when done, `PLAY` on the next one, chevron otherwise). `PastTab` as artboard "Past tab": month header with previous/next buttons, Monday-first grid. A past day's count is `doneIdsFor(loadPlayLog(), loadDoneLog(), date).length` (7 → lime `data-gold`; 1–6 → white with `n/7`; 0 → dashed); today's cell is ink and uses today's done list only; future days are plain and not tappable. The earliest month is the one holding the latest of the seven games' existing start dates (the first day every game has a puzzle); earlier days are not tappable. The day card lists the seven games (done = filled tile, missed = dashed) linking `gamePath(id, date)`, with `Play the {k} you missed` → the first missed game.
- [ ] **Step 4: Run the checks.**
- [ ] **Step 5: Look at it** — `/` and `/past` vs artboards "Today tab" and "Past tab".
- [ ] **Step 6: Commit** — `App layout: bottom tabs with Today and Past`.

---

### Task 10: Whole-app check and phone build

**Files:** Modify `scripts/verify-player-wishlist.mjs` only where the new screen changed text on purpose.

- [ ] **Step 1: Run every check** — `npm test`, `npm run lint`, `npm run build`; serve on 4176 and run `node scripts/verify-app-layout.mjs http://127.0.0.1:4176`; serve on 4175 and run `node scripts/verify-player-wishlist.mjs http://127.0.0.1:4175`; serve on 4173 and run `node scripts/verify-native-shell.mjs http://127.0.0.1:4173`. Expected: all pass. Where a wishlist check fails only because text or structure moved on purpose, change the selector, never what it proves (explanation after a wrong answer, resume banner, hint reveals a letter position, tiers and "words to next tier", archive links, no overflow, no errors).
- [ ] **Step 2: Grep for leftovers** — `rg -n "<input|<textarea" src/pages/{LetterMix,ChangeByOne,WordPool,Orderle,Fermi,Quiz,SevenLetters}Page.tsx` → no output; `rg -n "bumpStreak" src/pages` → no output.
- [ ] **Step 3: Phone build** — `npx cap sync android`, revert the two line-ending-only gradle files, then in `android/` with `JAVA_HOME` set to Android Studio's `jbr` run `./gradlew assembleDebug`. Expected `BUILD SUCCESSFUL`.
- [ ] **Step 4: Emulator pictures** — cold-boot the emulator (`-no-snapshot-load`), install the debug build, and capture Today, Past, all seven games, a Win, a Not solved and a How to play panel. Compare each with its artboard and fix what differs. Test back: open a help sheet, press the emulator Back → the sheet closes and the game stays.
- [ ] **Step 5: Commit** — any fixes plus `scripts/verify-player-wishlist.mjs`; message `App layout: whole-app checks pass`. Report to the owner with the pictures and these known existing issues left alone: Change by One's load effect does not reload when the date changes inside the page; `cbo_hintsUsed` is not per day; 7 Letters past-day progress is not saved.
