// FullOffer.tsx — the one block that sells Yodoku Full in the app: what it gives,
// the price button, "Restore purchase" and what the store answered. Used by the
// lock card (ArchiveGate), the unlock sheet (PlusLocked), Past and Settings.
// The price is always Google Play's own text (useFullPrice); never an amount written here.

import { useRef, useState } from 'react';
import { buyFull, restoreFull } from '../utils/full/fullService';
import { useFullActive, useFullPrice } from '../utils/full/useFull';

const NOT_AVAILABLE = 'Not available right now. Try again later.';
const THANKS = 'Thank you! Yodoku Full is on.';

const button = {
  display: 'block',
  width: '100%',
  textAlign: 'center' as const,
  cursor: 'pointer',
  border: '2.5px solid #141414',
  borderRadius: '10px',
  fontWeight: 800,
  color: '#141414',
  fontFamily: 'inherit',
};

export default function FullOffer({ compact = false }: { compact?: boolean }) {
  const active = useFullActive();
  const price = useFullPrice();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const inFlight = useRef(false); // a second tap in the same moment must not start a second purchase

  const run = async (work: () => Promise<string | null>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      setMessage(await work());
    } catch {
      setMessage(NOT_AVAILABLE);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const buy = () =>
    run(async () => {
      const result = await buyFull();
      if (result === 'bought') return THANKS;
      if (result === 'pending') return 'Waiting for Google Play to confirm your payment.';
      if (result === 'cancelled') return null;
      return NOT_AVAILABLE;
    });

  const restore = () =>
    run(async () => {
      const answer = await restoreFull();
      if (answer === 'owned') return THANKS;
      if (answer === 'notOwned') return 'No Yodoku Full purchase found on this Google account.';
      return NOT_AVAILABLE;
    });

  return (
    <div data-yk-full-offer>
      {active ? (
        <p style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 700 }}>Yodoku Full is on: no ads, every past day open.</p>
      ) : (
        <>
          <p style={{ color: 'rgba(20,20,20,0.7)', fontSize: 14, margin: compact ? '0 0 14px' : '0 0 18px' }}>
            Today and the last 7 days are free. Yodoku Full opens every past day of all seven games and removes the
            ads. One payment, no subscription.
          </p>
          <button
            type="button"
            data-yk-full-buy
            disabled={busy}
            onClick={buy}
            style={{ ...button, padding: '13px 16px', fontSize: 15, boxShadow: '4px 4px 0 #141414', background: '#d9f24b', opacity: busy ? 0.6 : 1 }}
          >
            {price ? `Get Yodoku Full – ${price}` : 'Get Yodoku Full'}
          </button>
        </>
      )}
      <button
        type="button"
        data-yk-full-restore
        disabled={busy}
        onClick={restore}
        style={{ ...button, padding: '11px 16px', fontSize: 14, background: 'transparent', marginTop: 10, opacity: busy ? 0.6 : 1 }}
      >
        Restore purchase
      </button>
      {message && (
        <p role="status" data-yk-full-message style={{ fontSize: 13, fontWeight: 700, margin: '12px 0 0' }}>
          {message}
        </p>
      )}
    </div>
  );
}
