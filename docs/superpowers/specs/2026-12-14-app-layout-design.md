# Yodoku app layout: bottom tabs, one game screen, pop-up panels

Date: 2026-12-14. Status: approved by the owner in chat (layout "A with D", the drawings, and the eight app-wide rules below).
Drawings: design canvas https://claude.ai/artifact/SdsJ59RBQotTi7UgFj47b2 (private to the owner). Every screen named here is an artboard there.

## Why

The Android app is a bundled copy of the website, and each of the seven games was built as its own little site: its own layout file (`src/layouts/*Layout.tsx`), colours, help box, end screen, share text and button positions. The owner's words: "like a couple of different designed apps, into one wrap". They want the phone app to feel like one mobile game, arranged differently from the browser version.

The owner picked, from four drawn options, **A with D**: a bar at the bottom with tabs (like NYT Games or Duolingo) plus pop-up panels (like the win screen in Royal Match). Success is that a player moves Today → game → win panel → next game without ever seeing a web page, and every game is laid out the same way.

## Goals

1. App-only bottom tab bar with four tabs: Today, Past, Stats, More.
2. One shared game screen used by all seven games (five parts, below).
3. Three pop-up panels shared by all games: Win, Not solved, How to play.
4. The eight app-wide rules below.

## Non-goals

- No new puzzles, no change to puzzle content or answers.
- No change to selling (Yodoku+), ads, prices or what is free. In the app the past library stays free as today (`isLockedDay` returns false in the app).
- The website's home page keeps its current look. The bottom tab bar is app-only.
- No new games and no change to how a game is won, except where a rule below says so (7 Letters gets Delete, Shuffle and "Done for today"; Quiz Master loses its own streak).

## Anti-goals (a failure even if it works)

- The phone's own keyboard opens anywhere in a game. The owner calls the on-screen keyboard "a major accomplishment" of the first build.
- A player loses their streak, statistics or today's progress after updating. All existing localStorage data must keep working.
- The website breaks or loses features (desktop players keep typing with their real keyboard).
- A screen is cut off or needs sideways scrolling on a 360 px wide phone.

## Constraints

- React 19, TypeScript, Vite 7, Tailwind 4, React Router 7; Capacitor 8 Android app `app.yodoku`; portrait only.
- App vs website is decided by `isNativeApp()`; `?native=1` imitates the app on localhost only.
- Look: ink `#141414`, paper `#f6f3ec`, lime `#d9f24b`, white cards with 2.5 px ink border and a hard 4 px ink shadow, Inter for text, JetBrains Mono for labels (both bundled). Game colours: Clear the String `#ff5a5f`, Change by One `#5bc9ff`, Word Pool `#7aa7ff`, ORDERLE `#39c96b`, FERMI `#ff6b35`, Quiz Master `#a78bfa`, 7 Letters `#e7b10a`.
- Every button at least 44 × 44 px. Letter keys may be narrower (about 32 px) but at least 44 px tall.
- Sound and vibration go through the existing `src/utils/sound.ts` and the haptics helper, so the Settings switches keep working.

## Approaches considered

1. **Shared game screen used by both website and app; tab bar and Today/Past tabs app-only.** One code path per game; the website's games get the same tidy layout inside the website's own header. *Chosen* (my call, stated to the owner): it is the only way to end the "seven apps" problem without keeping two layouts per game, and mobile-web players also stop seeing their phone keyboard.
2. Separate app-only copies of each game screen, website untouched. Rejected: two layouts per game forever, and the website keeps the keyboard problem.
3. Restyle each game with CSS only. Rejected: buttons, help, end screens and share stay different per game, which is the actual complaint.

## The design

### Bottom tab bar (app only)
White bar, 2.5 px ink top border, four tabs with icon and label (TODAY, PAST, STATS, MORE). The active tab's icon sits in a lime pill. Shown on the four tab screens only, never inside a game.

- **Today** (artboard "Today tab"): dark header with the Y sticker, YODOKU, streak chip; date and "New in hh:mm:ss"; a card with "TODAY · n of 7", a 7-part bar and a lime "PLAY NEXT <game>" button; then the seven games as rows (colour tile with initial, name, kind, and a check when done, PLAY on the next one, an arrow otherwise).
- **Past** (artboard "Past tab"): month calendar, Monday first; a day is lime when all 7 were played, white with "n/7" when some were, dashed when none, ink for today, plain for future days. Tapping a day shows that day's seven games and a "Play the n you missed" button, which opens those games for that date.
- **Stats** and **More**: the existing Statistics and Settings screens, shown with the tab bar.

### The shared game screen (artboards "Game screen: …")
Five parts, top to bottom:
1. **Top bar** (ink): Back (to Today), game name in its colour, "Game n of 7 · <kind>", a "?" help button, and a 7-part strip of today's progress (lime = done, game colour = this game, grey = not yet).
2. **Status row**: level buttons on the left when the game has levels (selected = ink with lime text), otherwise a one-line tip; on the right one pill with the game's count (tries left, moves, found, points, right answers).
3. **Question card**: white card with a coloured tag (category), the question or goal.
4. **The board**: the only part that differs per game (what you have typed, found words, tiles, guesses).
5. **Bottom deck** (white, fixed at the bottom in the app, part of the page on the website): everything you tap to answer (keyboard, number pad, letter tiles, answer buttons), then an action row with the helper on the left and the lime main button on the right (Guess, Enter, Submit, Next question). The helper slot shows only what the game has today: Hint in Clear the String, Change by One and Word Pool; Shuffle and Delete in 7 Letters; nothing in FERMI, ORDERLE and Quiz Master (no new hints are invented). ORDERLE has no deck at all: you swap tiles on the board and every swap is one try, checked at once. Quiz Master's existing question hint stays as a line in the question card.

Typing rule: the phone keyboard never opens. No `<input>` or `<textarea>` in a game screen; what you have typed is shown as text in the board. Physical keyboards keep working through a `keydown` listener.

Website: the same game screen is used, inside the website's existing game header (with "← Home" and its Menu: Calendar, About, Previous, Reset). In the app that header is not shown and the game screen's own top bar has Back. The website keeps its `AdSlot` under game results.

### Pop-up panels (artboards "Win panel", "Not solved panel", "How to play panel")
- **Win**: dimmed game behind, centred card with a tilted lime "SOLVED" tag, game name, a title, the result line ("Solved in 2 of 6 tries"), three stars (the middle one bigger), a streak row ("12 days in a row", "+1"), today's 7-part bar, a lime "Next game: <name> →" button, and Share and Today buttons.
- **Not solved**: same card with a white "OUT OF TRIES" tag (ORDERLE, FERMI) or "STUCK" (Clear the String, with a "Try again" button that resets the puzzle), the answer where the game has one, the best attempt, empty stars, "Streak safe: n days · Playing counts, winning is a bonus", then the same three buttons. Change by One, Word Pool and 7 Letters cannot be lost; Quiz Master always ends with the Win panel, tagged "DONE", with 0 to 3 stars.
- Games with levels (Clear the String, Change by One, Word Pool) add a white "Next level" button above Share and Today when a next level exists.
- Share opens the existing `ShareCardModal` with the shared share text (rule 8), so the sticker card stays.
- Opening a result panel records today's play (`recordToday()`), because finishing a game no longer always changes the page address.
- **How to play**: bottom sheet with the game name, three numbered steps (from the game's existing rules text), the star rule, "Got it, let's play", and "Open this again any time with the ? button."

## The eight app-wide rules (approved 2026-12-14)

1. **One streak.** Only the app streak from the play log exists. Quiz Master's own streak (`bumpStreak`/`getStreak`) is no longer shown or updated; its stored value is left in place, unused.
2. **Playing keeps the streak.** The streak and the Past calendar keep exactly today's meaning of "played" (from `getDailySummary()` and the play log `yodoku_play_log`), which counts some games as soon as they are started. This is not changed, so no player loses a streak.
3. **When a game counts as done** (for "n of 7", the Today check marks, "Play next" and the top-bar progress strip): finished, solved or not. Clear the String: Easy solved. Change by One: the 4-letter ladder solved. Word Pool: L1 solved. ORDERLE and FERMI: over (solved or out of tries). Quiz Master: all 10 answered. 7 Letters: "Done for today" pressed or the Mastermind rank reached. Other levels are extra and do not change "n of 7".
4. **7 Letters gets an end.** A "Done for today" button (in the status row) opens the Win panel with the rank reached. Words can still be added after that; the panel shows again when asked.
5. **Stars.** Every game gives 0 to 3 stars, shown in the Win panel, the How to play sheet and the share text. Games that already give stars keep their rule exactly:
   - Clear the String (existing): solved with 0 hints = 3, 1–2 hints = 2, 3 or more = 1; stuck = 0.
   - Change by One (existing, per ladder): moves ≤ best + 2 = 3, ≤ best + 4 = 2, more = 1.
   - Word Pool (existing, per level): 0 hints = 3, 1–2 hints = 2, 3 or more = 1.
   - ORDERLE (new): solved in the best possible number of swaps = 3, one swap more = 2, any other win = 1, not solved = 0.
   - FERMI (new, 6 guesses): solved in 1–2 guesses = 3, 3–4 = 2, 5–6 = 1, not solved = 0.
   - Quiz Master (new, 10 questions): 9–10 right = 3, 6–8 = 2, 3–5 = 1, 0–2 = 0.
   - 7 Letters (new, at "Done for today"): Mastermind or Perfect = 3, Great or Amazing = 2, Good or Solid = 1, below Good = 0.
6. **Same feedback everywhere.** Messages ("Not a word", "Too short", "Already found", "Not in the list") appear in one strip just above the bottom deck for 1.6 s. A wrong answer shakes the board (no shake when the phone asks for reduced motion), plays the `bad` sound and a light vibration; a right one plays `good`; the end plays `win`.
7. **Coming back.** Reopening a game finished today shows its Win or Not solved panel; closing the panel shows the finished board, read-only. Leaving an unfinished game keeps its progress for that day.
8. **One help panel, one share format, one look.** Every game opens How to play automatically the first time, then only from "?". The old per-game rules boxes and inline "How to play" text go. Share text for every game: first line `Yodoku · <GAME> · <d Mon yyyy>`, second line the stars as ★/☆ and the result line, third line `🔥 <n> days`, fourth line `yodoku.app`. A game's own colour is used only for its name, tag, progress segment and accents; buttons, cards and the lime main button are the same in every game.

## Left to the builder

Animations and their timing, exact panel titles per game ("Perfect order", "So close"), wording of hints, and how each game's existing rules text is cut into three steps.
