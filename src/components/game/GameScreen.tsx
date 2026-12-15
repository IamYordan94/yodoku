// The one game screen every game uses (design note, "The shared game screen"):
// top bar (app only), status row, question card, the board, and the bottom
// deck with the feedback strip just above it.
//
// In the app it fills the phone screen: the middle scrolls and the deck stays
// at the bottom. On the website it is part of the page, inside the game's own
// header, and the ? button sits at the right end of the status row.
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import FeedbackStrip from './FeedbackStrip';
import AdSlot from '../AdSlot';
import { useDoneIds } from './useDoneIds';
import { leaveGameScreen, notePlay, showPuzzle } from './finishBreak';
import type { Feedback } from './useFeedback';
import { GAME_META, GAME_ORDER, gameNumber, type GameId } from '../../utils/gameMeta';
import { isNativeApp } from '../../utils/platform';
import './game.css';

export interface GameScreenProps {
  game: GameId;
  date: string;
  /** Names the puzzle on screen (its day, level, ladder or practice round): finishBreak.ts. */
  puzzle: string;
  /** The puzzle on screen is over (its result panel may show). */
  finished: boolean;
  cardTag: string;
  card: ReactNode;
  status: ReactNode;
  pill: ReactNode;
  feedback: Feedback | null;
  onHelp: () => void;
  deck?: ReactNode;
  actions?: ReactNode;
  /** Website only: an ad placement in the page flow, directly under the board. */
  adSlot?: string;
  children: ReactNode;
}

function HelpIcon() {
  return (
    <svg className="yk-ic" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5V14M12 17.5v.01" />
    </svg>
  );
}

export default function GameScreen({
  game, date, puzzle, finished, cardTag, card, status, pill, feedback, onHelp, deck, actions, adSlot, children,
}: GameScreenProps) {
  const app = isNativeApp();
  const meta = GAME_META[game];
  const done = useDoneIds(date);
  const boardRef = useRef<HTMLDivElement>(null);

  // The ad break after a finished game (app only): which puzzle is on screen,
  // and every tap or key while it is not over yet (finishBreak.ts). Capture
  // phase, so the move that finishes the game is noted before it lands.
  useEffect(() => {
    if (app) showPuzzle(puzzle, finished);
  }, [app, puzzle, finished]);
  useEffect(() => {
    if (!app) return;
    const kinds = ['pointerdown', 'click', 'keydown'] as const;
    for (const k of kinds) window.addEventListener(k, notePlay, true);
    return () => {
      for (const k of kinds) window.removeEventListener(k, notePlay, true);
      leaveGameScreen();
    };
  }, [app]);

  // A wrong answer shakes the board; restart the animation for every new one.
  useEffect(() => {
    const el = boardRef.current;
    if (!el || !feedback || feedback.kind !== 'bad') return;
    el.classList.remove('yk-shake');
    void el.offsetWidth;
    el.classList.add('yk-shake');
  }, [feedback]);

  const hasDeck = deck !== undefined || actions !== undefined;

  return (
    <div
      className={`yk-game ${app ? 'yk-game--app' : 'yk-game--web'}`}
      style={{ '--yk-accent': meta.accent } as CSSProperties}
    >
      {app && (
        <header className="yk-topbar" data-yk-topbar>
          <div className="yk-topbar__row">
            <Link to="/" className="yk-sq" aria-label="Back to Today">
              <svg className="yk-ic" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </Link>
            <div className="yk-topbar__title">
              <h1 className="yk-topbar__name">{meta.name}</h1>
              <div className="yk-topbar__kind">Game {gameNumber(game)} of 7 · {meta.kind}</div>
            </div>
            <button type="button" className="yk-sq" aria-label="How to play" data-yk-help onMouseDown={(e) => e.preventDefault()} onClick={onHelp}>
              <HelpIcon />
            </button>
          </div>
          <div className="yk-progress" role="img" aria-label={`${GAME_ORDER.filter((id) => done.includes(id)).length} of 7 games done`}>
            {GAME_ORDER.map((id) => (
              <span key={id} className={done.includes(id) ? 'is-done' : id === game ? 'is-this' : undefined} />
            ))}
          </div>
        </header>
      )}

      <div className="yk-game__middle">
        <div className="yk-status">
          <div className="yk-status__left">{status}</div>
          <div className="yk-status__right">
            <span className="yk-pill">
              <span className="yk-pill__dot" aria-hidden="true" />
              {pill}
            </span>
            {!app && (
              <button type="button" className="yk-help-web" aria-label="How to play" data-yk-help onMouseDown={(e) => e.preventDefault()} onClick={onHelp}>
                <HelpIcon />
              </button>
            )}
          </div>
        </div>

        <section className="yk-card">
          <span className="yk-tag">{cardTag}</span>
          {card}
        </section>

        <div
          className="yk-board"
          data-yk-board
          ref={boardRef}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) e.currentTarget.classList.remove('yk-shake');
          }}
        >
          {children}
        </div>
        {/* Ads stay in the page, never inside a pop-up; never in the app. */}
        {!app && adSlot && (
          <div data-yk-ad={adSlot}>
            <AdSlot slot={adSlot} minHeight={110} />
          </div>
        )}
      </div>

      <div className={`yk-game__bottom${hasDeck ? '' : ' yk-game__bottom--empty'}`}>
        <FeedbackStrip feedback={feedback} />
        {hasDeck && (
          <div className="yk-deck" data-yk-deck>
            {deck}
            {actions !== undefined && <div className="yk-actions">{actions}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
