// api/pass.js — is this Yodoku+ pass paid?
//
// Yodoku+ has no accounts and no database of its own: Stripe is the record.
// A buyer's pass is the id of their finished Stripe checkout (cs_live_…). The
// website sends the pass here, this function asks Stripe, and answers:
//
//   200 { active: true }               paid and not refunded
//   200 { active: false, reason }      'invalid' | 'unpaid' | 'processing' | 'refunded'
//   503 { active: null,  reason }      cannot tell right now:
//                                      'not_configured' | 'stripe_unavailable'
//
// "Cannot tell" never locks a buyer out: the website keeps what it knew.
//
//   GET  /api/pass           -> { configured: boolean }   health check, no Stripe call
//   POST /api/pass { pass }  -> the answer above
//
// Needs STRIPE_SECRET_KEY in the Vercel settings: a restricted key that may
// only READ Checkout Sessions, PaymentIntents and Charges. It stays on the server.

import { checkPass } from '../lib/passCheck.js';

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export function GET() {
  return json({ configured: Boolean(process.env.STRIPE_SECRET_KEY) });
}

export async function POST(request) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ active: false, reason: 'invalid' }, 400);
  }
  const { status, body } = await checkPass(payload && payload.pass, process.env.STRIPE_SECRET_KEY || '');
  return json(body, status);
}
