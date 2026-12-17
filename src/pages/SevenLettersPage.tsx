import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  type SevenLettersBoard,
  scoreWord,
  isPangram,
  tierFor,
  tierCutoffs,
  wordsToNextTier,
  TIER_LADDER,
} from '../utils/sevenLettersLogic';
import { playableDate } from '../utils/calendar';
import { playSound } from '../utils/sound';
import { getTodayDateStr } from '../utils/dailySeed';
import { lastDayOfBoard, sevenDaily, SEVEN_START } from '../utils/sevenDaily';
import { ArchiveGate } from '../components/ArchiveGate';
import { isNativeApp } from '../utils/platform';
import GameScreen from '../components/game/GameScreen';
import ResultPanel, { type ResultSummary } from '../components/game/ResultPanel';
import HowToPlaySheet, { useHelp } from '../components/game/HowToPlaySheet';
import { useFeedback } from '../components/game/useFeedback';
import { markDone } from '../utils/doneLog';
import { hasOverlay } from '../utils/overlayStack';
import { starsSeven } from '../utils/stars';
import { formatShareDate } from '../utils/shareText';
import './SevenLettersPage.css';

const STORAGE_KEY = 'yodoku_seven_letters';
const MAX_TYPED = 16;

// `done` is new: entries saved before it existed have only `foundWords` and still load.
interface SavedSevenState {
  [date: string]: { foundWords: string[]; done?: true };
}

function getSaved(date: string): { foundWords: string[]; done: boolean } {
  try {
    const s = localStorage.getItem(STORAGE_KEY);
    const data: SavedSevenState = s ? JSON.parse(s) : {};
    const entry = data[date];
    return { foundWords: Array.isArray(entry?.foundWords) ? entry.foundWords : [], done: entry?.done === true };
  } catch {
    return { foundWords: [], done: false };
  }
}

function saveEntry(date: string, foundWords: string[], done: boolean) {
  try {
    const s = localStorage.getItem(STORAGE_KEY);
    const data: SavedSevenState = s ? JSON.parse(s) : {};
    data[date] = done ? { foundWords, done: true } : { foundWords };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

const HELP_STEPS: [ReactNode, ReactNode, ReactNode] = [
  'Make words from the seven letters. Type with your keys or tap the letters, then press Enter. Words need at least 3 letters, and a letter can be used more than once.',
  'Every word must use the gold letter in the middle. Words you find show up as tags above the letters. Shuffle moves the outer six letters around and Delete removes the last letter.',
  'A word that uses all seven letters scores a bonus and gets a ★ on its tag. The rank card shows your rank and how far away the next one is. Press Done for today when you want to count the game; you can keep playing after.',
];

const HELP_STARS = [
  { label: 'Mastermind or Perfect', value: '3 stars' },
  { label: 'Great or Amazing', value: '2 stars' },
  { label: 'Good or Solid', value: '1 star' },
];

/** Enter and Space belong to a focused button, link or the like. Letters and Backspace always go to the game (no text boxes here). */
const yieldsToControl = (e: KeyboardEvent) =>
  (e.key === 'Enter' || e.key === ' ') && e.target instanceof Element
  && !!e.target.closest('button, a, input, textarea, select, summary, [role="button"]');

/** Loading and error states sit in a padded box with a way back (no layout header in the app). */
function State({ children }: { children: ReactNode }) {
  return (
    <div className="yk-sstate">
      {isNativeApp() && <Link to="/" className="yk-sstate__back">← Back</Link>}
      {children}
    </div>
  );
}

function ShuffleIcon() {
  return (
    <svg className="yk-ic" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 7h3.5c4 0 5.5 10 9.5 10H21M3 17h3.5c1.5 0 2.6-1.1 3.6-2.6M21 7h-5c-1.5 0-2.6 1.1-3.6 2.6M18 4l3 3-3 3M18 14l3 3-3 3" />
    </svg>
  );
}

function DeleteIcon() {
  return (
    <svg className="yk-ic" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7 6-7zM13 9.5l5 5M18 9.5l-5 5" />
    </svg>
  );
}

function shuffled<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function SevenLettersGame() {
  const [boards, setBoards] = useState<SevenLettersBoard[] | null>(null);
  const [board, setBoard] = useState<SevenLettersBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [outer, setOuter] = useState<string[]>([]);
  const [foundWords, setFoundWords] = useState<string[]>([]);
  // Done for today (or Mastermind reached): the panel shows, and closing it
  // leaves the board playable.
  const [done, setDone] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [boardNum, setBoardNum] = useState(0);
  const [searchParams] = useSearchParams();
  // Fixed while the page is open: a game started before midnight stays that game.
  const [today] = useState(() => getTodayDateStr());
  const oldLink = searchParams.get('board');
  const requested = searchParams.get('date') ?? (oldLink ? lastDayOfBoard(oldLink, today) : null);
  const date = playableDate(requested, SEVEN_START, today);
  const [practiceRound, setPracticeRound] = useState(0);
  const practice = practiceRound > 0;
  const archive = !practice && date !== today;
  const { helpOpen, openHelp, closeHelp } = useHelp('seven');
  const { feedback, say } = useFeedback();
  const typedRef = useRef<HTMLDivElement>(null);

  // Load board data
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/data/seven-boards.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!cancelled) setBoards(json.boards);
      } catch {
        if (!cancelled) setError('Could not load the daily board.');
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, []);

  // Pick the board for the day (or a random practice one) and restore progress
  useEffect(() => {
    if (!boards || boards.length === 0) return;
    const daily = sevenDaily(boards);
    const { num, item } = practiceRound > 0 ? daily.practice(today) : daily.forDate(date);
    setBoard(item);
    setBoardNum(num);
    setOuter(item.letters.filter((l) => l !== item.center));
    setInput('');
    // A word that is no longer on the list would push the score above 100%.
    const saved = practiceRound === 0 && date === today ? getSaved(today) : { foundWords: [], done: false };
    const kept = saved.foundWords.filter((w) => item.words.includes(w));
    setFoundWords(kept);
    // Mastermind or Perfect reached before the automatic finish existed still counts:
    // mark it done now, quietly (no panel pops up on load).
    const reachedBefore = !saved.done && practiceRound === 0 && date === today && kept.length > 0
      && kept.reduce((sum, w) => sum + scoreWord(w, item), 0) >= tierCutoffs(item.maxScore).genius;
    if (reachedBefore) {
      markDone('seven', today);
      saveEntry(today, kept, true);
    }
    setDone(saved.done || reachedBefore);
    setPanelOpen(saved.done);
  }, [boards, practiceRound, date, today]);

  const score = useMemo(
    () => (board ? foundWords.reduce((sum, w) => sum + scoreWord(w, board), 0) : 0),
    [foundWords, board]
  );
  const cutoffs = board ? tierCutoffs(board.maxScore) : { good: 0, solid: 0, great: 0, amazing: 0, genius: 0, queen: 0 };
  const tier = tierFor(score, cutoffs);
  const toNext = board ? wordsToNextTier(score, board) : null;

  // The player says "done" (or reaches Mastermind): count the game and show the panel.
  // A past day is counted for that day; practice is never counted. Only today's
  // board keeps a saved entry (a past day's progress is not saved at all).
  const finish = useCallback((words: string[]) => {
    setDone(true);
    setPanelOpen(true);
    if (practice) return;
    markDone('seven', date);
    if (!archive) saveEntry(today, words, true);
  }, [practice, archive, date, today]);

  const typeLetter = useCallback((ch: string) => {
    setInput((prev) => (prev.length < MAX_TYPED ? prev + ch : prev));
  }, []);

  const backspace = useCallback(() => setInput((prev) => prev.slice(0, -1)), []);

  const submit = useCallback(() => {
    if (!board) return;
    const w = input.trim().toLowerCase();
    setInput('');
    if (!w) return;
    if (w.length < 3) {
      say('Too short — at least 3 letters.', 'bad');
    } else if (!w.includes(board.center)) {
      say(`Missing the gold letter "${board.center.toUpperCase()}".`, 'bad');
    } else if ([...w].some((c) => !board.letters.includes(c))) {
      say(`"${w.toUpperCase()}" uses letters not on the board.`, 'bad');
    } else if (foundWords.includes(w)) {
      say(`Already found ${w.toUpperCase()}.`, 'bad');
    } else if (!board.words.includes(w)) {
      say(`"${w.toUpperCase()}" is not in our word list.`, 'bad');
    } else {
      const next = [...foundWords, w];
      const pts = scoreWord(w, board);
      setFoundWords(next);
      if (isPangram(w, board)) {
        playSound('win');
        say(`Pangram! ${w.toUpperCase()} +${pts}`, 'info');
      } else {
        say(`+${pts} — ${w.toUpperCase()}`, 'good');
      }
      const reached = score < cutoffs.genius && score + pts >= cutoffs.genius;
      if (reached) finish(next);
      else if (!practice && !archive) saveEntry(today, next, done);
    }
  }, [input, board, foundWords, score, cutoffs.genius, practice, archive, today, done, say, finish]);

  const shuffle = useCallback(() => {
    setOuter((prev) => {
      let next = shuffled(prev);
      for (let i = 0; i < 10 && next.join('') === prev.join(''); i++) next = shuffled(prev);
      return next;
    });
  }, []);

  // Physical keys. Nothing while a sheet or panel is open or with Ctrl/Meta/Alt held.
  // Enter on a focused button or link is that control's; letters and Backspace are the game's.
  useEffect(() => {
    if (!board) return;
    const onKey = (e: KeyboardEvent) => {
      if (hasOverlay() || e.ctrlKey || e.metaKey || e.altKey) return;
      if (yieldsToControl(e)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      } else if (e.key === 'Backspace') {
        backspace();
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        typeLetter(e.key.toLowerCase());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [board, submit, backspace, typeLetter]);

  // A long list of found words never hides the typed word below the deck.
  useEffect(() => {
    if (input.length > 0) typedRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [input.length]);

  // The board is chosen one step after the list arrives. Until then this is still
  // loading, not "Board not found".
  if (loading || (!error && !board && !!boards && boards.length > 0)) {
    return (
      <State>
        <span className="font-bold text-sm" style={{ color: '#5f5e5a' }}>Loading board...</span>
      </State>
    );
  }

  if (error || !board) {
    return (
      <State>
        <span className="font-bold text-sm" style={{ color: '#5f5e5a' }}>{error ?? 'Board not found.'}</span>
      </State>
    );
  }

  const sortedFound = [...foundWords].sort((a, b) => b.length - a.length || a.localeCompare(b));
  const missed = board.words.filter((w) => !foundWords.includes(w) && !board.rare?.includes(w));

  // The bar runs from the start of the current rank to the next one.
  const rungs = [0, ...TIER_LADDER.map((t) => cutoffs[t.key])];
  const upper = rungs.find((c) => c > score);
  const lower = [...rungs].reverse().find((c) => c <= score) ?? 0;
  const pct = upper === undefined ? 100 : Math.round(((score - lower) / Math.max(1, upper - lower)) * 100);

  const summary: ResultSummary = {
    game: 'seven',
    outcome: 'done',
    stars: starsSeven(tier),
    title: tier,
    resultLine: `${tier} · ${plural(score, 'point')} · ${plural(foundWords.length, 'word')}`,
    // Only from Mastermind up, on a daily board (as before): any earlier and a player could
    // reveal every word, close the panel and type them in.
    note: missed.length > 0 && !practice && !archive && score >= cutoffs.genius ? (
      <details className="yk-sanswers">
        <summary>Show the {plural(missed.length, 'word')} you missed</summary>
        <div className="yk-sanswers__list">
          {missed.map((w) => <span key={w} className="yk-sfound is-missed">{w}</span>)}
        </div>
      </details>
    ) : undefined,
  };

  const keep = (e: React.MouseEvent) => e.preventDefault();
  const tiles = [...outer.slice(0, 3), board.center, ...outer.slice(3)];
  // Letters in the typed word get a mark; beside the word, how many of the seven it uses,
  // or from 3 letters on a quiet reminder when the gold letter is missing.
  const used = new Set(input);
  const typedNote = input.length === 0 ? undefined
    : input.length >= 3 && !used.has(board.center) ? 'needs the gold letter'
    : `${tiles.filter((l) => used.has(l)).length} of 7 used`;
  const tag = practice ? 'PRACTICE BOARD' : `BOARD #${boardNum}`;

  return (
    <>
      <GameScreen
        game="seven"
        date={practice ? today : date}
        puzzle={`${practiceRound}-${board.id}`}
        finished={done}
        cardTag={tag}
        card={
          <>
            <div className="yk-card__main" data-yk-tier>{tier}</div>
            <div className="yk-sbar" role="img" aria-label={`${pct}% of the way to the next rank`}>
              <span style={{ width: `${pct}%` }} />
            </div>
            <div className="yk-slegend">
              {TIER_LADDER.map((t) => (
                <span key={t.key} className={score >= cutoffs[t.key] ? 'is-reached' : undefined}>{t.label}</span>
              ))}
            </div>
            {toNext ? (
              <p className="yk-snext">
                <b>{plural(toNext.words, 'word')}</b> to <strong>{toNext.label}</strong>
                <span> · {toNext.points} {toNext.points === 1 ? 'pt' : 'pts'} away</span>
              </p>
            ) : (
              <p className="yk-snext"><b>⭐ Perfect — every word found!</b></p>
            )}
            <p className="yk-sgold"><i aria-hidden="true" />Every word uses the gold letter</p>
            {archive && (
              <div className="yk-lbl" style={{ fontSize: 11, marginTop: 8 }}>
                Puzzle of {formatShareDate(date)}
              </div>
            )}
          </>
        }
        status={
          <button
            type="button"
            className={`yk-btn yk-sdone${done ? ' yk-btn--lime' : ''}`}
            onMouseDown={keep}
            onClick={() => (done ? setPanelOpen(true) : finish(foundWords))}
          >
            {done ? 'See result' : practice ? 'Done' : 'Done for today'}
          </button>
        }
        pill={`${score} pts`}
        feedback={feedback}
        onHelp={openHelp}
        deck={
          <div className="yk-stiles" role="group" aria-label="Letters">
            {tiles.map((l) => (
              <button
                key={l}
                type="button"
                data-haptic
                data-yk-letter
                className={`yk-stile${l === board.center ? ' is-gold' : ''}${used.has(l) ? ' is-used' : ''}`}
                data-used={used.has(l) ? '' : undefined}
                aria-label={`${l.toUpperCase()}${l === board.center ? ' (gold letter)' : ''}${used.has(l) ? ', in your word' : ''}`}
                // A mouse click must not leave focus here, or typing would stop working.
                onMouseDown={keep}
                onClick={() => typeLetter(l)}
               
              >
                {l.toUpperCase()}
              </button>
            ))}
          </div>
        }
        actions={
          <>
            <button type="button" className="yk-btn yk-sact yk-sact--icon" aria-label="Shuffle letters" onMouseDown={keep} onClick={shuffle}>
              <ShuffleIcon />
            </button>
            <button type="button" data-haptic className="yk-btn yk-sact yk-sact--icon" aria-label="Delete last letter" onMouseDown={keep} onClick={backspace}>
              <DeleteIcon />
            </button>
            <button type="button" data-haptic className="yk-btn yk-btn--lime yk-sact yk-sact--enter" onMouseDown={keep} onClick={submit}>
              Enter
            </button>
          </>
        }
      >
        <div>
          <div className="yk-lbl yk-sfoundlbl">FOUND {foundWords.length}</div>
          {sortedFound.length > 0 && (
            <div className="yk-sfounds">
              {sortedFound.map((w) => {
                const pan = isPangram(w, board);
                return <span key={w} className={`yk-sfound${pan ? ' is-pan' : ''}`}>{w}{pan ? ' ★' : ''}</span>;
              })}
            </div>
          )}
          {/* The note is drawn by CSS from data-note, so the row's text stays the typed word. */}
          <div className="yk-stype" data-yk-typed ref={typedRef} aria-label="Your word" data-note={typedNote}>{input.toUpperCase()}</div>
        </div>
      </GameScreen>

      {panelOpen && (
        <ResultPanel
          summary={summary}
          date={practice ? today : date}
          practice={practice}
          onClose={() => setPanelOpen(false)}
          shareCard={{ gameId: `seven-letters-${board.id}`, title: '7 LETTERS', accentColor: '#e7b10a' }}
          secondary={{ label: practice ? 'Another practice board' : 'Practice board', onClick: () => setPracticeRound((n) => n + 1) }}
        />
      )}
      <HowToPlaySheet game="seven" open={helpOpen} onClose={closeHelp} steps={HELP_STEPS} stars={HELP_STARS} />
    </>
  );
}

// A puzzle older than 7 days is in the paid library: the gate decides before the
// board starts. An old "?board=" link counts as the last day that board was played.
export default function SevenLettersPage() {
  const [searchParams] = useSearchParams();
  const oldLink = searchParams.get('board');
  const requested = searchParams.get('date') ?? (oldLink ? lastDayOfBoard(oldLink, getTodayDateStr()) : null);
  return (
    <ArchiveGate game="7 Letters" todayPath="/seven/play" requested={requested}>
      <SevenLettersGame />
    </ArchiveGate>
  );
}
