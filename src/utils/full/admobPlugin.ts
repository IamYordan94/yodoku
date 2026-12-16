// admobPlugin.ts — the Google AdMob plugin, in a file of its own.
//
// Only ads.ts loads this, with import(), and only inside the Android app. Its
// own file gives the plugin its own lazy chunk (admobPlugin-*.js), so the
// website's main script never carries it. The names are changed here because
// the main script spells out every name it takes from this chunk.

import { Capacitor } from '@capacitor/core';
import { AdMob } from '@capacitor-community/admob';

export {
  AdmobConsentStatus as ConsentStatus,
  InterstitialAdPluginEvents as InterstitialEvents,
} from '@capacitor-community/admob';

export const plugin = AdMob;

/** True only in an app built with the native plugin (not in a desktop browser or the screen checks). */
export const available = (): boolean => Capacitor.isPluginAvailable('AdMob');
