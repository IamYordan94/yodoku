// Toast.tsx — a tiny sticker-style toast used by the native shell
// (double-press-to-exit hint) and after an ad (a tap opens Yodoku Full).
// Imperative: import { showToast } and call it.
// Styled to match the Sticker Pack system: ink pill, paper text, hard shadow.

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';

type Toast = { message: string; to?: string };
type Listener = (toast: Toast) => void;
let listener: Listener | null = null;

/**
 * Show a short-lived toast. Safe to call from anywhere (no-op before mount).
 * With `to`, the toast is a link to that page and stays a little longer. It then
 * sits over the title in the top bar: at the bottom it would cover the game's
 * main button, and a player's next tap would open that page by accident.
 */
export function showToast(message: string, options: { to?: string } = {}): void {
  listener?.({ message, to: options.to });
}

export function ToastHost() {
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    listener = (t: Toast) => {
      setToast(t);
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setToast(null), t.to ? 4000 : 2000);
    };
    return () => {
      listener = null;
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (!toast) return null;
  const { message, to } = toast;

  return (
    <div
      role="status"
      aria-live="polite"
      data-yk-toast
      style={{
        position: 'fixed',
        left: '50%',
        transform: 'translateX(-50%)',
        ...(to
          ? { top: 'calc(env(safe-area-inset-top, 0px) + 14px)' }
          : { bottom: 'calc(env(safe-area-inset-bottom, 0px) + 26px)' }),
        zIndex: 1400,
        pointerEvents: 'none',
      }}
    >
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 360, damping: 24 }}
        style={{
          background: to ? 'var(--yodoku-lime, #d9f24b)' : 'var(--yodoku-ink, #141414)',
          color: to ? 'var(--yodoku-ink, #141414)' : 'var(--yodoku-bg, #f6f3ec)',
          border: '2.5px solid var(--yodoku-ink, #141414)',
          borderRadius: '10px',
          boxShadow: '5px 5px 0 rgba(20,20,20,0.35)',
          padding: to ? 0 : '10px 16px',
          fontFamily: "'JetBrains Mono', ui-monospace, monospace",
          fontWeight: 800,
          fontSize: to ? '11.5px' : '12.5px',
          letterSpacing: to ? '0.02em' : '0.05em',
          whiteSpace: to ? 'nowrap' : undefined,
          textTransform: 'uppercase',
          textAlign: 'center',
          maxWidth: 'min(320px, calc(100vw - 40px))',
        }}
      >
        {to ? (
          <Link
            to={to}
            onClick={() => setToast(null)}
            style={{ display: 'block', padding: '14px 12px', color: 'inherit', textDecoration: 'none', pointerEvents: 'auto' }}
          >
            {message}
          </Link>
        ) : (
          message
        )}
      </motion.div>
    </div>
  );
}
