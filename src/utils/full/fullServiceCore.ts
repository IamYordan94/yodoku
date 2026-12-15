// fullServiceCore.ts — what the app does with the store's answers about Yodoku
// Full: start, buy, restore and the price.
//
// The store, the storage, the clock and the "something changed" signal are all
// handed in, so scripts/test-full.mjs can drive every case with a fake store.
// fullService.ts plugs in the real ones. Imports carry `.ts` because Node runs
// this file directly in the tests.

import { FULL_PRODUCT_ID, applyOwnAnswer, type KeyStore, type OwnAnswer } from '../fullCore.ts';
import type { BuyResult, StorePort } from './store.ts';

export interface FullDeps {
  /** The store, or null where there is none (the website). */
  port: StorePort | null;
  storage: KeyStore;
  /** Today's local date, YYYY-MM-DD. */
  today: () => string;
  /** Called when Full was switched on or off, or when the price first arrived. */
  emit: () => void;
}

export interface FullService {
  /** Connects to the store and asks who owns Full. Calling it again returns the first call's promise. */
  start(): Promise<void>;
  buy(): Promise<BuyResult>;
  /** Asks the store again ("Restore purchase") and remembers the answer. */
  restore(): Promise<OwnAnswer>;
  /** Asks the store again when the app returns to the foreground. 'unknown' changes nothing. */
  recheck(): Promise<void>;
  /** The store's localized price, or null. */
  price(): string | null;
}

export function createFullService({ port, storage, today, emit }: FullDeps): FullService {
  let started: Promise<void> | null = null;
  let buying: Promise<BuyResult> | null = null;
  let checking: Promise<void> | null = null;
  let ready = false;
  let priceShown = false;

  function price(): string | null {
    if (!port) return null;
    try {
      return port.price(FULL_PRODUCT_ID) || null;
    } catch {
      return null;
    }
  }

  /** Connects to the store. After a failure (offline), the next call tries again. */
  async function connect(store: StorePort): Promise<boolean> {
    if (!ready) {
      try {
        ready = (await store.init(FULL_PRODUCT_ID)) === true;
      } catch {
        ready = false;
      }
    }
    return ready;
  }

  async function ask(store: StorePort): Promise<OwnAnswer> {
    try {
      return await store.owned(FULL_PRODUCT_ID);
    } catch {
      return 'unknown';
    }
  }

  /** True the first time a price is there to show. */
  function priceArrived(): boolean {
    if (priceShown || price() === null) return false;
    priceShown = true;
    return true;
  }

  /** Remembers the store's answer; emits once if Full or the price changed. */
  function settle(answer: OwnAnswer): void {
    const { changed } = applyOwnAnswer(storage, answer, today());
    const arrived = priceArrived();
    if (changed || arrived) emit();
  }

  // A purchase the store approves during the session (a pending payment that
  // went through) switches Full on at once, without a restart.
  try {
    port?.onOwned?.(FULL_PRODUCT_ID, () => settle('owned'));
  } catch {
    // no live updates from this store; start() and recheck() still ask it
  }

  function start(): Promise<void> {
    started ??= (async () => {
      if (!port || !(await connect(port))) return;
      settle(await ask(port));
    })();
    return started;
  }

  /** A second tap while the payment sheet is open gets the same answer: the store handles one purchase at a time. */
  function buy(): Promise<BuyResult> {
    buying ??= purchase().finally(() => {
      buying = null;
    });
    return buying;
  }

  async function purchase(): Promise<BuyResult> {
    await start();
    if (!port || !(await connect(port))) return 'unavailable';
    if (priceArrived()) emit();
    // No price means Google Play does not offer the product (yet).
    if (price() === null) return 'unavailable';
    let result: BuyResult;
    try {
      result = await port.buy(FULL_PRODUCT_ID);
    } catch {
      result = 'failed';
    }
    if (result === 'bought') settle('owned');
    return result;
  }

  /** Back in the foreground: ask the store again. A re-check still running is reused. */
  function recheck(): Promise<void> {
    checking ??= (async () => {
      await start();
      if (!port || !(await connect(port))) return;
      settle(await ask(port));
    })().finally(() => {
      checking = null;
    });
    return checking;
  }

  async function restore(): Promise<OwnAnswer> {
    await start();
    if (!port || !(await connect(port))) return 'unknown';
    const answer = await ask(port);
    settle(answer);
    return answer;
  }

  return { start, buy, restore, recheck, price };
}
