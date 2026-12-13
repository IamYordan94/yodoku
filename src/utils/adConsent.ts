// adConsent.ts — the visitor's answer to "may we show ads?".
//
// The ad company sets cookies and IDs as soon as its tag loads, so the tag may
// only load after a "yes". The rule, here and in the small script in index.html:
//   • no answer, an old answer or "no" → nothing from the ad company loads;
//   • "yes" → the tag loads, now and on later visits;
//   • an answer counts for 180 days, then we ask again.
// scripts/test-ad-guard.mjs runs the index.html copy against this file.

export const AD_CONSENT_KEY = 'yodoku_ad_consent';
export const AD_CONSENT_DAYS = 180;

export type AdChoice = 'yes' | 'no';

/** Stored as "yes:1797000000000" (the answer, then when it was given). */
export function parseAdChoice(raw: string | null | undefined, now: number): AdChoice | null {
  const m = /^(yes|no):(\d{1,15})$/.exec(raw ?? '');
  if (!m) return null;
  const age = now - Number(m[2]);
  if (age < -86400000 || age > AD_CONSENT_DAYS * 86400000) return null;
  return m[1] as AdChoice;
}

export function readAdChoice(now: number = Date.now()): AdChoice | null {
  try {
    return parseAdChoice(localStorage.getItem(AD_CONSENT_KEY), now);
  } catch {
    return null;
  }
}

declare global {
  interface Window {
    /** Defined in index.html. Loads the ad tag once, and only if it is allowed. */
    __yodokuLoadAds?: () => void;
  }
}

/** Tells the question and the privacy page that the answer changed. */
export const AD_CHOICE_EVENT = 'yodoku-ad-choice';

/**
 * Save the answer. "Yes" loads the ads now. Going back from "yes" to "no"
 * reloads the page, because a tag that already runs cannot be taken out.
 */
export function saveAdChoice(choice: AdChoice): void {
  const before = readAdChoice();
  try {
    localStorage.setItem(AD_CONSENT_KEY, `${choice}:${Date.now()}`);
  } catch {
    // Storage is blocked: nothing is remembered, so nothing loads either.
  }
  window.dispatchEvent(new Event(AD_CHOICE_EVENT));
  if (choice === 'yes') window.__yodokuLoadAds?.();
  else if (before === 'yes') window.location.reload();
}

/** The question stays away from the boards: it would cover the letters. */
export function isPlayPath(pathname: string): boolean {
  return /\/play(\/|$)/.test(pathname) || /^\/wordpool\/(category\/|\d{4}-)/.test(pathname);
}
