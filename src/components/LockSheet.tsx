// LockSheet.tsx — the lock on calendars: a small badge and the sheet a locked day opens.
// Website: past days are in the Yodoku app. App: they open with Yodoku Full.
// (The lock in front of a game board is components/ArchiveGate.tsx.)

import { motion, AnimatePresence } from 'framer-motion';
import { isNativeApp } from '../utils/platform';
import FullOffer from './FullOffer';
import { AppOnlyText, PlayButton } from './GetTheApp';

const mono = "'JetBrains Mono', ui-monospace, monospace";

/** Small dark chip shown on locked archive days. */
export function LockBadge() {
  return (
    <span
      style={{
        fontFamily: mono,
        fontSize: '10px',
        fontWeight: 800,
        letterSpacing: '0.06em',
        background: '#1E2028',
        color: '#d9f24b',
        border: '2px solid #141414',
        borderRadius: '4px',
        padding: '3px 9px',
        whiteSpace: 'nowrap',
        flexShrink: 0,
      }}
    >
      {isNativeApp() ? '🔒 FULL' : '🔒 APP'}
    </span>
  );
}

/** The unlock sheet — one small modal, no dead ends. */
export function LockSheet({
  open,
  onClose,
  context,
}: {
  open: boolean;
  onClose: () => void;
  context?: string;
}) {
  const full = isNativeApp(); // the app sells Yodoku Full; the website points to the app
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 flex items-center justify-center"
          style={{ background: 'rgba(20,20,20,0.6)', zIndex: 1000 }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            initial={{ y: 24, opacity: 0, scale: 0.97 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 24, opacity: 0, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            style={{
              maxWidth: 430,
              width: 'calc(100% - 40px)',
              background: '#ffffff',
              border: '2.5px solid #141414',
              borderRadius: '16px',
              boxShadow: '8px 8px 0 #141414',
              padding: '24px 22px',
              textAlign: 'center',
              fontFamily: 'Bahnschrift, "Segoe UI", system-ui, sans-serif',
              color: '#141414',
            }}
          >
            <div style={{ fontSize: 34, lineHeight: 1.1 }}>🔒</div>
            {full ? (
              <>
                <h4 style={{ margin: '10px 0 6px', fontSize: 19 }}>This day is in Yodoku Full</h4>
                <FullOffer compact />
              </>
            ) : (
              <>
                <AppOnlyText game={context} />
                <PlayButton />
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              style={{
                display: 'inline-block',
                width: '100%',
                textAlign: 'center',
                cursor: 'pointer',
                border: '2.5px solid #141414',
                borderRadius: '10px',
                padding: '11px 16px',
                fontWeight: 800,
                fontSize: 14,
                background: 'transparent',
                color: '#141414',
                marginTop: 10,
                fontFamily: 'inherit',
              }}
            >
              Not now
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
