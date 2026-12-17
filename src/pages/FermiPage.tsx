import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  type FermiState,
  type FermiGuess,
  initFermiState,
  fermiFeedback,
  fermiScale,
  formatNumber,
} from '../utils/fermiLogic';
import { readNumber } from '../utils/numberInput';
import { fermiDaily } from '../utils/bankDaily';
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
import { useFeedback } from '../components/game/useFeedback';
import { markDone } from '../utils/doneLog';
import { hasOverlay } from '../utils/overlayStack';
import { starsFermi } from '../utils/stars';
import { formatShareDate } from '../utils/shareText';
import './FermiPage.css';

type FermiSaved = {
  idx: number;
  guesses: FermiGuess[];
  attempts: number;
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
const RESUME_KEY = { daily: 'fermi', archive: 'fermi-archive' };

const MARK_COLORS = { green: '#39c96b', yellow: '#ffc93c', orange: '#ff6b35', red: '#ff4d4d' };

const HELP_STEPS: [ReactNode, ReactNode, ReactNode] = [
  'Read the question. Every day it asks for a real quantity, like how far the Moon is.',
  'Tap in your best guess with the number pad. Use thousand, million or billion for big numbers. You have 6 tries, and a guess within 5% wins.',
  <>
    After each guess, the arrow says go Higher or Lower, and the colour says how far off you are:
    <span className="yk-fkey" aria-hidden="true">
      <span><i style={{ background: MARK_COLORS.green }} />within 5%</span>
      <span><i style={{ background: MARK_COLORS.yellow }} />within 2×</span>
      <span><i style={{ background: MARK_COLORS.orange }} />within 10×</span>
      <span><i style={{ background: MARK_COLORS.red }} />way off</span>
    </span>
    <span style={{ display: 'block', marginTop: 8 }}>The orange band shows where the answer can still be.</span>
  </>,
];

const HELP_STARS = [
  { label: '1–2 guesses', value: '3 stars' },
  { label: '3–4 guesses', value: '2 stars' },
  { label: '5–6 guesses', value: '1 star' },
];

// Number pad: three short rows, so the typed number stays above it on a small phone. Typing a size
// word replaces the one before it.
const PAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '.', '⌫', ' thousand', ' million', ' billion'];
const MAX_TYPED = 22;
const ENDS_IN_WORD = /[a-z]$/i;

/** "12.5" -> "12.5", 0.073 -> "7.3": a percentage short enough for a line. */
function percentOff(guess: number, answer: number): string {
  const pct = Math.abs(guess / answer - 1) * 100;
  if (pct >= 100) return Math.round(pct).toLocaleString('en-US');
  return String(Math.round(pct * 10) / 10);
}

function startRound(kind: RoundProps['kind'], date: string) {
  const pick = kind === 'practice' ? fermiDaily.practice(date) : fermiDaily.forDate(date);
  const state = initFermiState(pick.item);
  let resumed = false;
  if (kind !== 'practice') {
    const saved = loadResume<FermiSaved>(RESUME_KEY[kind], date);
    if (saved && saved.idx === pick.idx && Array.isArray(saved.guesses)) {
      // Feedback is worked out again, so older saves get the new wording too.
      state.guesses = saved.guesses.map(({ guess }) => ({ guess, fb: fermiFeedback(guess, pick.item.answer) }));
      state.attempts = saved.attempts;
      state.won = saved.won;
      state.over = saved.over;
      resumed = !saved.over && saved.attempts > 0;
    }
  }
  return { pick, state, resumed };
}

/** "300,000 (300 thousand)": every digit, plus words for the big ones. */
function spellOut(n: number): string {
  if (n < 1000) return formatNumber(n);
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 2 })} (${formatNumber(n)})`;
}

function FermiGame() {
  const [params] = useSearchParams();
  // Fixed while the page is open: a game started before midnight stays that game.
  const [today] = useState(() => getTodayDateStr());
  const [practiceRound, setPracticeRound] = useState(0);
  const date = playableDate(params.get('date'), fermiDaily.start, today);
  const kind = practiceRound > 0 ? 'practice' : date === today ? 'daily' : 'archive';
  return (
    <FermiRound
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

function FermiRound({ kind, date, onPractice }: RoundProps) {
  const [{ pick, state: firstState, resumed }] = useState(() => startRound(kind, date));
  const [state, setState] = useState<FermiState>(firstState);
  const [inputVal, setInputVal] = useState('');
  // The panel shows whenever the game is over (also on reopening it); closing
  // it leaves the finished board on screen.
  const [panelClosed, setPanelClosed] = useState(false);
  const { helpOpen, openHelp, closeHelp } = useHelp('fermi');
  const { feedback, say } = useFeedback();
  const typedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.won && kind === 'daily') markPlayed('fermi', date);
  }, [state.won, kind, date]);
  // Over, solved or not, counts as done for that day (a past day marks that day).
  useEffect(() => {
    if (state.over && kind !== 'practice') markDone('fermi', date);
  }, [state.over, kind, date]);
  useSoundOnRise(Number(state.won), 'win');
  useSoundOnRise(Number(state.over && !state.won), 'bad');

  // Persist in-progress guesses so leaving the site never resets the puzzle.
  useEffect(() => {
    if (kind === 'practice') return;
    saveResume<FermiSaved>(RESUME_KEY[kind], date, {
      idx: pick.idx,
      guesses: state.guesses,
      attempts: state.attempts,
      won: state.won,
      over: state.over,
    });
  }, [kind, date, state, pick]);

  // A new guess row pushes the typed number down: keep it in view.
  useEffect(() => {
    if (state.guesses.length > 0) typedRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [state.guesses.length]);

  const type = useCallback((key: string) => {
    setInputVal((prev) => {
      if (key === '⌫') return prev.replace(/(\s*[a-z]+|.)$/i, '');
      if (key.length > 1) {
        // A size word: only after a number, and it replaces an earlier one.
        const base = prev.replace(/\s*[a-z]+$/i, '');
        return /\d$/.test(base) ? base + key : prev;
      }
      if (prev.length >= MAX_TYPED || ENDS_IN_WORD.test(prev)) return prev;
      return prev + key;
    });
  }, []);

  const submit = useCallback(() => {
    if (state.over) return;
    const v = readNumber(inputVal);
    if (v === null) {
      say('Not a number', 'bad');
      return;
    }
    if (v <= 0) {
      say('Enter a number above zero', 'bad');
      return;
    }

    const fb = fermiFeedback(v, pick.item.answer);
    const guess: FermiGuess = { guess: v, fb };
    setState(prev => {
      if (prev.over) return prev;
      const attempts = prev.attempts + 1;
      const won = fb.win;
      const over = won || attempts >= prev.maxAttempts;
      return {
        ...prev,
        guesses: [...prev.guesses, guess],
        attempts,
        won,
        over,
      };
    });
    setInputVal('');
  }, [state.over, inputVal, pick, say]);

  // Physical keys: digits, point and comma type, Backspace deletes, Enter
  // guesses. Nothing while a sheet or panel is open or with Ctrl/Meta/Alt held.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (hasOverlay() || e.ctrlKey || e.metaKey || e.altKey) return;
      if (state.over) return;
      if (/^[0-9.,]$/.test(e.key)) {
        // A comma stays a comma: readNumber decides what "1,500" means.
        type(e.key);
      } else if (e.key === 'Backspace') {
        type('⌫');
      } else if (e.key === 'Enter') {
        // On a button or link, Enter belongs to that control (help, back, a pad key).
        const t = e.target;
        if (t instanceof Element && t.closest('button, a, input, textarea, select, summary, [role="button"]')) return;
        e.preventDefault();
        submit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.over, type, submit]);

  const puzzle = pick.item;
  const answer = puzzle.answer;
  const unit = puzzle.units ? ` ${puzzle.units}` : '';
  const triesLeft = state.maxAttempts - state.attempts;
  const typed = readNumber(inputVal);
  // Plain digits are shown as the number the game will read ("7000000" = 7 million).
  const readsAs = typed !== null && typed > 0 && /^[\d.,\s]+$/.test(inputVal) ? spellOut(typed) : '';
  const reads = readsAs !== inputVal ? readsAs : '';

  const scale = state.guesses.length > 0 ? fermiScale(state.guesses, state.over ? answer : undefined) : null;
  // Log positioning, as the old chart: the same share of the track per power of ten.
  const pos = (x: number) => scale
    ? Math.max(2, Math.min(98, (Math.log10(x / scale.min) / Math.log10(scale.max / scale.min)) * 100))
    : 0;

  // The band's own range in words, rounded outward to two figures so it stays honest and short.
  const two = (x: number, up: boolean) => {
    const p = Number(`1e${Math.floor(Math.log10(x)) - 1}`);
    return (up ? Math.ceil(x / p - 1e-9) : Math.floor(x / p + 1e-9)) * p;
  };
  const range = !scale || state.over ? ''
    : !scale.openLow && !scale.openHigh ? `Between ${formatNumber(two(scale.low, false))} and ${formatNumber(two(scale.high, true))}`
    : !scale.openHigh ? `Less than ${formatNumber(two(scale.high, true))}`
    : !scale.openLow ? `More than ${formatNumber(two(scale.low, false))}`
    : '';

  const best = state.guesses.reduce<FermiGuess | null>((b, g) =>
    !b || Math.abs(Math.log(g.guess / answer)) < Math.abs(Math.log(b.guess / answer)) ? g : b, null);
  const note = (
    <>
      {state.won && <p>The answer: {formatNumber(answer)}{unit}.</p>}
      {puzzle.reveal && <p>{puzzle.reveal}</p>}
      {puzzle.citation && (
        <a href={puzzle.citation} target="_blank" rel="noopener">Source</a>
      )}
    </>
  );
  const guessWord = state.attempts === 1 ? 'guess' : 'guesses';
  const summary: ResultSummary = state.won
    ? {
        game: 'fermi',
        outcome: 'solved',
        stars: starsFermi(true, state.attempts),
        title: 'Spot on',
        resultLine: `Solved in ${state.attempts} of ${state.maxAttempts} ${guessWord}`,
        note,
      }
    : {
        game: 'fermi',
        outcome: 'notSolved',
        stars: 0,
        title: 'Not this time',
        resultLine: 'Not solved',
        answer: `${formatNumber(answer)}${unit}`,
        bestAttempt: best ? `Your best guess: ${formatNumber(best.guess)}, ${percentOff(best.guess, answer)}% off` : undefined,
        note,
      };

  return (
    <>
      <GameScreen
        game="fermi"
        date={date}
        puzzle={`${kind}-${pick.num}`}
        finished={state.over}
        cardTag={puzzle.category}
        card={
          <>
            <div className="yk-card__main">{puzzle.prompt}</div>
            {puzzle.units && <div className="yk-card__sub">Answer in {puzzle.units}</div>}
            {kind !== 'daily' && (
              <div className="yk-lbl" style={{ fontSize: 11, marginTop: 8 }}>
                {kind === 'practice' ? 'Practice puzzle' : `Puzzle of ${formatShareDate(date)}`}
              </div>
            )}
          </>
        }
        status="Within 5% wins"
        pill={`${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left`}
        feedback={feedback}
        onHelp={openHelp}
        deck={state.over ? undefined : (
          <div className="yk-fpad">
            {PAD_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                data-haptic
                className={`yk-fkey-btn${key.length > 1 ? ' is-word' : ''}${key === '⌫' ? ' is-back' : ''}`}
                aria-label={key === '⌫' ? 'Delete' : undefined}
                // A mouse click must not leave focus here, or Enter would press this key again.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => type(key)}
              >
                {key.trim()}
              </button>
            ))}
          </div>
        )}
        actions={state.over ? (panelClosed ? (
          <button type="button" className="yk-btn yk-btn--lime" style={{ flex: 1 }} onClick={() => setPanelClosed(false)}>
            See result
          </button>
        ) : undefined) : (
          <button type="button" data-haptic className="yk-btn yk-btn--lime" style={{ flex: 1 }} onClick={submit}>
            Guess
          </button>
        )}
        adSlot={state.over ? 'fermi-results' : undefined}
      >
        {resumed && <ResumeBanner date={`${state.attempts}/6 guesses in`} accent="var(--fm-orange)" />}
        <div className="yk-frows">
          {state.guesses.map((g, i) => (
            <div key={i} className="yk-frow" data-yk-guess>
              <span className="yk-fnum">{i + 1}</span>
              <span className="yk-fval">{formatNumber(g.guess)}</span>
              <span className="yk-fchip" style={{ background: MARK_COLORS[g.fb.color] }}>
                {g.fb.win ? 'Spot on ✓' : g.fb.direction === 'lower' ? 'Lower ↓' : 'Higher ↑'}
              </span>
              {!g.fb.win && (
                <span className="yk-fhow">
                  {g.fb.times} too {g.fb.direction === 'lower' ? 'high' : 'low'}
                </span>
              )}
            </div>
          ))}
        </div>
        {scale && (
          <div className="yk-fstrip" data-yk-strip>
            <div className="yk-fstrip__ends">
              <span>{formatNumber(scale.min)}{scale.openLow && !state.over ? ' or less' : ''}</span>
              <span className="yk-fstrip__range" data-yk-range={range ? '' : undefined}>{range}</span>
              <span>{formatNumber(scale.max)}{scale.openHigh && !state.over ? ' or more' : ''}</span>
            </div>
            <div className="yk-fstrip__track" role="img"
              aria-label={state.over ? 'Your guesses and the answer on a scale' : 'Your guesses, and the range where the answer can still be'}>
              {!state.over && (
                <span className="yk-fstrip__band" data-yk-band
                  style={{ left: `${pos(scale.low)}%`, width: `${Math.max(1, pos(scale.high) - pos(scale.low))}%` }} />
              )}
              {state.over && <span className="yk-fstrip__answer" data-yk-answer style={{ left: `${pos(answer)}%` }} />}
              {state.guesses.map((g, i) => (
                <span key={i} className="yk-fstrip__dot" data-yk-dot
                  style={{ left: `${pos(g.guess)}%`, background: MARK_COLORS[g.fb.color] }} />
              ))}
            </div>
          </div>
        )}
        {!state.over && (
          <div className="yk-ftyped" data-yk-typed ref={typedRef} aria-label="Your guess">
            {inputVal ? (
              <>
                <span className="yk-ftyped__val">{inputVal}</span>
                <span className="yk-fcaret" aria-hidden="true" />
                {reads && <span className="yk-ftyped__reads">= {reads}</span>}
              </>
            ) : (
              <>
                <span className="yk-fcaret" aria-hidden="true" />
                <span className="yk-ftyped__hint">e.g. 7 million</span>
              </>
            )}
          </div>
        )}
      </GameScreen>

      {state.over && !panelClosed && (
        <ResultPanel
          summary={summary}
          date={date}
          onClose={() => setPanelClosed(true)}
          shareCard={{ gameId: `fermi-${pick.num}`, title: 'FERMI', accentColor: '#ff6b35' }}
          secondary={{ label: 'Practice another', onClick: onPractice }}
          practice={kind === 'practice'}
        />
      )}
      <HowToPlaySheet game="fermi" open={helpOpen} onClose={closeHelp} steps={HELP_STEPS} stars={HELP_STARS} />
    </>
  );
}

// A puzzle older than 7 days is in the paid library: the gate decides before the
// board starts.
export default function FermiPage() {
  return (
    <ArchiveGate game="FERMI" todayPath="/fermi/play">
      <FermiGame />
    </ArchiveGate>
  );
}
