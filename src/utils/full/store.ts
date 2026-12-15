// store.ts — the one door to Google Play for Yodoku Full.
//
// The rest of the app asks a StorePort four plain things: connect, the price,
// who owns it, buy. On the website there is no store (null). In the app it is
// Google Play through capacitor-plugin-cdv-purchase, loaded with import() so the
// website never downloads it. Screen checks hand in a fake store as
// window.CapacitorCustomPlatform.plugins.YkStoreFake (app only).

import { Capacitor } from '@capacitor/core';
import type { OwnAnswer } from '../fullCore';
import { isNativeApp } from '../platform';
import { ownedFromPlayPurchases } from './playPurchases';

/** How a purchase attempt ended. */
export type BuyResult = 'bought' | 'pending' | 'cancelled' | 'unavailable' | 'failed';

export interface StorePort {
  /** Connects to the store and registers the product. True when the store is ready. */
  init(productId: string): Promise<boolean>;
  /** The store's localized price string, or null. */
  price(productId: string): string | null;
  /** Whether this Google account owns the product. 'unknown' on any error or timeout. */
  owned(productId: string): Promise<OwnAnswer>;
  /** Opens the store's payment sheet. */
  buy(productId: string): Promise<BuyResult>;
  /** Optional: `listener` runs whenever the store approves a purchase of the product (a pending payment that went through). */
  onOwned?(productId: string, listener: () => void): void;
}

/** The longest wait for the store to connect, or to say who owns Full. */
const STORE_TIMEOUT_MS = 8000;
/** Google Play's own codes, passed through by the plugin on Android. */
const PLAY_USER_CANCELED = 1;
const PLAY_ITEM_ALREADY_OWNED = 7;

type FakeWindow = { CapacitorCustomPlatform?: { plugins?: { YkStoreFake?: StorePort } } };

/**
 * The store for this platform: null on the website, and in an app without the
 * native billing plugin (a desktop browser with ?native=1, the screen checks):
 * there, the plugin's own calls would fail.
 */
export async function loadStorePort(): Promise<StorePort | null> {
  if (!isNativeApp()) return null;
  const fake = (window as unknown as FakeWindow).CapacitorCustomPlatform?.plugins?.YkStoreFake;
  if (fake) return fake;
  if (!Capacitor.isPluginAvailable('PurchasePlugin')) return null;
  return googlePlayPort();
}

/** `work`'s value, or `fallback` when it fails or takes longer than STORE_TIMEOUT_MS. */
function within<T>(work: Promise<T>, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), STORE_TIMEOUT_MS);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Google Play through capacitor-plugin-cdv-purchase. */
async function googlePlayPort(): Promise<StorePort> {
  const { ErrorCode, Platform, ProductType, PurchasePlugin, store } = await import('./playBilling');
  const product = (id: string) => ({ id, platform: Platform.GOOGLE_PLAY });
  const ownedListeners: { productId: string; listener: () => void }[] = [];
  let starting: Promise<boolean> | null = null;

  /** Registers the product and starts the store, once; every call waits at most STORE_TIMEOUT_MS. */
  function connect(productId: string): Promise<boolean> {
    starting ??= (async () => {
      store.register({ ...product(productId), type: ProductType.NON_CONSUMABLE });
      // Acknowledge every approved purchase here on the phone. Mandatory: Google
      // refunds a purchase that is not acknowledged within 3 days.
      // An approved purchase is paid (never a payment that still waits), so it
      // also switches Full on during the session.
      store.when().approved((transaction) => {
        transaction.finish().catch(() => undefined);
        for (const { productId: id, listener } of ownedListeners) {
          if (transaction.products.some((p) => p.id === id)) listener();
        }
      });
      const errors = await store.initialize([Platform.GOOGLE_PLAY]);
      if (errors.some((e) => e.code === ErrorCode.STORE_BLOCKED)) return false;
      return store.getAdapter(Platform.GOOGLE_PLAY)?.ready === true;
    })();
    return within(starting, false);
  }

  /**
   * Asks Google Play again for this account's purchases. The plugin's
   * restorePurchases() returns before Google answers: the answer arrives as the
   * plugin's 'setPurchases' event, and never comes after an error.
   *
   * The answer is read from that event's own list (playPurchases.ts), not from
   * store.owned(): the plugin marks a purchase "consumed" for good once one list
   * comes back without it (a known plugin quirk, or two queries at once), and
   * store.owned() would then say "not owned" until the app is closed.
   */
  function refresh(productId: string): Promise<OwnAnswer> {
    return new Promise((resolve) => {
      let done = false;
      let handle: { remove(): Promise<void> } | undefined;
      const end = (answer: OwnAnswer) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        handle?.remove().catch(() => undefined);
        resolve(answer);
      };
      const timer = setTimeout(() => end('unknown'), STORE_TIMEOUT_MS);
      PurchasePlugin.addListener('setPurchases', (data: unknown) => end(ownedFromPlayPurchases(data, productId)))
        .then(async (h) => {
          handle = h;
          if (done) {
            h.remove().catch(() => undefined);
            return;
          }
          if (await store.restorePurchases()) end('unknown');
        })
        .catch(() => end('unknown'));
    });
  }

  async function owned(productId: string): Promise<OwnAnswer> {
    if (!(await connect(productId))) return 'unknown';
    return refresh(productId);
  }

  async function buy(productId: string): Promise<BuyResult> {
    if (!(await connect(productId))) return 'unavailable';
    const offer = store.get(productId, Platform.GOOGLE_PLAY)?.getOffer();
    if (!offer) return 'unavailable';
    const error = await store.order(offer);
    if (!error) {
      // The purchase reached the store just before order() returned. A payment
      // that still waits (cash, bank transfer) is not owned yet.
      await nextTurn();
      return store.owned(product(productId)) ? 'bought' : 'pending';
    }
    const code = Number(error.code);
    if (code === PLAY_USER_CANCELED || error.code === ErrorCode.PAYMENT_CANCELLED) return 'cancelled';
    if (code === PLAY_ITEM_ALREADY_OWNED || /ITEM_ALREADY_OWNED/.test(error.message)) {
      return (await owned(productId)) === 'owned' ? 'bought' : 'failed';
    }
    return 'failed';
  }

  return {
    init: connect,
    price: (productId) => store.get(productId, Platform.GOOGLE_PLAY)?.pricing?.price || null,
    owned,
    buy,
    onOwned: (productId, listener) => {
      ownedListeners.push({ productId, listener });
    },
  };
}
