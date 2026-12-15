// ads.ts — the one door to Google AdMob: the full-screen ad after a finished game.
//
// The rest of the app asks an AdsPort four plain things: consent, start, load
// one ad, show it. On the website there is no AdsPort (null). In the app it is
// Google AdMob through @capacitor-community/admob, loaded with import()
// (admobPlugin.ts) so the website never downloads it. Screen checks hand in a
// fake as window.CapacitorCustomPlatform.plugins.YkAdsFake (app only).

import { App } from '@capacitor/app';
import { isNativeApp } from '../platform';

/** Google's own test full-screen ad. Used whenever no real id is set, and always in test builds. */
export const TEST_INTERSTITIAL_ID = 'ca-app-pub-3940256099942544/1033173712';

const env = (import.meta as unknown as { env?: Record<string, string> }).env ?? {};

/** The full-screen ad unit (build setting VITE_ADMOB_INTERSTITIAL_ID), or Google's test ad. */
export const INTERSTITIAL_ID: string = env.VITE_ADMOB_INTERSTITIAL_ID || TEST_INTERSTITIAL_ID;

export interface AdsPort {
  /** Starts the ad SDK. */
  init(): Promise<void>;
  /**
   * Asks Google's consent service about this phone, and shows its form when it is
   * required. Reports whether Google says the player must be able to reopen the
   * choice later (privacy options REQUIRED).
   */
  consent(): Promise<{ privacyOptionsRequired: boolean } | void>;
  /**
   * Opens Google's privacy options form. When it is closed, resolves with whether
   * ads are still allowed. Does not start or stop the SDK.
   */
  privacyOptions?(): Promise<boolean>;
  /** Loads one full-screen ad. True when it is ready to show. */
  prepare(adId: string): Promise<boolean>;
  /** Shows the loaded ad. Resolves when it is closed (true) or could not be shown (false). */
  show(): Promise<boolean>;
  /** Screen checks only: a shorter limit than adsService's 60 s for show(). */
  showTimeoutMs?: number;
}

type FakeWindow = { CapacitorCustomPlatform?: { plugins?: { YkAdsFake?: AdsPort } } };

/**
 * The ads for this platform: null on the website, and in an app without the
 * native AdMob plugin (a desktop browser with ?native=1, the screen checks):
 * there, the plugin's own calls would fail.
 */
export async function loadAdsPort(): Promise<AdsPort | null> {
  if (!isNativeApp()) return null;
  const fake = (window as unknown as FakeWindow).CapacitorCustomPlatform?.plugins?.YkAdsFake;
  if (fake) return fake;
  const lib = await import('./admobPlugin');
  if (!lib.available()) return null;
  return googleAdsPort(lib);
}

/** Google AdMob through @capacitor-community/admob. */
function googleAdsPort({ plugin, ConsentStatus, InterstitialEvents }: typeof import('./admobPlugin')): AdsPort {
  // Google's consent answer (UMP canRequestAds). No answer, no ads.
  let mayRequestAds = false;
  let started = false;
  // A test build ("Yodoku test", id app.yodoku.test, see android/app/build.gradle)
  // runs on Google's test app id, so it only ever loads Google's test ad.
  let testBuild = false;

  return {
    async consent() {
      const info = await plugin.requestConsentInfo();
      mayRequestAds = info.canRequestAds;
      let options = info.privacyOptionsRequirementStatus;
      if (info.status === ConsentStatus.REQUIRED && info.isConsentFormAvailable) {
        const answered = await plugin.showConsentForm();
        mayRequestAds = answered.canRequestAds;
        options = answered.privacyOptionsRequirementStatus;
      }
      // The plugin's enum for this is not exported; its value is Google's name.
      return { privacyOptionsRequired: String(options) === 'REQUIRED' };
    },

    async privacyOptions() {
      await plugin.showPrivacyOptionsForm();
      return (await plugin.requestConsentInfo()).canRequestAds;
    },

    async init() {
      if (!mayRequestAds) return;
      testBuild = (await App.getInfo().catch(() => null))?.id.endsWith('.test') ?? false;
      try {
        await plugin.initialize();
      } catch {
        // The plugin's Android initialize() can fail after Google's SDK itself
        // started (a later step for banners). Count it as started: prepare()
        // then tries, and its own failure decides. show() only ever runs on a
        // loaded ad, and adsService.ts holds the player at most 60 s.
      }
      started = true;
    },

    async prepare(adId) {
      if (!started || !mayRequestAds) return false;
      await plugin.prepareInterstitial({ adId: testBuild ? TEST_INTERSTITIAL_ID : adId });
      return true;
    },

    // showInterstitial() returns as soon as the ad is on screen; the plugin's
    // events say when it is closed again or could not be shown.
    show() {
      return new Promise<boolean>((resolve) => {
        let done = false;
        const handles = [
          plugin.addListener(InterstitialEvents.Dismissed, () => end(true)),
          plugin.addListener(InterstitialEvents.FailedToShow, () => end(false)),
        ];
        function end(shown: boolean) {
          if (done) return;
          done = true;
          for (const h of handles) h.then((x) => x.remove()).catch(() => undefined);
          resolve(shown);
        }
        Promise.all(handles)
          .then(() => plugin.showInterstitial())
          .catch(() => end(false));
      });
    },
  };
}
