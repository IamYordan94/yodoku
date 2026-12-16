// admob-ids.mjs — which Google AdMob ids an Android build carries, and whether
// it may ship with them. check-android-build.mjs uses it; test-full.mjs tests it.
//
// The app id comes from android/app/build.gradle (gradle property ADMOB_APP_ID)
// into the manifest; the full-screen ad unit id from the Vite setting
// VITE_ADMOB_INTERSTITIAL_ID into the app's scripts. Each falls back to Google's
// test id when it is not given. docs/LAUNCH-CHECKLIST.md 5d says how to give them.

/** Google's own test publisher: its ids show only test ads and never earn money. */
export const TEST_PUBLISHER = 'ca-app-pub-3940256099942544';

export const isTestId = (id) => id.startsWith(`${TEST_PUBLISHER}~`) || id.startsWith(`${TEST_PUBLISHER}/`);

const APP_ID = /ca-app-pub-\d+~\d+/;
const UNIT_ID = /ca-app-pub-\d+\/\d+/g;

/**
 * The AdMob app id in a manifest's bytes, or null. An .aab's manifest (protobuf)
 * keeps the text as plain bytes; an .apk's binary manifest keeps it as UTF-16.
 */
export function appIdIn(manifest) {
  for (const text of [manifest.toString('latin1'), manifest.toString('utf16le'), manifest.subarray(1).toString('utf16le')]) {
    const found = APP_ID.exec(text);
    if (found) return found[0];
  }
  return null;
}

/**
 * The full-screen ad unit id in the app's scripts, or null. The scripts always
 * hold Google's test unit (test builds use it), so a real one wins.
 */
export function adUnitIn(scripts) {
  const ids = [...new Set(scripts.flatMap((s) => s.match(UNIT_ID) ?? []))];
  return ids.find((id) => !isTestId(id)) ?? ids[0] ?? null;
}

const HOW = 'see docs/LAUNCH-CHECKLIST.md, 5d';

/**
 * { problem } when the build must not ship, { warning } when it may only
 * because TEST_ADS=1 is set, {} when both ids are real.
 */
export function adIdsVerdict({ appId, unitId, testAds }) {
  if (!appId) return { problem: 'no AdMob app id found in the manifest: the app would stop at start' };
  if (!unitId) return { problem: "no AdMob ad unit id found in the app's scripts" };
  const appTest = isTestId(appId);
  const unitTest = isTestId(unitId);
  if (appTest && unitTest) {
    if (testAds) {
      return { warning: 'WARNING  test ads only: both AdMob ids are Google\'s test ids (allowed by TEST_ADS=1). This build earns nothing: never upload it as a release.' };
    }
    return {
      problem: `both AdMob ids are Google's test ids, so this build would show only test ads. A store build needs the real app id (gradle property ADMOB_APP_ID) and the real ad unit id (VITE_ADMOB_INTERSTITIAL_ID): ${HOW}. To build a test version anyway, run with TEST_ADS=1.`,
    };
  }
  if (appTest) return { problem: `the ad unit id is real (${unitId}) but the app id is Google's test id: give the real app id too (gradle property ADMOB_APP_ID), ${HOW}` };
  if (unitTest) return { problem: `the app id is real (${appId}) but the ad unit id is Google's test id: give the real ad unit id too (VITE_ADMOB_INTERSTITIAL_ID), ${HOW}` };
  return {};
}
