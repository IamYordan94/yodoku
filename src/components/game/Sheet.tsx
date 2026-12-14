// A pop-up over the game: a bottom sheet (help) or a centred card (result).
// While open it dims the screen and sits on the overlay stack, so the phone's
// Back button (NativeShell) and Escape close this sheet and nothing else.
import { useEffect, useEffectEvent, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { closeTopOverlay, pushOverlay } from '../../utils/overlayStack';
import './game.css';

export interface SheetProps {
  open: boolean;
  /** Must really close the sheet: Back and Escape take it off the stack first. */
  onClose: () => void;
  kind: 'help' | 'result';
  label?: string;
  className?: string;
  /** Set on the dimmed layer, e.g. CSS variables the content uses. */
  style?: CSSProperties;
  children: ReactNode;
}

export default function Sheet({ open, onClose, kind, label, className = '', style, children }: SheetProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const close = useEffectEvent(() => onClose());

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    boxRef.current?.focus({ preventScroll: true });
    const pop = pushOverlay(() => close());
    // Capture phase, so this runs before any game's own key listener; only the
    // top sheet closes, and the key goes no further.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      closeTopOverlay();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      pop();
      if (before && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className={`yk-sheet-backdrop yk-sheet-backdrop--${kind}`} style={style} onClick={onClose}>
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-yk-sheet={kind}
        tabIndex={-1}
        className={`yk-sheet yk-sheet--${kind} ${className}`.trim()}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
