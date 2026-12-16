// playBilling.ts — the Google Play Billing plugin, in a file of its own.
//
// Only store.ts loads this, with import(), and only inside the Android app. Its
// own file gives the plugin its own lazy chunk (playBilling-*.js), so the
// website's main script never carries it.

export { ErrorCode, Platform, ProductType, PurchasePlugin, store } from 'capacitor-plugin-cdv-purchase';
