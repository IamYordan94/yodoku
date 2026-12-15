// "How to play": opens by itself the first time a game is played, then only
// from the ? button (spec rule 8).
import { useCallback, useState, type CSSProperties, type ReactNode } from 'react';
import Sheet from './Sheet';
import { GAME_META, type GameId } from '../../utils/gameMeta';
import { helpSeen, markHelpSeen } from '../../utils/doneLog';

// eslint-disable-next-line react-refresh/only-export-components -- the hook belongs with its sheet (plan, Task 2)
export function useHelp(game: GameId): { helpOpen: boolean; openHelp(): void; closeHelp(): void } {
  const [helpOpen, setHelpOpen] = useState(() => !helpSeen(game));
  const openHelp = useCallback(() => setHelpOpen(true), []);
  const closeHelp = useCallback(() => {
    markHelpSeen(game);
    setHelpOpen(false);
  }, [game]);
  return { helpOpen, openHelp, closeHelp };
}

export interface HowToPlaySheetProps {
  game: GameId;
  open: boolean;
  onClose: () => void;
  steps: [ReactNode, ReactNode, ReactNode];
  stars: { label: string; value: string }[];
}

export default function HowToPlaySheet({ game, open, onClose, steps, stars }: HowToPlaySheetProps) {
  const meta = GAME_META[game];
  return (
    <Sheet
      open={open}
      onClose={onClose}
      kind="help"
      label={`How to play ${meta.name}`}
      style={{ '--yk-accent': meta.accent } as CSSProperties}
    >
      <div className="yk-help__handle" aria-hidden="true" />
      <div className="yk-lbl">How to play</div>
      <div className="yk-help__head">
        <h2 className="yk-help__name">{meta.name}</h2>
        <span className="yk-help__bar" aria-hidden="true" />
      </div>
      <ol className="yk-help__steps">
        {steps.map((step, i) => (
          <li key={i} className="yk-help__step">
            <span className="yk-help__no" aria-hidden="true">{i + 1}</span>
            <div className="yk-help__text">{step}</div>
          </li>
        ))}
      </ol>
      {stars.length > 0 && (
        <div className="yk-help__stars">
          <div className="yk-lbl" style={{ marginBottom: 6 }}>Stars</div>
          {stars.map((row) => (
            <div key={row.label} className="yk-help__star-row">
              <span>{row.label}</span>
              <b>{row.value}</b>
            </div>
          ))}
        </div>
      )}
      <button type="button" className="yk-btn yk-btn--lime yk-btn--big" style={{ marginTop: 18 }} onClick={onClose}>
        Got it, let&rsquo;s play
      </button>
      <p className="yk-help__note">Open this again any time with the ? button.</p>
    </Sheet>
  );
}
