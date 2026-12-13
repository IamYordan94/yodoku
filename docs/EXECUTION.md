# Yodoku — Execution Tracker

**Build branch for Yodoku+: `yodoku-plus`** (merge to main = deploy; branch pushes do not deploy).
Updated: 2026-10-03 (evening — Yodoku+ build in progress)

## Yodoku+ since 2026-12-13: one payment through Stripe (built, SWITCHED OFF)

The first Yodoku+ (monthly/yearly, Lemon Squeezy + Supabase login) can no longer work: the Supabase
project was deleted and Lemon Squeezy takes no new shops since 2026-11-16 and stops all payments on
2027-03-31. That code was removed. What replaced it (approved by Yordan on 2026-12-13):

- **The offer:** one payment (shown as €9.99, an example; the real amount is the one set in Stripe),
  no subscription, no login. It opens every puzzle older than 7 days in all seven games and removes
  the ads on the website. Today and the 7 days before it stay free.
- **How it works:** the buyer pays on Stripe's page ("Managed Payments": Stripe/Link is the seller and
  handles VAT and receipts). Stripe sends them back to `/plus?pass=<id of the payment>`. `api/pass.js`
  asks Stripe whether that pass is paid; the browser remembers it and asks again every 3 days, so a
  refund ends it. The buyer's personal link `/plus#pass=<id>` opens Yodoku+ on their other devices.
  There is no database: Stripe is the record.
- **Files:** rules `src/utils/plusCore.ts`, switch `src/utils/monetization.ts`, browser `src/utils/plusPass.ts`,
  server `api/pass.js` + `lib/passCheck.js`, lock in front of the boards `src/components/ArchiveGate.tsx`,
  page `src/pages/PlusPage.tsx`, tests `scripts/test-plus.mjs` (part of `npm test`).
- **Android app:** never locked and nothing to buy (Google requires its own payment system inside apps).

### Switching it on (nothing is locked or sold until all of this is done)
1. Yordan opens a Stripe account and activates Managed Payments (Settings > Managed Payments). Stripe reviews it.
2. In Stripe: a product "Yodoku+" with a one-time price, tax set to "included in the price", and a tax
   category that Managed Payments accepts for digital products.
3. In Stripe: a Payment Link for that product with "Enable Managed Payments" ticked, and under
   "After the payment": redirect to `https://www.yodoku.app/plus?pass={CHECKOUT_SESSION_ID}` (exactly like that).
4. In Stripe: a restricted key that may only READ Checkout Sessions, PaymentIntents and Charges.
5. In Vercel (Settings > Environment Variables, Production): `STRIPE_SECRET_KEY` = that key,
   `VITE_PLUS_CHECKOUT_URL` = the payment link, `VITE_PLUS_PRICE` = the price as text if it is not €9.99.
   Deploy, then open `https://www.yodoku.app/api/pass`: it must say `{"configured":true}`.
6. Do steps 2-5 in Stripe's test mode first and buy once with a Stripe test card.
7. Last: `VITE_PAID_ENABLED` = `true` in Vercel and deploy. Change the date on the terms and privacy pages
   that day (their Yodoku+ paragraphs appear by themselves).
Never put the Stripe key in a file, a chat or the repository: it goes only into the Vercel settings.

### Helping a buyer who lost their link
Stripe Dashboard > Payments > search the buyer's email > open the payment > "Events and logs" >
`checkout.session.completed` > copy the id that starts with `cs_live_`. Their link is
`https://www.yodoku.app/plus#pass=` followed by that id.

### Known limits
- The lock stops ordinary visitors, not a technical one: the puzzles are inside the website's files.
- A personal link works on any number of devices. A link that was shared can only be stopped by refunding that purchase.
- `api/pass.js` has no limit on how often it may be called (it only refuses badly formed passes).
- Word Pool, FERMI and ORDERLE have few different past puzzles (44, 62, 74 on 2026-12-13): fill them before selling.
- `android/app/src/main/AndroidManifest.xml` still lists the old sign-in link `yodoku://auth/callback`; nothing uses it.

## Locked decisions
(The pricing and payment lines below are from October 2026 and were replaced by the section above.)
- Pricing: **€2.99/mo · €19.99/yr** (approved by Yordan)
- Brand: publisher = **Yordan Creatives**; product name = **Yodoku**
- Shop window: **ALL 7 games**; Quiz Master additionally gets the strategic standalone push
- Free forever: today's puzzles + the last 7 days. Yodoku+: full archive + ad-free + cross-device sync + unlimited practice
- Payments: Lemon Squeezy (web, merchant of record) · Google Play Billing via RevenueCat (Android)
- No domain changes · no popunder ads · no paid ads · no new game until two flagship rotations fail

## Status board
| Phase | Task | Status |
|---|---|---|
| A | Telemetry: Vercel Analytics custom events — `share_open/download/whatsapp/copy` via ShareCardModal (covers all 7 games); per-game play counts come from per-route page views | ✅ done (branch) |
| A | Hub front-door copy → "Seven daily games. One minute each. Free forever." + ticker "no signup" | ✅ done (branch) |
| A | `hello@yodoku.app` email | ⏳ needs domain DNS access (Yordan) |
| A | Newsletter (English, bot-composed; **Brevo or Resend** — decided 2026-10-03) — sender/composer script (`yodoku-newsletter.py`), **paused** cron `Yodoku daily newsletter` (08:30), site signup form (`NewsletterSignup.tsx`, behind `VITE_NEWSLETTER_ENABLED`) + `/api/subscribe` endpoint (13/13 tests) | ✅ built & tested — ⏳ needs account (Yordan): API key + list/audience ID + verified domain |
| A | Baseline numbers: Vercel dashboard → Analytics (page views per game, last 30 days) | ⏳ Yordan pastes numbers |
| B | Directory submission list | ✅ 35 verified targets + ready blurbs → `docs/marketing/DIRECTORY-SUBMISSIONS.md` |
| B | Newsletter target list | ✅ 23 verified targets + 3 pitch templates → `docs/marketing/NEWSLETTER-TARGETS.md` |
| B | Account due-diligence guide | ✅ → `docs/marketing/ACCOUNT-SETUP-GUIDE.md` — **Bulgaria supported** (Lemon Squeezy + Paddle + Play, EUR). Play gate: 12 testers × 14 continuous days for new personal accounts |
| B | Daily WhatsApp digest cron at 08:00 (script `yodoku-daily-digest.py` sends via `hermes send`; job deliver=local; rotating featured game) | ✅ created + first send verified 2026-10-03 (WhatsApp bridge had died — relaunched manually, adapter adopted it; see hermes-gateway-ops skill, WinError-5 section) |
| C | Monetization scaffold `src/utils/monetization.ts` (`PAID_ENABLED=false`, `?plus=1` + `?pluspreview=1` overrides, env config: `VITE_CHECKOUT_URL` / `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`) | ✅ done (merged) |
| C | Calendar gating integration — all 5 surfaces (Orderle/Fermi lists, ChangeByOne/LetterMix/WordPool grids) with `LockBadge` + `PlusSheet` | ✅ done — verified on built preview: 11 locked rows (ORDERLE/FERMI), 25 locked cells each grid calendar, sheet opens, flag-off mode completely unchanged |
| C | Supabase accounts (magic link) + anonymous-progress merge | ⏳ after accounts |
| C | `/plus` page (matches approved design), hub masthead chip, account scaffold (`src/utils/account.ts` — lazy Supabase, dormant until env set) | ✅ done — CTA shows "Launching soon" until `VITE_CHECKOUT_URL` exists |
| C | Lemon Squeezy webhook receiver (`api/`) | ⏳ next |
| C | Lemon Squeezy checkout + entitlement store wiring | ⏳ after accounts |
| C | Subscription UI: pricing page, "Plus" hints on locked days | ⏳ with C |
| D | Signed release build: AAB + APK | ✅ built 2026-10-03 (BUILD SUCCESSFUL, signed) — app-release.aab 14.1MB / app-release.apk 14.3MB. Keystore `~/yodoku-release.keystore` (alias yodoku) + README alongside; helper `scripts/build-android.sh` |
| D | Play listing assets (8 phone screenshots, feature graphic, description, data-safety draft) | ⏳ next |
| D | RevenueCat wiring | ⏳ after accounts |
| D | Play closed-test gate: 12 testers opted in continuously × 14 days before production (Google policy, verified) | ⏳ recruit testers before Play launch |
| E | Monetization ladder (premium ad network ≥500k sessions/mo; sponsor ≥50k players) | later |
| F | Gates day 30/60/90 (see MASTER-PLAN §3F) | later |

## Paywall integration points (verified in code)
- `src/pages/OrderleCalendar.tsx` — 19-day list, tiles link to `/orderle/play?date=`; gate each tile with `isArchiveUnlocked(dateStr)`
- `src/pages/FermiCalendar.tsx` — same pattern as above
- `src/pages/ChangeByOneCalendar.tsx`, `src/pages/LetterMixCalendar.tsx` — same pattern
- `src/pages/WordPoolPreviousGames.tsx` — list of previous pools
- Helper module: `src/utils/monetization.ts` — use `isArchiveUnlocked()` at each tile; the copy "Puzzles cycle every 45 days" needs a "last 7 days free" line when the paywall flips on

## Working notes
- Android build: `bash scripts/build-android.sh`. It runs the tests, builds the website, copies it into the app, signs, and checks the result; it stops if it cannot sign. First time on a computer, or to change the signing password: `powershell -ExecutionPolicy Bypass -File scripts/android-signing.ps1` (asks for the password and writes `android/keystore.properties`, which is never uploaded). Raise `versionCode` in `android/app/build.gradle` for every Google Play upload.
- Repo = deploy: push `main` → Vercel auto-deploys. Branch pushes are safe.
- Strategy docs: `docs/MASTER-PLAN.md`, `docs/COMPETITIVE-ANALYSIS.md`, `docs/marketing/*`
- After the paywall flips: bump `CACHE` in `public/sw.js` (service-worker shell change)
