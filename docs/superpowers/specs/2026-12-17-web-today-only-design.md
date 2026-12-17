# Website: today only, the rest in the app (2026-12-17)

## Why
The owner decided (2026-12-17) that the website stops selling anything (Stripe / Yodoku+ is removed)
and becomes the way into the Android app, where the full game lives and Yodoku Full (Google Play,
EUR 2.99) opens every past day. Chosen option: "Today on web only" (option A of three; B = 3 of 7
games on the web, C = today + last 7 days). The owner wants it live as soon as possible.

## What changes
- Website rule: only today's puzzle of each game opens. Every earlier day is locked.
  Android app rule unchanged: today + 7 days free, Yodoku Full opens everything.
- Website lock card (in front of a board) and lock sheet (tap on a locked calendar day) say that past
  days are in the Yodoku app. Badge on the web: "LOCKED APP"-style chip ("🔒 APP").
- One switch, `APP_ON_PLAY` in `src/utils/appLink.ts`, false until the app is public on Google Play:
  - false: "Coming soon to Google Play" (no link; the store page shows "not found" to non-testers).
  - true: a "Get it on Google Play" button, plus a small card after each finished game on the web.
- Home page (web only): one small band about the app.
- Calendar texts that promise "play any puzzle from the last few weeks" become platform-aware.
- Yodoku+ removed: /plus page (now redirects home), pass check (`api/pass.js`), pass storage, its
  tests, the price, the Stripe text on the privacy and terms pages (it was hidden behind the switch).
- Website icon: `public/images/yodoku-logo.png` becomes the new app icon, drawn by
  `scripts/make-app-art.mjs` like the Android icons.

## Calls I made (owner can change)
- Past days stay visible in the calendars, locked, as a teaser, rather than hidden.
- The after-game card waits for the switch: a "coming soon" card after every game would be noise.
- The ad guard's old `yodoku_plus_local` check stays: harmless (nobody can get that key any more) and
  removing it would mean rewriting two ad-guard tests for no visible change.
- No "join the test" link on the website for now (the tester group is shared with another app).

## Not changed
App behaviour, ads, the newsletter switch, the puzzle calendar.
