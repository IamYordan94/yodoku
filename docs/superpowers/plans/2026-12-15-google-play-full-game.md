# Yodoku Full (Google ads + one Google Play purchase) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Android version 5 shows gentle full-screen Google ads after finished games. It sells one Google Play purchase, "Yodoku Full", which removes the ads and opens every day older than 7 days.

**Architecture:**
- The rules are pure TypeScript modules with storage and clock handed in, tested by node scripts in `npm test`. That covers who owns Full, which days lock, and when an ad may show.
- Two thin adapters wrap the plugins:
  - the store adapter wraps `capacitor-plugin-cdv-purchase`;
  - the ads adapter wraps `@capacitor-community/admob`.
- Both adapters load only in the native app, through dynamic `import()`.
- In the screen checks, both adapters switch to fakes that the check injects through `window.CapacitorCustomPlatform.plugins`.
- The UI reuses the existing lock surfaces (`ArchiveGate`, `PlusLocked`) and the More screen (`/settings`).

**Tech Stack:** Capacitor 8, React 19, TypeScript, Vite 7. Node test scripts import `.ts` directly, as `scripts/test-plus.mjs` already does. Screen checks run in headless Chrome over CDP (`scripts/verify-app-layout.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-15-google-play-full-game-design.md`. Approved by the owner on 2026-12-15 ("Yes, build v5").

## Global Constraints

**Versions and ids**
- Capacitor stays on 8.
- Pin `@capacitor-community/admob` to exactly `8.5.1`.
- Pin `capacitor-plugin-cdv-purchase` to exactly `13.20.1`.
- Product id `yodoku_full`. It is a one-time (non-consumable) purchase.
- `FREE_ARCHIVE_DAYS = 7` (`src/utils/plusCore.ts`) stays the free window: today plus the 7 days before it.
- Google test ids, used whenever no real id is set, and always in debug builds:
  - app id `ca-app-pub-3940256099942544~3347511713`;
  - interstitial `ca-app-pub-3940256099942544/1033173712`.
- Version 5: `versionCode 5`, `versionName "1.4"`.

**Ad rules**
- Full-screen (interstitial) ads only. No banners.
- An ad shows only at the break after a finished game: the "Next game" tap, or closing the result panel. That is at most one break per result panel.
- Never at app start, during play, or when a game is opened from Today or Past.
- The first break of the day never shows an ad.
- At least `180_000` ms between two ads. At most `4` ads per local day.
- No ads for Full owners.
- A break never waits for an ad to load. If no ad is ready, the player moves on at once.

**Full ownership**
- Full is remembered on the phone.
- An "unknown" answer (offline, store not ready, error) never changes it.
- Full is removed only after the store has answered "not owned" on `3` different local days, with no "owned" answer between them. One "owned" answer resets the count.

**Prices**
- The app never hard-codes a price. It shows the store's localized price string.
- When there is no price, the button reads "Get Yodoku Full" with no amount.

**What stays the same**
- The website behaves exactly as today: nothing locks there (Yodoku+ selling stays off), and Monetag still loads only after a yes.
- No ad or billing code is in the website's main script. Both plugins are only reachable through `import()` inside native-only code.
- Every existing check still passes:
  - `npm test`;
  - `npm run build`;
  - `scripts/verify-app-layout.mjs` (both the app and the web pass);
  - `scripts/verify-native-shell.mjs`.

**Words and look**
- Plain words, the app's existing look (`yk-` classes, ink borders, lime buttons).
- Product name "Yodoku Full".

**Git**
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- `git add` with explicit paths only.
- Never add these:
  - `YODOKU-ONE-YEAR-PLAN.md`
  - `docs/AUDIT-2026-12-12.md`
  - `docs/PRE-PRODUCTION-FIXES-2026-12-12.md`
  - `docs/review/`, `docs/reviews/`
  - `.hermes.md`, `.superpowers/`
  - `android/keystore.properties`
  - `android/app/build`
- After `npx cap sync android`, run `git checkout -- android/app/capacitor.build.gradle android/capacitor.settings.gradle` when their diff is line endings only. Plugin installs do change those files for real: keep real changes.

## Review Focus

1. **Offline or store not ready at start.**
   - A buyer keeps Full.
   - A non-buyer keeps today + 7 days.
   - Nothing hangs or crashes.
   - Test: Task 2, `offline start keeps Full`.
2. **The product does not exist yet** (the owner has not created it in Play Console).
   - The price is null.
   - Buy returns `unavailable`.
   - The offer says "Not available right now. Try again later."
   - Test: Task 2 `missing product` and Task 5 screen check.
3. **The purchase is cancelled or pending** (some payment methods confirm later).
   - Cancelled: no Full, no message.
   - Pending: "Waiting for Google Play to confirm your payment."
   - A later start that answers "owned" turns Full on.
   - Test: Task 2.
4. **The ad is not loaded, or the ads plugin fails.**
   - "Next game" navigates at once.
   - Test: Task 4 `break without a ready ad`.
5. **Midnight between two breaks.**
   - The daily counts reset on the new local day, so the first break of the new day shows no ad.
   - Test: Task 3 `new day resets`.

---

### Task 1: Full ownership rules and the app lock

**Files:**
- Create: `src/utils/fullCore.ts`
- Modify: `src/utils/plusCore.ts` (`LockSignals`, `isLockedDay`)
- Modify: `src/utils/monetization.ts` (`showsPlusHint` passes `full`)
- Create: `scripts/test-full.mjs`
- Modify: `scripts/test-plus.mjs`. Its native assertions change: the app now locks for non-owners.
- Modify: `package.json`, so the `test` script also runs `node scripts/test-full.mjs`.

**Interfaces:**
- Produces, in `fullCore.ts`:
  - `FULL_KEY = 'yodoku_full'`: `'1'` means the phone has Full.
  - `FULL_MISSES_KEY = 'yodoku_full_misses'`: a JSON array of distinct `YYYY-MM-DD` days.
  - `FULL_PRODUCT_ID = 'yodoku_full'`.
  - `FULL_MISS_DAYS = 3`.
  - `FULL_CHANGE_EVENT = 'yodoku-full-change'`.
  - `type OwnAnswer = 'owned' | 'notOwned' | 'unknown'`.
  - `interface KeyStore { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }`.
  - `hasFull(storage: KeyStore): boolean`.
  - `applyOwnAnswer(storage: KeyStore, answer: OwnAnswer, today: string): { full: boolean; changed: boolean }`.
- Produces, in `plusCore.ts`:
  - `LockSignals` gains `full: boolean`.
  - `isLockedDay` rule:
    - on the web, unchanged;
    - in the app, a day is locked when `!s.full && daysBetween(date, today) > FREE_ARCHIVE_DAYS`.

- [ ] **Step 1: Write the failing tests in `scripts/test-full.mjs`.** Use the same `assert`/`eq` helpers and the in-memory storage style as `test-plus.mjs`. Cases:
  - **fresh phone:** `hasFull` is false.
  - **owned:** returns `{full:true, changed:true}`; a second `owned` returns `changed:false`.
  - **unknown:** never changes `FULL_KEY` or the misses, whatever the state.
  - **notOwned on a phone without Full:** stays false and keeps no misses.
  - **refund, 3 days:** after `owned`, `notOwned` on `2026-12-15`, `2026-12-15` (the same day again), and `2026-12-16`, `hasFull` is still true.
    A further `notOwned` on `2026-12-18` makes it false, and the misses are cleared.
  - **owned resets:** `notOwned` ×2 days, then `owned`, then `notOwned` ×2 new days: still true.
  - **broken storage:** `FULL_MISSES_KEY` holds `"x"`: treated as no misses, no throw.
  - **lock in the app:**
    - `isLockedDay('2026-12-07','2026-12-15',{paid:false,native:true,plus:false,full:false})` → true (8 days);
    - with `'2026-12-08'` → false (7 days);
    - with `full:true` → false.
  - **lock on the web unchanged:** `{paid:false,native:false,plus:false,full:true}` and an old day → false; `paid:true, plus:false, native:false` and an old day → true.
- [ ] **Step 2:** Run `node scripts/test-full.mjs`. It should FAIL because `fullCore.ts` does not exist.
- [ ] **Step 3: Implement `fullCore.ts`.**
  - Every storage read is wrapped so that bad JSON counts as empty.
  - `applyOwnAnswer` adds `today` to the misses only when the phone has Full and the answer is `notOwned`. It removes Full when the misses reach `FULL_MISS_DAYS` distinct days.
- [ ] **Step 4: Update `isLockedDay`, `LockSignals` and `showsPlusHint`.**
  - `showsPlusHint` passes `full: hasFull(window.localStorage)`, guarded with try/catch → false.
  - Update `test-plus.mjs` where it asserts the app is never locked, and fix the comment headers ("The Android app is never locked") in `plusCore.ts` and `monetization.ts`.
- [ ] **Step 5:** Run `node scripts/test-full.mjs && node scripts/test-plus.mjs && npm test`. Expected: ALL CHECKS PASSED in each.
- [ ] **Step 6:** Commit with the message "Yodoku Full: ownership rules and the app lock".

### Task 2: The store adapter and the Full service

**Files:**
- Modify: `package.json` and the lock file: `npm install capacitor-plugin-cdv-purchase@13.20.1 --save-exact`.
- Create: `src/utils/full/store.ts` (the port, the real adapter and the fake selection).
- Create: `src/utils/full/fullService.ts`.
- Create: `src/utils/full/useFull.ts`.
- Modify: `src/components/NativeShell.tsx`, to call `startFull()` once on mount.
- Test: `scripts/test-full.mjs`, which gains service cases with a hand-written fake port.

**Interfaces:**
- Consumes: Task 1's `fullCore` exports.
- Produces, in `store.ts`:
  - `type BuyResult = 'bought' | 'pending' | 'cancelled' | 'unavailable' | 'failed'`.
  - `interface StorePort { init(productId: string): Promise<boolean>; price(productId: string): string | null; owned(productId: string): Promise<OwnAnswer>; buy(productId: string): Promise<BuyResult> }`.
  - `loadStorePort(): Promise<StorePort | null>`. It returns:
    - `null` on the website;
    - the fake when `window.CapacitorCustomPlatform?.plugins?.YkStoreFake` exists;
    - otherwise the real adapter, which dynamically imports `capacitor-plugin-cdv-purchase`.
- Produces, in `fullService.ts`:
  - `createFullService(deps: { port: StorePort | null; storage: KeyStore; today: () => string; emit: () => void })`, which returns `{ start(): Promise<void>; buy(): Promise<BuyResult>; restore(): Promise<OwnAnswer>; price(): string | null }`.
  - Module-level `startFull()`, `buyFull()`, `restoreFull()`, `getFullPrice()`. These are bound to the real port, `localStorage`, `getTodayDateStr` and `window.dispatchEvent(new Event(FULL_CHANGE_EVENT))`.
- Produces, in `useFull.ts`:
  - `useFullActive(): boolean` and `useFullPrice(): string | null`.
  - Both use `useSyncExternalStore` on `FULL_CHANGE_EVENT` plus `storage`.
  - Both are always false/null on the website.

**Real adapter notes:**
- Register `yodoku_full` as a non-consumable on the Google Play platform.
- `owned` is `'owned'` when the store reports it owned after a successful refresh, `'notOwned'` when a refresh succeeded without it, and `'unknown'` on any error or timeout. The timeout is 8 s.
- A purchase is finished (acknowledged) on the phone through the plugin's `finish()`. That is mandatory: Google refunds an unacknowledged purchase after 3 days.
- `price` is the plugin's localized price string, or null.

- [ ] **Step 1: Write the failing service tests.**
  - **offline start keeps Full:** the port's `init` rejects, and storage already has Full. Then `start()` resolves, Full stays, and `emit` is not called for a change.
  - **missing product:** `init` resolves true and `price` returns null. Then `buy()` returns `'unavailable'` without calling `port.buy`.
  - **bought:** `buy` returns `'bought'`. Then Full is on and `emit` is called.
  - **pending:** `buy` returns `'pending'`. Full stays off. A later `start()` where `owned` gives `'owned'` turns it on.
  - **cancelled:** Full stays off.
  - **restore:** `owned` returns `'notOwned'` on a phone without Full, so `restore()` returns `'notOwned'` and Full stays off.
  - **website:** `port: null`, so `start()` resolves and `buy()` returns `'unavailable'`.
- [ ] **Step 2:** Run `node scripts/test-full.mjs`. It should FAIL because `fullService.ts` does not exist.
- [ ] **Step 3: Implement `store.ts`, `fullService.ts` and `useFull.ts`, and install the plugin.**
  - `start()` is safe to call twice: the second call returns the first call's promise.
  - It applies the `owned` answer through `applyOwnAnswer` and emits when the result changed or when a price first arrived.
- [ ] **Step 4: Wire `NativeShell.tsx`** so it calls `void startFull()` once, inside the existing native-only effect.
- [ ] **Step 5:** Run these:
  - `node scripts/test-full.mjs && npm test && npm run build`;
  - `grep -l "cdv-purchase\|CdvPurchase" dist/assets/index-*.js`. It must print nothing: the plugin lives only in a lazy chunk.
- [ ] **Step 6:** Run `npx cap sync android`, then:
  - `cd android && sh ./gradlew --console=plain assembleDebug`, with `JAVA_HOME`/`ANDROID_HOME` as in `scripts/build-android.sh`. Expected: BUILD SUCCESSFUL.
  - Before running gradle, make sure no Android emulator is running (16 GB RAM).
- [ ] **Step 7:** Commit with the message "Yodoku Full: Google Play store adapter and purchase service".

### Task 3: Ad timing rules

**Files:**
- Create: `src/utils/adRules.ts`
- Test: `scripts/test-full.mjs` (a new section)

**Interfaces:**
- Produces:
  - `AD_LOG_KEY = 'yodoku_ad_log'`, `AD_MIN_GAP_MS = 180_000`, `AD_MAX_PER_DAY = 4`.
  - `interface AdLog { day: string; breaks: number; shown: number; lastShownAt: number }`.
  - `readAdLog(storage: KeyStore): AdLog | null`. Bad JSON → null.
  - `noteBreak(log: AdLog | null, today: string): AdLog`. On a new day it starts from `{day: today, breaks: 0, shown: 0, lastShownAt: 0}`; then it adds 1 to `breaks`.
  - `mayShowAd(log: AdLog, now: number, full: boolean): boolean`. False when:
    - `full` is true;
    - `log.breaks < 2`;
    - `log.shown >= AD_MAX_PER_DAY`;
    - `0 <= now - log.lastShownAt < AD_MIN_GAP_MS`.

    A clock that moved backwards (`now < lastShownAt`) does not block.
  - `noteShown(log: AdLog, now: number): AdLog`.
  - `writeAdLog(storage: KeyStore, log: AdLog): void`.

- [ ] **Step 1: Write the failing tests.**
  - **first break of the day:** `mayShowAd(noteBreak(null,'2026-12-15'), T, false)` → false.
  - **second break:** → true.
  - **gap:** shown at T, so T+179_999 → false and T+180_000 → true.
  - **max 4:** after 4 `noteShown`, false even hours later.
  - **full:** always false.
  - **new day resets:** a log of `2026-12-15` with `shown: 4`; `noteBreak(log,'2026-12-16')` has `breaks: 1, shown: 0`, so `mayShowAd` → false.
  - **clock back:** `lastShownAt = T+10_000`, `now = T` → not blocked by the gap.
  - **bad storage:** `readAdLog` of `"{"` → null.
- [ ] **Step 2:** Run it. It should FAIL because the module is missing.
- [ ] **Step 3:** Implement `adRules.ts`.
- [ ] **Step 4:** Run `node scripts/test-full.mjs && npm test`. Expected: ALL CHECKS PASSED.
- [ ] **Step 5:** Commit with the message "Ads: timing rules (first break free, 3-minute gap, 4 a day)".

### Task 4: AdMob adapter, consent, and the ad at the break

**Files:**
- Modify: `package.json` and the lock file: `npm install @capacitor-community/admob@8.5.1 --save-exact`.
- Create: `src/utils/full/ads.ts` (the port, the real adapter, the fake selection, the ad ids).
- Create: `src/utils/full/adsService.ts`.
- Modify: `src/components/NativeShell.tsx` (calls `startAds()` once).
- Modify: `src/components/game/ResultPanel.tsx`. "Next game" and closing both go through `adAtBreak()`; there is one break per panel.
- Modify: `android/app/src/main/AndroidManifest.xml`. Add the AdMob `com.google.android.gms.ads.APPLICATION_ID` meta-data as `${admobAppId}`.
- Modify: `android/app/build.gradle`. Add `manifestPlaceholders = [admobAppId: (project.findProperty('ADMOB_APP_ID') ?: '<test app id>')]`, and debug always uses the test app id.
- Test: `scripts/verify-app-layout.mjs`. Add the new group `money` (runs with `ONLY=money`, and in the full app pass).

**Interfaces:**
- Consumes:
  - Task 3: `readAdLog`, `noteBreak`, `mayShowAd`, `noteShown`, `writeAdLog`.
  - Task 1: `hasFull`. Task 2: `useFullActive`.
- Produces, in `ads.ts`:
  - `TEST_INTERSTITIAL_ID`.
  - `INTERSTITIAL_ID = import.meta.env.VITE_ADMOB_INTERSTITIAL_ID || TEST_INTERSTITIAL_ID`.
  - `interface AdsPort { init(): Promise<void>; consent(): Promise<void>; prepare(adId: string): Promise<boolean>; show(): Promise<boolean> }`.
  - `loadAdsPort(): Promise<AdsPort | null>`. It returns:
    - `null` on the website;
    - the fake when `window.CapacitorCustomPlatform?.plugins?.YkAdsFake` exists;
    - otherwise it dynamically imports the plugin.
- Produces, in `adsService.ts`:
  - `startAds(): Promise<void>`. It does nothing for Full owners. Otherwise it runs `init`, then `consent`, then `prepare`. Every step is wrapped, so a failure never throws.
  - `adAtBreak(): Promise<boolean>`:
    - It notes the break.
    - When `mayShowAd` holds and an ad is prepared, it calls `show()` and waits for it to close. Then it notes that an ad was shown and prepares the next one.
    - It returns whether an ad was shown.
    - It never waits for loading.
  - After a shown ad, a `Toast` says "No ads with Yodoku Full". Tapping it opens `/settings#full`. It shows at most once per app session.

**Real adapter notes:**
- Consent: use the plugin's UMP calls. Request the consent info; when the form is required and available, show it.
- `prepare` loads one interstitial with `INTERSTITIAL_ID`.
- `show` resolves when the ad is dismissed, or after a failure to show.

- [ ] **Step 1: Write the failing screen checks** in the new `money` group in `verify-app-layout.mjs`. The app bridge is extended with a `YkAdsFake` that records calls, `prepare` → true, and `show` → true after 50 ms. Seed a finished ORDERLE today, the way the existing seeding helpers do. Checks:
  - **first break free:** open the result panel of a finished game and tap "Next game". There is no `show` call, and the next game opens.
  - **second break shows:** finish a second game the same way and tap "Next game". There is 1 `show` call, then the next game opens, then the toast "No ads with Yodoku Full" appears.
  - **gap:** a third break right away → no new `show`.
  - **break without a ready ad:** the fake's `prepare` → false. "Next game" opens the next game within 1 s, with no `show`.
  - **Full owner:** set `yodoku_full = '1'`. There are no `init`/`show` calls.
  - **web:** the web pass never calls the fake and the page has no AdMob script.
- [ ] **Step 2:** Build and serve, then run the checks.
  - `npm run build`, then `node scripts/serve-dist.mjs 4176` in the background.
  - `ONLY=money node scripts/verify-app-layout.mjs`.
  - It should FAIL because `adAtBreak` is not wired.
- [ ] **Step 3: Implement `ads.ts`, `adsService.ts` and the ResultPanel wiring; install the plugin; add the manifest meta-data and the gradle placeholder.**
  - "Next game" stays a link for the website.
  - In the app, its click handler prevents default, awaits `adAtBreak()`, then navigates to the same path.
- [ ] **Step 4:** Run these. Expected: ALL CHECKS PASSED, an empty grep, and BUILD SUCCESSFUL.
  - `npm test && npm run build`;
  - `ONLY=money` and then the full `node scripts/verify-app-layout.mjs`;
  - `grep -l "AdMob" dist/assets/index-*.js` (must print nothing);
  - `npx cap sync android` and `assembleDebug`.
- [ ] **Step 5:** Install the debug APK on the emulator, or skip this when none is available and say so. Open the app, finish two games, and check that a Google test ad appears and closes. Never run gradle and the emulator at the same time.
- [ ] **Step 6:** Commit with the message "Ads: Google AdMob full-screen ad at the break after a finished game, with consent".

### Task 5: Yodoku Full on screen (locks, More, buying)

**Files:**
- Create: `src/components/FullOffer.tsx`. This one shared block holds the line on what it gives, the price button, "Restore purchase", and the result messages.
- Modify: `src/components/ArchiveGate.tsx`. In the app, show a Full lock card built on `FullOffer`, with "Play today's puzzle" kept. The web is unchanged.
- Modify: `src/components/PlusLocked.tsx`.
  - In the app, `LockBadge` reads `🔒 FULL`.
  - In the app, `PlusSheet` shows `FullOffer` instead of the `/plus` link.
  - The web is unchanged.
- Modify: `src/pages/app/PastTab.tsx`. In `DayCard`, each game of a locked day shows the mono label `Locked` instead of Done/Missed. The bottom button reads "Open with Yodoku Full" and scrolls to or opens the offer.
- Modify: `src/pages/Settings.tsx`. A first group "Yodoku Full" with `id="full"`, only in the app:
  - when owned: "Yodoku Full is on: no ads, every past day open." plus "Restore purchase";
  - otherwise: `FullOffer`.
- Test: `scripts/verify-app-layout.mjs`, group `money`, with a `YkStoreFake` added to the bridge.

**Interfaces:**
- Consumes:
  - Task 2: `buyFull`, `restoreFull`, `useFullActive`, `useFullPrice`, `BuyResult`.
  - Task 1: `showsPlusHint`.
- Produces: `FullOffer({ compact?: boolean })`.

**Copy (exact):**
- Lock title: "This day is in Yodoku Full".
- Body: "Today and the last 7 days are free. Yodoku Full opens every past day of all seven games and removes the ads. One payment, no subscription."
- Button: "Get Yodoku Full – {price}" when a price exists, otherwise "Get Yodoku Full".
- "Restore purchase".
- Pending: "Waiting for Google Play to confirm your payment."
- Unavailable or failed: "Not available right now. Try again later."
- Bought: "Thank you! Yodoku Full is on."
- Restore without a purchase: "No Yodoku Full purchase found on this Google account."

- [ ] **Step 1: Write the failing `money` screen checks.** The fake store has a price of `€2.99` and buy → `'bought'`.
  - **lock:** in the app, open the ORDERLE puzzle of today−10 days. The lock card shows with "Get Yodoku Full – €2.99".
  - **free window:** today−7 opens the board.
  - **buy:** tap the button. The board appears without a reload, and `localStorage.yodoku_full === '1'`.
  - **Past:** the day card of today−10 shows `Locked` before buying and Done/Missed after.
  - **More:**
    - `/settings` shows the Full group with the price;
    - after buying it shows "Yodoku Full is on";
    - "Restore purchase" with the fake answering `'notOwned'` shows the no-purchase line, and Full stays on (only one miss).
  - **missing product:** the fake price is null and buy → `'unavailable'`. The button reads "Get Yodoku Full", and tapping it shows "Not available right now. Try again later."
  - **pending:** buy → `'pending'`. The pending line shows and the board stays locked.
  - **web:** the same old day on the web pass is NOT locked, and no "Yodoku Full" text appears anywhere.
- [ ] **Step 2:** Run `ONLY=money node scripts/verify-app-layout.mjs`. It should FAIL.
- [ ] **Step 3:** Implement the components and the changes.
- [ ] **Step 4:** Run these. Expected: ALL CHECKS PASSED in each.
  - `npm test && npm run build`;
  - the full `node scripts/verify-app-layout.mjs`;
  - `node scripts/verify-native-shell.mjs http://127.0.0.1:4176`.
- [ ] **Step 5:** Commit with the message "Yodoku Full: offer on locked days, in Past and in More".

### Task 6: Privacy page and version 5

**Files:**
- Modify: the privacy page `src/pages/Privacy.tsx`. Its app section must say all of the following:
  - The app shows ads from Google AdMob.
  - Google may use the phone's advertising ID and an IP address to show ads, personalised only with the player's consent.
  - Purchases are handled by Google Play.
  - Yodoku itself still collects nothing and has no accounts.
  - Link Google's privacy policy https://policies.google.com/privacy and the "how Google uses information from sites or apps" page https://policies.google.com/technologies/partner-sites.
- Modify: `android/app/build.gradle`: `versionCode 5`, `versionName "1.4"`.
- Modify: `docs/LAUNCH-CHECKLIST.md` section 5c. Update the Data safety answers: Device or other IDs (advertising ID), collected and shared, purpose Advertising or marketing; "Contains ads: yes".

- [ ] **Step 1:** Make the changes.
- [ ] **Step 2:** Run these:
  - `npm test`;
  - `npm run build`;
  - the full `verify-app-layout.mjs`;
  - `bash scripts/build-android.sh`. Its last line must be "ALL CHECKS PASSED" and it must report "version 1.4 (number 5)".
- [ ] **Step 3:** Commit with the message "Version 5: privacy page for Google ads and purchases".
