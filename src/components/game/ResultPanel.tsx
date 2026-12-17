// The panel at the end of a game: Win (SOLVED / DONE) or Not solved
// (OUT OF TRIES / STUCK). Drawings "Win panel" and "Not solved panel".
// In the Android app, "Next game" or closing the panel (whichever comes first)
// is the break where a full-screen ad may show (utils/full/adsService.ts).
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Sheet from './Sheet';
import { claimFinishBreak } from './finishBreak';
import { useDoneIds } from './useDoneIds';
import ShareCardModal from '../ShareCardModal';
import type { ShareCardOptions } from '../../utils/shareCard';
import { GAME_META, GAME_ORDER, gamePath, type GameId } from '../../utils/gameMeta';
import type { Stars } from '../../utils/stars';
import { buildShareText, formatShareDate } from '../../utils/shareText';
import { doneIdsFor, loadDoneLog, nextUndone } from '../../utils/doneLog';
import { loadPlayLog, recordToday } from '../../utils/playLog';
import { currentStreak, type PlayLog } from '../../utils/playLogCore';
import { getTodayDateStr } from '../../utils/dailySeed';
import { pushOverlay } from '../../utils/overlayStack';
import { adAtBreak } from '../../utils/full/adsService';
import { isNativeApp } from '../../utils/platform';
import { AfterGameApp } from '../GetTheApp';

export type ResultSummary = {
  game: GameId;
  outcome: 'solved' | 'notSolved' | 'stuck' | 'done';
  stars: Stars;
  title: string;
  resultLine: string;
  answer?: ReactNode;
  bestAttempt?: string;
  /** Small text under the result line, e.g. the puzzle's explanation and source. */
  note?: ReactNode;
};

export interface ResultPanelProps {
  summary: ResultSummary;
  date: string;
  onClose: () => void;
  shareCard: Omit<ShareCardOptions, 'lines'>;
  secondary?: { label: string; onClick: () => void };
  /** A practice round: shared as "practice", no +1 and no next game. */
  practice?: boolean;
}

const TAGS: Record<ResultSummary['outcome'], { text: string; lime: boolean }> = {
  solved: { text: 'SOLVED', lime: true },
  notSolved: { text: 'OUT OF TRIES', lime: false },
  stuck: { text: 'STUCK', lime: false },
  done: { text: 'DONE', lime: true },
};

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

function StarIcon({ size }: { size: number }) {
  return (
    <svg className="yk-ic" viewBox="0 0 24 24" aria-hidden="true" style={{ width: size, height: size }}>
      <path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" />
    </svg>
  );
}

export default function ResultPanel({ summary, date, onClose, shareCard, secondary, practice = false }: ResultPanelProps) {
  const { game, outcome, stars, title, resultLine, answer, bestAttempt, note } = summary;
  const meta = GAME_META[game];
  const tag = TAGS[outcome];
  const lost = outcome === 'notSolved' || outcome === 'stuck';

  const [today] = useState(() => getTodayDateStr());
  const isPast = date !== today;
  const todayDone = useDoneIds(today);
  const dateDone = useDoneIds(date);
  const done = useMemo(
    () => (isPast ? doneIdsFor(loadPlayLog(), loadDoneLog(), date) : dateDone),
    [isPast, date, dateDone],
  );

  // Opening the panel records today's play (the page address no longer always
  // changes at the end of a game). It waits one tick so the game's own "played"
  // marks, written in the same render's effects, are in before it counts.
  const [playLog, setPlayLog] = useState<PlayLog>(() => loadPlayLog());
  useEffect(() => {
    const t = window.setTimeout(() => setPlayLog(recordToday()), 0);
    return () => window.clearTimeout(t);
  }, []);
  const streak = currentStreak(playLog, today);
  const plusOne = !lost && !isPast && !practice && todayDone[0] === game;

  const next = practice ? null : (nextUndone(GAME_ORDER, done, game) as GameId | null);
  const nextPath = next ? (isPast ? gamePath(next, date) : gamePath(next)) : null;
  const doneCount = GAME_ORDER.filter((id) => done.includes(id)).length;

  // The break: the first of "Next game", the second button or closing this panel, and only for a
  // game the player finished on this screen visit (finishBreak.ts), never for
  // one opened already finished or reopened with "See result".
  const navigate = useNavigate();
  const breakTaken = useRef(false);
  const takeBreak = (): Promise<boolean> => {
    if (breakTaken.current) return Promise.resolve(false);
    breakTaken.current = true;
    return claimFinishBreak() ? adAtBreak() : Promise.resolve(false);
  };
  const close = () => {
    void takeBreak();
    onClose();
  };
  // On the website "Next game" stays a plain link. In the app the next game
  // opens once the ad (if one shows) is closed; a second tap meanwhile does nothing.
  const leaving = useRef(false);
  const onNext = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!isNativeApp() || !nextPath) return;
    e.preventDefault();
    if (leaving.current) return;
    leaving.current = true;
    void takeBreak().then(() => navigate(nextPath));
  };
  // The second button ("Try again", "Next level", "Play again", "Practice
  // another") leaves this panel too, so it is the same break: the new round
  // starts once the ad (if one shows) is closed; a second tap meanwhile does nothing.
  const acting = useRef(false);
  const onSecondary = () => {
    if (!secondary || acting.current) return;
    acting.current = true;
    const run = secondary.onClick;
    void takeBreak().then(() => {
      acting.current = false;
      run();
    });
  };

  const [shareOpen, setShareOpen] = useState(false);
  useEffect(() => {
    if (!shareOpen) return;
    return pushOverlay(() => setShareOpen(false));
  }, [shareOpen]);

  const starsText = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  const { gameId, title: cardTitle, accentColor, footer } = shareCard;
  const shareOptions = useMemo<ShareCardOptions>(
    () => ({ gameId, title: cardTitle, accentColor, footer, lines: [starsText, resultLine] }),
    [gameId, cardTitle, accentColor, footer, starsText, resultLine],
  );
  // formatShareDate leaves text that is not a date as it is, so a practice
  // round's first line reads "Yodoku · ORDERLE · practice".
  const shareText = buildShareText({
    gameName: meta.name.toUpperCase(),
    date: practice ? 'practice' : date,
    stars,
    resultLine,
    streak,
  });

  return (
    <Sheet
      open
      onClose={close}
      kind="result"
      label={`${meta.name}: ${tag.text.toLowerCase()}`}
      style={{ '--yk-accent': meta.accent, '--yk-shadow': lost ? meta.accent : '#d9f24b' } as CSSProperties}
    >
      <span className={`yk-result__tag ${tag.lime ? 'yk-result__tag--lime' : 'yk-result__tag--white'}`}>{tag.text}</span>
      <div className="yk-result__body">
        <div className="yk-lbl yk-result__game">{meta.name}</div>
        <h2 className="yk-result__title">{title}</h2>
        <div className="yk-result__line">{resultLine}</div>
        {note !== undefined && <div className="yk-result__note">{note}</div>}

        {lost && (answer !== undefined || bestAttempt) && (
          <div className="yk-answer">
            {answer !== undefined && (
              <>
                <div className="yk-lbl" style={{ fontSize: 11 }}>The answer</div>
                <div className="yk-answer__value">{answer}</div>
              </>
            )}
            {bestAttempt && <div className="yk-answer__best">{bestAttempt}</div>}
          </div>
        )}

        <div className="yk-stars" role="img" aria-label={`${stars} of 3 stars`}>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={`yk-star${i === 1 ? ' yk-star--big' : ''}${i < stars ? '' : ' yk-star--empty'}`}
            >
              <StarIcon size={i === 1 ? 34 : 26} />
            </span>
          ))}
        </div>

        <div className="yk-streak">
          <span className="yk-streak__icon" aria-hidden="true">
            <svg className="yk-ic" viewBox="0 0 24 24">
              <path d="M12 3c1 3 4 5 4 9a4 4 0 0 1-8 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 0-8z" />
            </svg>
          </span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span className="yk-streak__main">{lost ? `Streak safe: ${days(streak)}` : `${days(streak)} in a row`}</span>
            <span className="yk-streak__sub">
              {lost
                ? 'Playing counts, winning is a bonus'
                : `${isPast ? formatShareDate(date) : 'Today'}: ${doneCount} of 7 done`}
            </span>
          </span>
          {plusOne && <span className="yk-streak__plus">+1</span>}
        </div>

        <div className="yk-daybar" aria-label={`${doneCount} of 7 games done`} role="img">
          {GAME_ORDER.map((id) => (
            <span key={id} className={done.includes(id) ? 'is-done' : undefined} />
          ))}
        </div>

        {next && nextPath && (
          <Link to={nextPath} onClick={onNext} className="yk-btn yk-btn--lime yk-btn--big">
            Next game: {GAME_META[next].name}
            <svg className="yk-ic" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </Link>
        )}
        {secondary && (
          <button type="button" className="yk-btn" style={{ marginTop: 10 }} onClick={onSecondary}>
            {secondary.label}
          </button>
        )}
        <div className="yk-row">
          <button type="button" className="yk-btn" onClick={() => setShareOpen(true)}>
            <svg className="yk-ic" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3v12M7 8l5-5 5 5M5 14v6h14v-6" />
            </svg>
            Share
          </button>
          <Link to="/" className="yk-btn">
            <svg className="yk-ic" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 11l8-7 8 7v9h-5v-6h-6v6H4z" />
            </svg>
            Today
          </Link>
        </div>
        {/* Website only, once the app is public (APP_ON_PLAY in utils/appLink.ts). */}
        {!isNativeApp() && <AfterGameApp />}
      </div>
      {/* Inside the sheet, so its buttons are part of the dialog for Tab. */}
      <ShareCardModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        options={shareOptions}
        shareText={shareText}
      />
    </Sheet>
  );
}
