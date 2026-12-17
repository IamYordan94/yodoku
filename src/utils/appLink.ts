// appLink.ts — the website's way into the Android app.
//
// THE SWITCH: set APP_ON_PLAY to true on the day Yodoku is public on Google Play.
//   false: the website says "Coming soon to Google Play" and links nowhere (until
//          then the store page shows "not found" to everyone who is not a tester).
//   true:  "Get it on Google Play" buttons, and a small card after each game.
// Nothing else needs to change. Decided 2026-12-17 (docs/superpowers/specs/2026-12-17-web-today-only-design.md).

export { PLAY_STORE_URL } from './appSupply';

export const APP_ON_PLAY = false;
