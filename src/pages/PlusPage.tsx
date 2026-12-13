// PlusPage.tsx — the Yodoku+ page (route /plus). Three jobs:
//   1. the offer, with the button to Stripe's payment page;
//   2. the way back from Stripe: it sends the buyer here with ?pass=…, the page
//      has the server check that pass and then shows the buyer's personal link;
//   3. opening Yodoku+ on another device with that personal link.
// The page only exists while selling is switched on (see utils/monetization.ts).
// Design reference: docs/design/yodoku-plus-preview.html (approved 2026-10-03).

import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CHECKOUT_URL, PLUS_PRICE } from '../utils/monetization';
import { extractPass, passFromAddress } from '../utils/plusCore';
import { activatePass, personalLink, readPass, type PassAnswer } from '../utils/plusPass';
import { usePlusActive } from '../utils/usePlusActive';

const mono = "'JetBrains Mono', ui-monospace, monospace";
const soft = 'rgba(20,20,20,0.68)';

const panel: CSSProperties = {
  background: '#ffffff',
  border: '2.5px solid #141414',
  borderRadius: 12,
  boxShadow: '4px 4px 0 #141414',
  padding: '16px 18px',
};

const smallButton: CSSProperties = {
  border: '2px solid #141414',
  borderRadius: 8,
  padding: '9px 14px',
  fontWeight: 800,
  fontSize: 14,
  background: '#ffffff',
  color: '#141414',
  cursor: 'pointer',
  fontFamily: 'inherit',
  textDecoration: 'none',
  display: 'inline-block',
};

type Check = { state: 'idle' } | { state: 'checking' } | { state: 'done'; answer: PassAnswer };

// A buyer who allowed ads earlier still has the ad tag running in this page,
// and a running tag cannot be taken out. So the page is loaded once more, and
// this note carries the "thank you" across that reload.
const THANKS_KEY = 'yodoku_plus_thanks';

function adTagRunning(): boolean {
  return document.querySelector('script[data-zone]') !== null;
}

function takeThanks(): boolean {
  try {
    const waiting = sessionStorage.getItem(THANKS_KEY) === '1';
    sessionStorage.removeItem(THANKS_KEY);
    return waiting;
  } catch {
    return false;
  }
}

/** After Yodoku+ was switched on: true when the page is being reloaded without ads. */
function reloadWithoutAds(): boolean {
  if (!adTagRunning()) return false;
  try {
    sessionStorage.setItem(THANKS_KEY, '1');
  } catch {
    /* the buyer then sees "You have Yodoku+" instead of the thank-you */
  }
  window.location.replace('/plus');
  return true;
}

/** What the buyer reads after a check. `null` = nothing to say. */
function messageFor(check: Check, pending: boolean): { text: string; good: boolean } | null {
  if (check.state === 'checking') return { text: 'Checking your purchase…', good: true };
  if (check.state === 'done') {
    switch (check.answer) {
      case 'active':
        return { text: 'Thank you! Yodoku+ is open on this device.', good: true };
      case 'processing':
        return {
          text: 'Your payment is still on its way. With some ways of paying this takes a few days. Keep your link below: Yodoku+ opens by itself once the payment arrives.',
          good: true,
        };
      case 'refunded':
        return { text: 'This purchase was refunded, so it no longer opens Yodoku+.', good: false };
      case 'invalid':
        return { text: 'This is not a Yodoku+ link. Please check that you copied all of it.', good: false };
      default:
        return {
          text: 'We could not check your purchase right now. Nothing is lost: keep your link below and try again in a minute.',
          good: false,
        };
    }
  }
  return pending ? { text: 'Your purchase is not confirmed yet. Keep your link below and check again.', good: true } : null;
}

function Perk({ children, accent }: { children: ReactNode; accent?: boolean }) {
  return (
    <li style={{ listStyle: 'none', padding: '5px 0 5px 24px', position: 'relative', fontSize: 14.5 }}>
      <span aria-hidden="true" style={{ position: 'absolute', left: 2, top: 8, fontSize: 10, color: accent ? '#d9f24b' : '#39c96b' }}>
        ■
      </span>
      {children}
    </li>
  );
}

/** The buyer's personal link, with the ways to keep it. */
function PassBox({ pass }: { pass: string }) {
  const [copied, setCopied] = useState(false);
  const link = personalLink(pass);
  const mail =
    'mailto:?subject=' +
    encodeURIComponent('My Yodoku+ link') +
    '&body=' +
    encodeURIComponent(`This link opens Yodoku+ on my devices:\n${link}`);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div style={{ ...panel, marginBottom: 22 }}>
      <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Your personal link</h2>
      <p style={{ margin: '0 0 10px', fontSize: 14, color: soft }}>
        This link is your Yodoku+. Open it on your phone, tablet or computer to unlock that device too.
        Keep it somewhere safe, and do not share it.
      </p>
      <input
        readOnly
        value={link}
        aria-label="Your personal Yodoku+ link"
        onFocus={(e) => e.currentTarget.select()}
        style={{
          width: '100%',
          border: '2px solid #141414',
          borderRadius: 8,
          padding: '9px 12px',
          fontSize: 13,
          fontFamily: mono,
          background: '#f4f1ea',
          color: '#141414',
          marginBottom: 10,
        }}
      />
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" onClick={copy} style={{ ...smallButton, background: '#d9f24b' }}>
          Copy link
        </button>
        <a href={mail} style={smallButton}>
          Email it to myself
        </a>
        <span role="status" style={{ fontSize: 13, fontWeight: 700 }}>
          {copied ? 'Copied.' : ''}
        </span>
      </div>
      <p style={{ margin: '10px 0 0', fontSize: 12.5, color: soft }}>
        Lost the link? Write to <span style={{ fontFamily: mono }}>hello@yodoku.app</span> from the email address you paid with.
      </p>
    </div>
  );
}

export default function PlusPage() {
  const plus = usePlusActive();
  const navigate = useNavigate();
  // The pass in the address when the page opened: ?pass= from Stripe, #pass= from a personal link.
  const [incoming] = useState(() => passFromAddress(window.location.search, window.location.hash));
  const [check, setCheck] = useState<Check>(() => {
    if (incoming) return { state: 'checking' };
    return takeThanks() ? { state: 'done', answer: 'active' } : { state: 'idle' };
  });
  const [held, setHeld] = useState<string | null>(() => readPass());
  const [typed, setTyped] = useState('');
  const started = useRef(false);

  // The buyer arrives from Stripe, or opens a personal link: check that pass once.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (incoming) {
      navigate('/plus', { replace: true }); // take the pass out of the address bar
      void activatePass(incoming).then((answer) => {
        if (answer === 'active' && reloadWithoutAds()) return;
        setHeld(readPass());
        setCheck({ state: 'done', answer });
      });
    } else if (window.location.hash === '#have') {
      document.getElementById('have')?.scrollIntoView();
    }
  }, [incoming, navigate]);

  async function checkAgain(pass: string) {
    setCheck({ state: 'checking' });
    const answer = await activatePass(pass);
    if (answer === 'active' && reloadWithoutAds()) return;
    setHeld(readPass());
    setCheck({ state: 'done', answer });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const pass = extractPass(typed);
    if (!pass) {
      setCheck({ state: 'done', answer: 'invalid' });
      return;
    }
    void checkAgain(pass);
  }

  const pending = Boolean(held) && !plus;
  const message = messageFor(check, pending);

  const cta = plus ? (
    <div
      style={{
        width: '100%',
        textAlign: 'center',
        border: '2.5px solid #d9f24b',
        borderRadius: 10,
        padding: '13px 16px',
        fontWeight: 800,
        fontSize: 15,
        color: '#d9f24b',
      }}
    >
      You have Yodoku+ ✓
    </div>
  ) : (
    <a
      href={CHECKOUT_URL}
      style={{
        display: 'inline-block',
        width: '100%',
        textAlign: 'center',
        textDecoration: 'none',
        border: '2.5px solid #141414',
        borderRadius: 10,
        padding: '13px 16px',
        fontWeight: 800,
        fontSize: 15,
        boxShadow: '4px 4px 0 #141414',
        background: '#d9f24b',
        color: '#141414',
      }}
    >
      Get Yodoku+ →
    </a>
  );

  return (
    <div style={{ background: 'var(--yodoku-bg)', minHeight: '100vh', color: 'var(--yodoku-ink)', padding: '26px 20px 64px' }}>
      <div style={{ maxWidth: 860, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 22 }}>
          <span style={{ fontFamily: mono, fontWeight: 900, fontSize: 16, letterSpacing: '0.14em', textTransform: 'uppercase' }}>
            Yodoku
          </span>
          <Link to="/" style={{ fontWeight: 700, fontSize: 14, color: soft, textDecoration: 'none' }}>
            ← Back to the games
          </Link>
        </div>

        <h1 style={{ fontFamily: mono, fontSize: 26, letterSpacing: '0.06em', margin: '0 0 6px' }}>YODOKU+</h1>
        <p style={{ color: soft, fontSize: 15, margin: '0 0 22px' }}>
          The daily games stay free. Yodoku+ opens the whole library of past puzzles.
        </p>

        {message && (
          <div
            role="status"
            style={{
              ...panel,
              marginBottom: 22,
              background: message.good ? '#eef7c8' : '#ffe9e3',
              fontSize: 15,
              fontWeight: 700,
            }}
          >
            {message.text}
            {held && !plus && check.state !== 'checking' && (
              <div style={{ marginTop: 10 }}>
                <button type="button" onClick={() => void checkAgain(held)} style={smallButton}>
                  Check again
                </button>
              </div>
            )}
          </div>
        )}

        {held && <PassBox pass={held} />}

        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
          {/* FREE card (stacks under the Yodoku+ card on mobile) */}
          <div
            style={{
              order: 2,
              flex: '1 1 300px',
              border: '2.5px solid #141414',
              borderRadius: 14,
              padding: '22px 22px 20px',
              boxShadow: '6px 6px 0 #141414',
              background: '#ffffff',
            }}
          >
            <h2 style={{ margin: '0 0 4px', fontFamily: mono, fontSize: 15, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
              Free
            </h2>
            <div style={{ fontSize: 34, fontWeight: 800, margin: '10px 0 2px' }}>
              €0 <small style={{ fontSize: 14, fontWeight: 700, color: soft }}>forever</small>
            </div>
            <ul style={{ margin: '14px 0 18px', padding: 0 }}>
              <Perk>All 7 daily games, every day</Perk>
              <Perk>Today&rsquo;s puzzle and the last 7 days</Perk>
              <Perk>Share cards and your stats on this device</Perk>
              <Perk>No signup. No spam.</Perk>
            </ul>
            <Link
              to="/#games"
              style={{
                display: 'inline-block',
                width: '100%',
                textAlign: 'center',
                textDecoration: 'none',
                color: '#141414',
                border: '2.5px solid #141414',
                borderRadius: 10,
                padding: '13px 16px',
                fontWeight: 800,
                fontSize: 15,
                boxShadow: '4px 4px 0 #141414',
                background: '#ffffff',
              }}
            >
              Keep playing free
            </Link>
          </div>

          {/* PLUS card (leads the offer) */}
          <div
            style={{
              order: 1,
              flex: '1 1 300px',
              border: '2.5px solid #141414',
              borderRadius: 14,
              padding: '22px 22px 20px',
              boxShadow: '6px 6px 0 #141414',
              background: '#1E2028',
              color: '#fff',
            }}
          >
            <span
              style={{
                display: 'inline-block',
                background: '#d9f24b',
                color: '#1E2028',
                border: '2px solid #141414',
                fontFamily: mono,
                fontSize: 10,
                fontWeight: 800,
                letterSpacing: '0.1em',
                padding: '3px 10px',
                borderRadius: 4,
                transform: 'rotate(-1deg)',
                marginBottom: 10,
              }}
            >
              THE WHOLE LIBRARY
            </span>
            <h2 style={{ margin: '0 0 4px', fontFamily: mono, fontSize: 15, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
              Yodoku+
            </h2>
            <div style={{ fontSize: 34, fontWeight: 800, margin: '10px 0 2px' }}>
              {PLUS_PRICE} <small style={{ fontSize: 14, fontWeight: 700, color: 'rgba(255,255,255,0.72)' }}>once</small>
            </div>
            <ul style={{ margin: '14px 0 18px', padding: 0 }}>
              <Perk accent>Every past puzzle of all 7 games</Perk>
              <Perk accent>No ads</Perk>
              <Perk accent>One payment. No subscription, no account.</Perk>
              <Perk accent>Works on all your devices with your personal link</Perk>
            </ul>
            {cta}
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)', marginTop: 10 }}>
              The price includes VAT where it applies. You pay on a secure page run by Stripe; your receipt names
              Link, a Stripe company, as the seller.
            </div>
          </div>
        </div>

        {!plus && (
          <form id="have" onSubmit={onSubmit} style={{ ...panel, marginTop: 26, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <label htmlFor="plus-link" style={{ fontSize: 14, fontWeight: 700, flex: '1 1 100%' }}>
              Already bought it? Paste your personal link:
            </label>
            <input
              id="plus-link"
              type="text"
              required
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="https://www.yodoku.app/plus#pass=…"
              style={{
                flex: '1 1 220px',
                minWidth: 0,
                border: '2px solid #141414',
                borderRadius: 8,
                padding: '9px 12px',
                fontSize: 14,
                fontFamily: 'inherit',
              }}
            />
            <button type="submit" disabled={check.state === 'checking'} style={{ ...smallButton, background: '#d9f24b' }}>
              {check.state === 'checking' ? 'Checking…' : 'Open Yodoku+'}
            </button>
          </form>
        )}

        <p style={{ marginTop: 30, fontSize: 12.5, color: soft }}>
          Questions about Yodoku+? Write to <span style={{ fontFamily: mono }}>hello@yodoku.app</span>. See also the{' '}
          <Link to="/terms" style={{ color: 'inherit' }}>terms</Link> and the{' '}
          <Link to="/privacy" style={{ color: 'inherit' }}>privacy page</Link>.
        </p>
      </div>
    </div>
  );
}
