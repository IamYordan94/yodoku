// lib/passCheck.js — asks Stripe whether a Yodoku+ pass is paid.
// Used by api/pass.js (which explains the whole idea) and tested by scripts/test-plus.mjs.
// It lives outside api/ because every file in api/ becomes a public address.

const PASS_RE = /^cs_(?:live|test)_[A-Za-z0-9_]{10,250}$/;
const STRIPE_SESSIONS = 'https://api.stripe.com/v1/checkout/sessions/';

/** A Stripe checkout session -> the public answer. Pure, so it is unit-tested. */
export function answerFromSession(session) {
  if (!session || session.object !== 'checkout.session') return { active: false, reason: 'invalid' };
  const paid = session.payment_status === 'paid' || session.payment_status === 'no_payment_required';
  if (session.mode !== 'payment' || session.status !== 'complete') return { active: false, reason: 'unpaid' };
  // Finished checkout, money not there yet: some ways of paying take days.
  if (!paid) return { active: false, reason: 'processing' };
  // Present only when the key may read the payment itself (see checkPass).
  const intent = session.payment_intent;
  const charge = intent && typeof intent === 'object' ? intent.latest_charge : null;
  if (charge && typeof charge === 'object' && charge.refunded === true) {
    return { active: false, reason: 'refunded' };
  }
  return { active: true };
}

function askStripe(pass, key, withPayment) {
  const url = STRIPE_SESSIONS + encodeURIComponent(pass) + (withPayment ? '?expand[]=payment_intent.latest_charge' : '');
  return fetch(url, {
    headers: { authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(8000),
  });
}

/** The whole check: { status, body }. `key` is the Stripe secret key, or empty. */
export async function checkPass(pass, key) {
  if (typeof pass !== 'string' || !PASS_RE.test(pass)) {
    return { status: 200, body: { active: false, reason: 'invalid' } };
  }
  if (!key) return { status: 503, body: { active: null, reason: 'not_configured' } };
  try {
    let res = await askStripe(pass, key, true);
    if (res.status === 403) {
      // The key may not read the payment. The checkout alone still shows "paid",
      // but a refund then goes unnoticed, so say so in the server log.
      console.error('api/pass: the Stripe key cannot read PaymentIntents/Charges; refunds are not detected');
      res = await askStripe(pass, key, false);
    }
    if (res.status === 404) return { status: 200, body: { active: false, reason: 'invalid' } };
    if (!res.ok) {
      console.error(`api/pass: Stripe answered ${res.status}`);
      return { status: 503, body: { active: null, reason: 'stripe_unavailable' } };
    }
    return { status: 200, body: answerFromSession(await res.json()) };
  } catch (err) {
    console.error('api/pass: could not reach Stripe', err && err.name);
    return { status: 503, body: { active: null, reason: 'stripe_unavailable' } };
  }
}
