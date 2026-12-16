import { useState, useEffect, useCallback, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  type OrderleState,
  initOrderleState,
  orderleFeedback,
  isOrderleWin,
} from '../utils/orderleLogic';
import { orderleDaily } from '../utils/bankDaily';
import { playableDate } from '../utils/calendar';
import { markPlayed } from '../utils/dailyProgress';
import { getTodayDateStr } from '../utils/dailySeed';
import { loadResume, saveResume } from '../utils/gameResume';
import ResumeBanner from '../components/ResumeBanner';
import { ArchiveGate } from '../components/ArchiveGate';
import { useSoundOnRise } from '../utils/sound';
import GameScreen from '../components/game/GameScreen';
import ResultPanel, { type ResultSummary } from '../components/game/ResultPanel';
import HowToPlaySheet, { useHelp } from '../components/game/HowToPlaySheet';
import { markDone } from '../utils/doneLog';
import { hasOverlay } from '../utils/overlayStack';
import { starsOrderle } from '../utils/stars';
import { formatShareDate } from '../utils/shareText';

type OrderleSaved = {
  idx: number;
  current: number[];
  attempts: number;
  history: OrderleState['history'];
  won: boolean;
  over: boolean;
};

interface RoundProps {
  /** Today's puzzle, a past one from the calendar, or a random practice one. */
  kind: 'daily' | 'archive' | 'practice';
  date: string;
  onPractice: () => void;
}

// A past puzzle keeps its own saved game, so it can never replace today's.
const RESUME_KEY = { daily: 'orderle', archive: 'orderle-archive' };

const HELP_STEPS: [ReactNode, ReactNode, ReactNode] = [
  'Read the topic on the card.',
  <>
    Tap two tiles to swap them.
    <span style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }} aria-hidden="true">
      <span className="yk-mini">Steam train</span>
      <svg className="yk-ic" viewBox="0 0 24 24"><path d="M4 9h16l-4-4M20 15H4l4 4" /></svg>
      <span className="yk-mini" style={{ background: '#d9f24b' }}>Pyramids</span>
    </span>
  </>,
  'Every swap is one try. A green dot means that tile is in the right spot. An amber ↑ on a tile means it belongs earlier in the list, an amber ↓ means it belongs later.',
];

const HELP_STARS = [
  { label: 'Fewest swaps possible', value: '3 stars' },
  { label: 'One swap more', value: '2 stars' },
  { label: 'Any other win', value: '1 star' },
];

const greens = (fb: OrderleState['history'][number]) => fb.filter((f) => f.state === 'green').length;

function startRound(kind: RoundProps['kind'], date: string) {
  const pick = kind === 'practice' ? orderleDaily.practice(date) : orderleDaily.forDate(date);
  const state = initOrderleState(pick.item, pick.idx);
  let resumed = false;
  if (kind !== 'practice') {
    const saved = loadResume<OrderleSaved>(RESUME_KEY[kind], date);
    if (saved && saved.idx === pick.idx && Array.isArray(saved.current)) {
      state.current = saved.current;
      state.attempts = saved.attempts;
      state.history = saved.history;
      state.won = saved.won;
      state.over = saved.over;
      resumed = !saved.over && saved.attempts > 0;
    }
  }
  return { pick, state, resumed };
}

function OrderleGame() {
  const [params] = useSearchParams();
  // Fixed while the page is open: a game started before midnight stays that game.
  const [today] = useState(() => getTodayDateStr());
  const [practiceRound, setPracticeRound] = useState(0);
  const date = playableDate(params.get('date'), orderleDaily.start, today);
  const kind = practiceRound > 0 ? 'practice' : date === today ? 'daily' : 'archive';
  return (
    <OrderleRound
      key={`${kind}-${date}-${practiceRound}`}
      kind={kind}
      date={kind === 'practice' ? today : date}
      onPractice={() => {
        setPracticeRound((n) => n + 1);
        window.scrollTo(0, 0);
      }}
    />
  );
}

function OrderleRound({ kind, date, onPractice }: RoundProps) {
  const [{ pick, state: firstState, resumed }] = useState(() => startRound(kind, date));
  const [state, setState] = useState<OrderleState>(firstState);
  // The panel shows whenever the game is over (also on reopening it); closing
  // it leaves the finished board on screen, read-only.
  const [panelClosed, setPanelClosed] = useState(false);
  const { helpOpen, openHelp, closeHelp } = useHelp('orderle');

  useEffect(() => {
    if (state.won && kind === 'daily') markPlayed('orderle', date);
  }, [state.won, kind, date]);
  // Over, solved or not, counts as done for that day (a past day marks that day).
  useEffect(() => {
    if (state.over && kind !== 'practice') markDone('orderle', date);
  }, [state.over, kind, date]);
  useSoundOnRise(Number(state.won), 'win');
  useSoundOnRise(Number(state.over && !state.won), 'bad');

  // Persist in-progress state so leaving the site never resets the board.
  useEffect(() => {
    if (kind === 'practice') return;
    saveResume<OrderleSaved>(RESUME_KEY[kind], date, {
      idx: pick.idx,
      current: state.current,
      attempts: state.attempts,
      history: state.history,
      won: state.won,
      over: state.over,
    });
  }, [kind, date, state, pick]);

  const handleTileClick = useCallback((i: number) => {
    setState(prev => {
      if (prev.over) return prev;
      if (prev.selected === -1) {
        return { ...prev, selected: i };
      }
      if (prev.selected === i) {
        return { ...prev, selected: -1 };
      }
      // commit swap
      const current = [...prev.current];
      const from = prev.selected;
      const to = i;
      [current[from], current[to]] = [current[to], current[from]];
      const attempts = prev.attempts + 1;
      const fb = orderleFeedback(current, prev.answer);
      const history = [...prev.history, fb];
      const won = isOrderleWin(fb);
      const over = won || attempts >= prev.maxAttempts;
      return { ...prev, current, attempts, history, won, over, selected: -1 };
    });
  }, []);

  // Physical keys: Escape drops the picked tile, arrows swap it with a neighbour.
  // Nothing while a sheet or panel is open (Escape closes that) or with
  // Ctrl/Meta/Alt held.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (hasOverlay() || e.ctrlKey || e.metaKey || e.altKey) return;
      if (state.over) return;
      if (e.key === 'Escape') {
        setState(prev => ({ ...prev, selected: -1 }));
        return;
      }
      if (state.selected === -1) return;
      if (e.key === 'ArrowLeft' && state.selected > 0) {
        handleTileClick(state.selected - 1);
      } else if (e.key === 'ArrowRight' && state.selected < state.current.length - 1) {
        handleTileClick(state.selected + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, handleTileClick]);

  const puzzle = pick.item;
  const lastFb = state.history[state.history.length - 1] || null;
  const total = state.current.length;
  const triesLeft = state.maxAttempts - state.attempts;
  // What the old results card explained: why this order, the fewest swaps, the source.
  const note = (
    <>
      {puzzle.reveal && <p>{puzzle.reveal}</p>}
      <p>Fewest swaps possible: {state.optimal}</p>
      {puzzle.citation && (
        <a href={puzzle.citation} target="_blank" rel="noopener">Source</a>
      )}
    </>
  );

  const summary: ResultSummary = state.won
    ? {
        game: 'orderle',
        outcome: 'solved',
        stars: starsOrderle(true, state.attempts, state.optimal),
        title: state.attempts === state.optimal ? 'Perfect order' : 'In order',
        resultLine: `Solved in ${state.attempts} of ${state.maxAttempts} tries`,
        note,
      }
    : {
        game: 'orderle',
        outcome: 'notSolved',
        stars: starsOrderle(false, state.attempts, state.optimal),
        title: 'So close',
        resultLine: 'Not solved',
        answer: (
          <ol className="yk-oanswer">
            {state.answer.map((id) => <li key={id}>{state.labels[id]}</li>)}
          </ol>
        ),
        bestAttempt: `${state.history.reduce((best, fb) => Math.max(best, greens(fb)), 0)} of ${total} in the right spot`,
        note,
      };

  return (
    <>
      <GameScreen
        game="orderle"
        date={date}
        puzzle={`${kind}-${pick.num}`}
        finished={state.over}
        cardTag={puzzle.category || 'ORDERLE'}
        card={
          <>
            <div className="yk-card__sub">Put these in order, first to last</div>
            <div className="yk-card__main">{puzzle.rule}</div>
            {kind !== 'daily' && (
              <div className="yk-lbl" style={{ fontSize: 11, marginTop: 8 }}>
                {kind === 'practice' ? 'Practice puzzle' : `Puzzle of ${formatShareDate(date)}`}
              </div>
            )}
          </>
        }
        status="Tap two tiles to swap them"
        pill={`${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left`}
        feedback={null}
        onHelp={openHelp}
        adSlot={state.over ? 'orderle-results' : undefined}
      >
        {resumed && <ResumeBanner date={`${state.attempts} swap${state.attempts === 1 ? '' : 's'} in`} accent="var(--ol-lime)" />}
        <div className="yk-orows">
          {state.current.map((id, i) => {
            const selected = i === state.selected;
            const fb = lastFb?.[i];
            const right = fb?.state === 'green';
            // While playing, a tile in the wrong spot says which way it belongs.
            const arrow = !state.over && fb && !right ? fb.arrow : null;
            return (
              <div key={i} className="yk-orow">
                <span className="yk-onum" aria-hidden="true">{i + 1}</span>
                <button
                  type="button"
                  className={`yk-otile${selected ? ' is-selected' : ''}`}
                  data-yk-tile
                  onClick={() => handleTileClick(i)}
                  disabled={state.over}
                  aria-pressed={selected}
                >
                  <span>{state.labels[id]}</span>
                  {selected ? (
                    <span className="yk-oswap">SWAP</span>
                  ) : arrow ? (
                    <span
                      className="yk-oarrow"
                      role="img"
                      aria-label={arrow === 'earlier' ? 'belongs earlier' : 'belongs later'}
                    >
                      {arrow === 'earlier' ? '↑' : '↓'}
                    </span>
                  ) : fb ? (
                    <span
                      className={`yk-odot${right ? ' is-right' : ''}`}
                      role="img"
                      aria-label={right ? 'in the right spot' : 'not in the right spot'}
                    />
                  ) : null}
                </button>
              </div>
            );
          })}
        </div>
        {lastFb && (
          <div className="yk-oafter">
            <span className="yk-odot is-right" aria-hidden="true" />
            <span>After your last swap: {greens(lastFb)} of {total} are in the right spot</span>
          </div>
        )}
        {state.over && panelClosed ? (
          <button type="button" className="yk-btn yk-btn--lime" style={{ marginTop: 16 }} onClick={() => setPanelClosed(false)}>
            See result
          </button>
        ) : (
          <p className="yk-onote">Every swap is one try and is checked at once.</p>
        )}
      </GameScreen>

      {state.over && !panelClosed && (
        <ResultPanel
          summary={summary}
          date={date}
          onClose={() => setPanelClosed(true)}
          shareCard={{ gameId: `orderle-${pick.num}`, title: 'ORDERLE', accentColor: '#39c96b' }}
          secondary={{ label: 'Practice another', onClick: onPractice }}
          practice={kind === 'practice'}
        />
      )}
      <HowToPlaySheet game="orderle" open={helpOpen} onClose={closeHelp} steps={HELP_STEPS} stars={HELP_STARS} />
    </>
  );
}

// A puzzle older than 7 days is in the paid library: the gate decides before the
// board starts.
export default function OrderlePage() {
  return (
    <ArchiveGate game="ORDERLE" todayPath="/orderle/play">
      <OrderleGame />
    </ArchiveGate>
  );
}
