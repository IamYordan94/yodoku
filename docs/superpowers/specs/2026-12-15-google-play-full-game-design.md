# Yodoku Full: Google ads and one Google Play purchase in the Android app

Date: 2026-12-15. Status: draft for the owner's approval.

## Intent

The game must earn money. The owner's plan (2026-12-15): the website brings people in,
and the Android app on Google Play is the full game. Money in the app comes from Google's
own systems: AdMob for ads, and Google Play's payment system for one purchase that "buys
the whole game". There are no other in-app purchases. The price is low on purpose: more
players matter more than a high price, but it must still earn.

The owner agreed (2026-12-15):

- Today's 7 games stay free, with gentle ads.
- One purchase, **Yodoku Full**, about €2.99 once (a launch price of €1.99 is optional).
  It removes the ads and opens every past day.
- Stripe / Yodoku+ on the website stays paused (switched off, code kept).

## Goals

1. **Free player in the app.**
   - Plays today and the 7 days before it. This is the existing rule: `FREE_ARCHIVE_DAYS = 7`
     in `src/utils/plusCore.ts`.
   - Sees an ad now and then, only after finishing a game.
2. **Yodoku Full** is one non-consumable Google Play product, product id `yodoku_full`.
   - The owner sets the price in Play Console. A launch price is simply the product's normal
     price, raised later in Play Console (my call). There is no discount offer, so the app
     never has to show two prices.
   - The app never hard-codes a price. It shows the local price Google Play returns.
   - Buying it removes ads for good and opens every past day on that phone.
3. **Restore.**
   - On every start, the app asks Google Play what the player owns.
   - A reinstall or a new phone with the same Google account gets Full back without doing anything.
   - "Restore purchase" in the More tab does the same on request.
4. **Never lock out a buyer.** Full is remembered on the phone.
   - It is never removed because there is no internet or because Google Play did not answer.
   - Without a server, a refund looks exactly like a phone whose Play Store switched to another
     Google account. So Full is removed only after Google Play has answered successfully
     without `yodoku_full` on 3 different days in a row (my call). One good answer that
     includes it resets the count.
   - A player who switches back to the buying account gets it back on the next start or with
     "Restore purchase".
5. **Ask for ad consent where the law requires it.** Use Google's own consent form (UMP), shown
   at first start where needed (EEA, UK, Switzerland). If a player says no, Google serves
   non-personalised ads.

## Ad rules (my proposal; the owner can change the numbers)

- **Format.** Full-screen ads only ("interstitial"), never a banner. A banner sits on top of
  the web page and would cover the board or the bottom tab bar.
- **When it shows.** Only at the break after a finished game: the player taps "Next game",
  closes the win or not-solved panel, or goes back to Today from a finished game. "Next game"
  counts (my call): it is the natural pause between two games, which is where Google
  recommends full-screen ads. The ad shows first, then the next game opens.
  - Never at app start.
  - Never during play.
  - Never when the player opens a game from Today or Past.
  - Past days and practice rounds count like today's games. The limits below keep that gentle.
- **How often.**
  - Never after the first finished game of the day.
  - At most one ad every 3 minutes.
  - At most 4 ads a day.
- **When ads are off.** No ads at all for Full owners. If the ad does not load, nothing happens:
  the player is never made to wait.
- **During development.** Use Google's published test ad ids. The owner's real ids replace
  them only for store builds.

## Where Full is offered

- **Past tab.** Days older than 7 show a small lock. Opening one shows the existing lock
  panel (`components/ArchiveGate.tsx` / `PlusLocked.tsx`), with "Get Yodoku Full – <price>".
- **More tab.** A "Yodoku Full" row with what it gives, the price, buy, and "Restore purchase".
- **After an ad.** One quiet line: "No ads with Yodoku Full". No pop-ups that ask the player to buy.

## Non-goals

- No subscription, no other purchases, no coins, no hints for money.
- No account, no login, no server.
- No iPhone app.
- No change to how the website earns money. It keeps Monetag after a yes, and Yodoku+ stays
  switched off.
- Practice rounds stay free (my call: the owner agreed to "no ads + every past day", not more).
- No Capacitor 9 upgrade (released 2026-12-02). We stay on Capacitor 8.

## Anti-goals (a failure even if it "works")

- An ad during play or at start, or an ad that covers the game.
- A buyer seeing ads or locks again because they were offline.
- Asking the player to buy over and over.
- A price shown in the app that differs from what Google Play charges.
- Any ad or billing code running on the website.

## Constraints and facts (researched 2026-12-15)

| What | Choice | Why |
|------|--------|-----|
| Ads plugin | `@capacitor-community/admob@8` (8.5.1, 2026-11-28) | Capacitor 8 line (9.x needs Capacitor 9). Google Mobile Ads 25.4. Includes the UMP consent form. https://github.com/capacitor-community/admob |
| Payment plugin | `capacitor-plugin-cdv-purchase` 13.20.1 (2026-12-11) | Works with Capacitor 6–8. Play Billing Library 9.0.0. Acknowledges a non-consumable on the phone without a server. No outside account. Free. https://github.com/j3k0/cordova-plugin-purchase |
| Play Billing Library | 9.0.0 | Google Play requires version 8 or newer for updates until 2027-08-31. https://developer.android.com/google/play/billing/deprecation-faq |
| Android minimum | minSdk 24 (today) | The payment plugin needs 23 or newer. |
| Ads policy | No unexpected full-screen ads | https://support.google.com/googleplay/android-developer/answer/9857753 |

More constraints:

- **Native only.** All ad and payment code runs only in the Android app (`isNativeApp()`). It is
  loaded lazily so the website bundle does not grow. The website must behave exactly as today:
  same locks (none), same ads.
- **Website lock rule unchanged.** In `plusCore.ts`, `isLockedDay` gains the app rule: in the
  app, a day is locked when it is older than 7 days and the phone has no Full. The website
  keeps `paid=false`, so nothing locks there.
- **Testing purchases.** Real purchase tests need the real app id `app.yodoku`, installed from a
  Google Play testing track, with the owner's account listed as a licence tester. The
  "Yodoku test" build (`app.yodoku.test`) can show test ads but cannot buy.
- **app-ads.txt.** AdMob wants `https://www.yodoku.app/app-ads.txt` with the owner's
  publisher id. Yodoku.app must be the developer website in the Play listing. AdMob reviews a
  new app (usually 2–3 days) before serving ads fully.
- **Privacy.**
  - The privacy page and the Play Data safety form must say that the app now shares the
    advertising ID with Google for ads.
  - The Play Console App content section must say "Contains ads: yes".
  - Today the privacy page says the app collects nothing. That text must change in the same
    release.

## Approaches considered

**Payment system**

- **A. cdv-purchase (chosen).** Free, no outside account, mature (since 2013), and it
  acknowledges a purchase on the phone. Weakness: without a server, a very determined
  cheater could fake ownership on a rooted phone. That is acceptable at €2.99.
- **B. RevenueCat.** Needs an account. Purchases pass through their service, which costs 1%
  above $2.5K a month. Better only if one purchase must later cover web, Android and iPhone
  together. Not needed now.
- **C. Capgo native-purchases.** Fine, but its Capacitor 8 line is only maintained "on demand".

**Ad format**

- **Full-screen ad after a finished game (chosen).** The game stays clean.
- **Banner.** It covers the page or squeezes the tab bar.
- **Rewarded ads.** There is nothing to reward without inventing hints for sale.

**What Full opens**

- **Reuse the existing 7-day rule (chosen).** It is already built and tested for the website.

## Steps only the owner can do (Claude never creates accounts or handles money settings)

1. **Play Console.**
   - Set up a payments profile.
   - Create the in-app product `yodoku_full` with its price.
   - Add the owner's own Google account as a licence tester.
2. **AdMob.**
   - Create an account and add the app.
   - Create one interstitial ad unit.
   - Set up the GDPR message under Privacy & messaging.
   - Give Claude three public ids: the app id, the ad unit id and the publisher id. None of them is a secret.
3. **Play Console, App content.**
   - Contains ads: yes.
   - Data safety: Device or other IDs, shared for advertising.
   - Target audience: not aimed at children.
4. **Approve each upload to Google Play.**

## Order

1. Version 4 (new layout, no money code) goes to closed testing now, so the 14-day tester clock starts.
2. Version 5 is built with test ad ids and the purchase:
   - test ads on "Yodoku test";
   - then an upload to the internal testing track for a real test purchase with a licence tester.
3. Real ad ids, privacy page and Data safety are updated, then the release.

## Left to the builder

- File layout of the new code.
- The exact wording of buttons and the lock panel, kept in the app's plain style.
- How the "finished game" moment is detected. Reuse the shared result panel in `components/game/`.
- Test design. Pure rules (ad timing, lock, ownership answers) get unit tests in `npm test`. The
  screen behaviour goes in `scripts/verify-app-layout.mjs`, with the plugins faked in the browser.
