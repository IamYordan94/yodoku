// playPurchases.ts — reads Google Play's own list of this account's purchases
// and says whether it holds Yodoku Full.
//
// The list is the payload of capacitor-plugin-cdv-purchase's 'setPurchases'
// event: { purchases: [...] }, one entry per purchase, each with `productIds`
// (a list of product ids) and `getPurchaseState` (Google Play's number). See
// the plugin's PurchasePlugin.java, purchaseToJson() and onQueryPurchasesFinished().
//
// The answer comes from this list alone, never from the plugin's own store: the
// store marks a purchase "consumed" for good once one list comes back without
// it, and then says "not owned" until the app is closed.
//
// Pure: no plugin, no window. Imports carry `.ts` because Node runs this file
// directly in scripts/test-full.mjs.

import type { OwnAnswer } from '../fullCore.ts';

/** Google Play's Purchase.PurchaseState.PURCHASED: paid. */
export const PLAY_PURCHASED = 1;
/** Google Play's Purchase.PurchaseState.PENDING: the payment still waits (cash, bank transfer). */
export const PLAY_PENDING = 2;

/**
 * 'owned' when the list has a paid purchase of `productId`. 'notOwned' when the
 * list is readable and has no such purchase (a pending one does not count).
 * 'unknown' when the list, or an entry that might be this product, cannot be read.
 */
export function ownedFromPlayPurchases(data: unknown, productId: string): OwnAnswer {
  const purchases = data && typeof data === 'object' ? (data as { purchases?: unknown }).purchases : undefined;
  if (!Array.isArray(purchases)) return 'unknown';
  let unsure = false;
  for (const entry of purchases) {
    const productIds = entry && typeof entry === 'object' ? (entry as { productIds?: unknown }).productIds : undefined;
    if (!Array.isArray(productIds)) {
      unsure = true; // could have been Full
      continue;
    }
    if (!productIds.includes(productId)) continue;
    const state = (entry as { getPurchaseState?: unknown }).getPurchaseState;
    if (state === PLAY_PURCHASED) return 'owned';
    if (state !== PLAY_PENDING) unsure = true; // missing, not a number, or Play's "unspecified"
  }
  return unsure ? 'unknown' : 'notOwned';
}
