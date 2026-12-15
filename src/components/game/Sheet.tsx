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

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Tab and Shift+Tab go round the sheet's own buttons and links, never behind it. */
function keepFocusInside(box: HTMLElement, e: KeyboardEvent): void {
  const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
  const active = document.activeElement;
  if (items.length === 0) {
    e.preventDefault();
    box.focus({ preventScroll: true });
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  if (!box.contains(active)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  } else if (e.shiftKey && (active === first || active === box)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

export default function Sheet({ open, onClose, kind, label, className = '', style, children }: SheetProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const close = useEffectEvent(() => onClose());

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    boxRef.current?.focus({ preventScroll: true });
    const pop = pushOverlay(() => close());
    // Capture phase, so this runs before any game's own key listener. Escape
    // closes only the top sheet and goes no further; Tab stays in the top sheet
    // (the last one in the page).
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeTopOverlay();
        return;
      }
      const box = boxRef.current;
      if (e.key !== 'Tab' || !box) return;
      const sheets = document.querySelectorAll('[data-yk-sheet]');
      if (sheets[sheets.length - 1] === box) keepFocusInside(box, e);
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
