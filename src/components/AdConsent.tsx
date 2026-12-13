import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { shouldLoadAdTagNow } from '../utils/adFree';
import { AD_CHOICE_EVENT, isPlayPath, readAdChoice, saveAdChoice, type AdChoice } from '../utils/adConsent';
import { usePlusActive } from '../utils/usePlusActive';

const mono = "'JetBrains Mono', ui-monospace, monospace";

/** Both answers get the same button: saying no must be as easy as saying yes. */
function ChoiceButton({ label, onClick, pressed }: { label: string; onClick: () => void; pressed?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      style={{
        flex: '1 1 130px',
        minHeight: '44px',
        background: pressed ? 'var(--yodoku-ink)' : 'var(--yodoku-panel)',
        color: pressed ? 'var(--yodoku-bg)' : 'var(--yodoku-ink)',
        border: '2.5px solid var(--yodoku-ink)',
        borderRadius: '8px',
        padding: '9px 14px',
        fontWeight: 800,
        fontSize: '13px',
        cursor: 'pointer',
        fontFamily: mono,
      }}
    >
      {label}
    </button>
  );
}

/**
 * The ad question, for website visitors who have not answered yet.
 * Sticky at the end of the page: always in view, but it never covers the last
 * lines of a page. Not shown on the boards, not on the privacy page (which has
 * the same two buttons inside its text) and not on the Yodoku+ page, where a
 * buyer is about to have no ads at all.
 */
export function AdConsentBanner() {
  const { pathname } = useLocation();
  const [answered, setAnswered] = useState(() => readAdChoice() !== null);
  usePlusActive(); // the question goes away the moment Yodoku+ (no ads) is switched on

  useEffect(() => {
    const onChange = () => setAnswered(true);
    window.addEventListener(AD_CHOICE_EVENT, onChange);
    return () => window.removeEventListener(AD_CHOICE_EVENT, onChange);
  }, []);

  if (answered || pathname === '/privacy' || pathname === '/plus' || isPlayPath(pathname) || !shouldLoadAdTagNow()) return null;

  return (
    <section
      aria-label="Ads on Yodoku"
      style={{ position: 'sticky', bottom: 0, zIndex: 40, padding: '10px 12px calc(10px + env(safe-area-inset-bottom))', pointerEvents: 'none' }}
    >
      <div
        style={{
          pointerEvents: 'auto',
          maxWidth: '560px',
          margin: '0 auto',
          background: 'var(--yodoku-panel)',
          color: 'var(--yodoku-ink)',
          border: '2.5px solid var(--yodoku-ink)',
          borderRadius: '12px',
          boxShadow: '5px 5px 0 var(--yodoku-ink)',
          padding: '14px 16px',
        }}
      >
        <p className="m-0" style={{ fontWeight: 800, fontSize: '15px' }}>May we show you ads?</p>
        <p className="m-0" style={{ fontSize: '13px', lineHeight: 1.5, margin: '4px 0 12px' }}>
          Ads help keep Yodoku free. If you allow them, our ad partner Monetag saves cookies and IDs on your
          device to choose and count ads. The games work the same either way.{' '}
          <Link to="/privacy#ads" style={{ color: 'var(--yodoku-ink)', textDecoration: 'underline' }}>More about ads</Link>
        </p>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <ChoiceButton label="No thanks" onClick={() => saveAdChoice('no')} />
          <ChoiceButton label="Allow ads" onClick={() => saveAdChoice('yes')} />
        </div>
      </div>
    </section>
  );
}

/** The same choice inside the privacy page, so an answer can always be changed. */
export function AdChoiceSettings() {
  const [choice, setChoice] = useState<AdChoice | null>(() => readAdChoice());

  useEffect(() => {
    const onChange = () => setChoice(readAdChoice());
    window.addEventListener(AD_CHOICE_EVENT, onChange);
    return () => window.removeEventListener(AD_CHOICE_EVENT, onChange);
  }, []);

  if (!shouldLoadAdTagNow()) return null;

  return (
    <div style={{ marginTop: '14px', maxWidth: '420px' }}>
      <p className="m-0" role="status" style={{ fontWeight: 800, fontSize: '13px', marginBottom: '8px' }}>
        {choice === 'yes' ? 'Your choice now: ads allowed.' : choice === 'no' ? 'Your choice now: no ads.' : 'You have not chosen yet, so there are no ads.'}
      </p>
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        <ChoiceButton label="No thanks" pressed={choice === 'no'} onClick={() => saveAdChoice('no')} />
        <ChoiceButton label="Allow ads" pressed={choice === 'yes'} onClick={() => saveAdChoice('yes')} />
      </div>
    </div>
  );
}
