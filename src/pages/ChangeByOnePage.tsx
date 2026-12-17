import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import { useParams, useOutletContext, Link } from 'react-router-dom';
import OnScreenKeyboard from '../components/OnScreenKeyboard';
import { loadCboWords, getCboWordsByLength, isCboWordsLoaded } from '../utils/cbo-words';
import { playableDate } from '../utils/calendar';
import { loadCboDailyChallenge, CBO_START, getTodayCboDateStr } from '../utils/cbo-dailyChallenge';
import {
  initDailyState,
  submitWordToState,
  resetPuzzleState,
  saveCboState,
  loadCboState,
} from '../utils/cbo-gameState';
import type { CboDailyState } from '../utils/cbo-gameState';
import { calculateOptimalPath, getDifferingLetterIndex } from '../utils/cbo-gameLogic';
import { getHintTargetAsync, setHintTargetAsync, clearHintTargetAsync } from '../utils/storage';
import { ArchiveGate } from '../components/ArchiveGate';
import { playSound } from '../utils/sound';
import { isNativeApp } from '../utils/platform';
import GameScreen from '../components/game/GameScreen';
import ResultPanel, { type ResultSummary } from '../components/game/ResultPanel';
import HowToPlaySheet, { useHelp } from '../components/game/HowToPlaySheet';
import { useFeedback } from '../components/game/useFeedback';
import { markDone } from '../utils/doneLog';
import { hasOverlay } from '../utils/overlayStack';
import { starsChangeByOne } from '../utils/stars';
import { formatShareDate } from '../utils/shareText';
import './ChangeByOnePage.css';

type LayoutContextType = { setResetHandler: (handler: (() => void) | null) => void };

// ─── Helpers ────────────────────────────────────────────────────────────────

function ordinal(n: number) {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

const HELP_STEPS: [ReactNode, ReactNode, ReactNode] = [
  'You get a start word and a target word of the same length. Change one letter at a time, and every step must be a real English word. Example: CAT, COT, DOT, DOG.',
  'Type each new word with your keys, or tap one letter of your last word and then its new letter. Press Enter to play it. Reach the target in as few moves as you can. Go past the move limit and the ladder resets to the start.',
  'Stuck? Press Hint: each press reveals a little more about the next best step. In your ladder, the lime letter is the one you changed. Start over puts the ladder back to its first word.',
];

const HELP_STARS = [
  { label: 'Best moves + 2 or fewer', value: '3 stars' },
  { label: 'Best moves + 4 or fewer', value: '2 stars' },
  { label: 'More', value: '1 star' },
];

/** Enter and Space belong to a focused button, link or the like. Letters and Backspace always go to the game (no text boxes here).
 *  Enter on a typed-row slot is the game's (it submits), so a tapped slot never swallows it. */
const yieldsToControl = (e: KeyboardEvent) =>
  (e.key === 'Enter' || e.key === ' ') && e.target instanceof Element
  && !!e.target.closest('button, a, input, textarea, select, summary, [role="button"]')
  && !(e.key === 'Enter' && e.target.closest('[data-yk-cslot]'));

/** Loading and error states sit in a padded box with a way back (no layout header in the app). */
function State({ children }: { children: ReactNode }) {
  return (
    <div className="yk-cstate">
      {isNativeApp() && (
        <Link to="/" className="yk-cstate__back">← Back</Link>
      )}
      {children}
    </div>
  );
}

/** One word of the ladder: the letters changed since the word before are lime. */
function LadderRow({ word, prev }: { word: string; prev?: string }) {
  return (
    <div className="yk-crow" data-yk-row aria-label={word.toUpperCase()}>
      {word.split('').map((ch, i) => (
        <span key={i} className={`yk-ccell${prev !== undefined && prev[i] !== ch ? ' is-changed' : ''}`}>
          {ch.toUpperCase()}
        </span>
      ))}
    </div>
  );
}

// ─── Main Page ───────────────────────────────────────────────────────────────

function ChangeByOneGame() {
  const { date: dateParam } = useParams<{ date?: string }>();
  const { setResetHandler } = useOutletContext<LayoutContextType>();
  // Fixed while the page is open: a game started before midnight stays that game.
  const [todayStr] = useState(() => getTodayCboDateStr());
  const dateStr = playableDate(dateParam, CBO_START, todayStr);
  const isPastPuzzle = dateStr !== todayStr;

  const [, setWordsReady] = useState(isCboWordsLoaded());
  const [gameState, setGameState] = useState<CboDailyState | null>(null);
  const [activeLength, setActiveLength] = useState<number>(4);
  const [input, setInput] = useState('');
  // The slot picked by a tap: the row then holds the last word and a letter replaces only this slot.
  const [picked, setPicked] = useState<number | null>(null);
  const [hintText, setHintText] = useState<string | null>(null);
  const [hintsUsed, setHintsUsed] = useState<Record<number, number>>(() => {
    try {
      const saved = localStorage.getItem('cbo_hintsUsed');
      return saved ? JSON.parse(saved) : {};
    } catch { return {}; }
  });

  // Persist hintsUsed to localStorage
  useEffect(() => {
    localStorage.setItem('cbo_hintsUsed', JSON.stringify(hintsUsed));
  }, [hintsUsed]);

  // The panel shows whenever the open ladder is solved (also on reopening it);
  // closing it leaves the finished ladder on screen.
  const [panelClosed, setPanelClosed] = useState(false);
  const { helpOpen, openHelp, closeHelp } = useHelp('changebyone');
  const { feedback, say } = useFeedback();
  const typedRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        await loadCboWords();
        if (cancelled) return;
        setWordsReady(true);
        const date = dateStr;
        const challenge = await loadCboDailyChallenge(date);
        if (cancelled) return;
        const saved = loadCboState(date);
        if (saved && saved.puzzles.length === challenge.puzzles.length) {
          setGameState(saved);
          const firstIncomplete = saved.puzzles.find(p => p.status !== 'won');
          // Everything solved: reopen on the last ladder (its panel shows).
          setActiveLength(firstIncomplete?.length ?? challenge.puzzles[challenge.puzzles.length - 1].length);
        } else {
          const fresh = initDailyState(date, challenge.puzzles);
          setGameState(fresh);
          setActiveLength(challenge.puzzles[0].length);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to load game');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const activePuzzle = gameState?.puzzles.find(p => p.length === activeLength);
  const solved = activePuzzle?.status === 'won';

  useEffect(() => {
    setHintText(null);
    setInput('');
    setPicked(null);
  }, [activeLength]);

  // Winning the 4-letter ladder counts the game as done for that day (a past day marks that day).
  const fourWon = gameState?.puzzles.find(p => p.length === 4)?.status === 'won';
  useEffect(() => {
    if (fourWon) markDone('changebyone', dateStr);
  }, [fourWon, dateStr]);

  // With a slot picked, ⌫ cancels back to the empty row; otherwise it drops the last letter.
  const backspace = useCallback(() => {
    if (picked !== null) { setPicked(null); setInput(''); return; }
    setInput(prev => prev.slice(0, -1));
  }, [picked]);

  const typeLetter = useCallback((letter: string) => {
    if (picked !== null) {
      setInput(prev => prev.slice(0, picked) + letter + prev.slice(picked + 1));
      return;
    }
    setInput(prev => prev.length < activeLength ? prev + letter : prev);
  }, [activeLength, picked]);

  // Tap a slot: the row becomes the last word with that slot picked. Another slot starts
  // again from the last word (only one letter may change); the same slot again cancels.
  const tapSlot = useCallback((i: number, lastWord: string) => {
    if (picked === i) { setPicked(null); setInput(''); return; }
    setPicked(i);
    setInput(lastWord);
  }, [picked]);

  const submit = useCallback(() => {
    if (!gameState || !activePuzzle || activePuzzle.status === 'won') return;
    const word = input.trim().toLowerCase();
    if (word.length !== activeLength) { say(`Type ${activeLength} letters first`, 'bad'); return; }
    const newState = submitWordToState(gameState, activeLength, word);
    setGameState(newState);
    saveCboState(newState);
    const after = newState.puzzles.find(p => p.length === activeLength);
    setInput('');
    setPicked(null);
    setHintText(null);
    if (after?.status === 'won') {
      playSound('win');
    } else if (after && after.errors.length > 0) {
      // Not a word, not one letter changed, already used, or out of moves (the chain restarts).
      say(after.errors[0], 'bad');
    } else {
      say(`${word.toUpperCase()} works`, 'good');
    }
  }, [gameState, activePuzzle, input, activeLength, say]);

  const handleReset = useCallback(() => {
    if (!gameState) return;
    const newState = resetPuzzleState(gameState, activeLength);
    setGameState(newState);
    saveCboState(newState);
    setInput('');
    setPicked(null);
    setHintText(null);
    setPanelClosed(false);
    setHintsUsed(prev => ({ ...prev, [activeLength]: 0 }));
    clearHintTargetAsync('changebyone', `${dateStr}_${activeLength}`);
  }, [gameState, activeLength]);

  useEffect(() => { setResetHandler(() => handleReset); return () => setResetHandler(null); }, [setResetHandler, handleReset]);

  // A longer ladder or typed word never hides below the deck.
  const chainLength = activePuzzle?.wordChain.length ?? 0;
  useEffect(() => {
    if (input.length > 0 || chainLength > 1) typedRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [input.length, chainLength, activeLength]);

  // ── Physical keyboard listener ────────────────────────────────────────────
  // Nothing while a sheet or panel is open or with Ctrl/Meta/Alt held. Enter on a
  // focused button or link is that control's; letters and Backspace are the game's.
  useEffect(() => {
    if (!activePuzzle || activePuzzle.status === 'won') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (hasOverlay() || e.ctrlKey || e.metaKey || e.altKey) return;
      if (yieldsToControl(e)) return;
      if (e.key === 'Backspace') {
        backspace();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        typeLetter(e.key.toLowerCase());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePuzzle, backspace, submit, typeLetter]);

  // ── Progressive 3-stage hints (BFS-based) ────────────────────────────────
  const handleHint = useCallback(async () => {
    if (!activePuzzle || activePuzzle.status === 'won') return;
    const puzzleId = `${dateStr}_${activeLength}`;
    const words = getCboWordsByLength(activeLength);

    // Use BFS from the player's current word to find the true next step.
    // This works correctly even when the player has deviated from the optimal path.
    const path = calculateOptimalPath(activePuzzle.currentWord, activePuzzle.end_word, words);
    const targetWord: string | null = path.length > 1 ? path[1] : null;

    const stored = await getHintTargetAsync('changebyone', puzzleId);
    // Escalate hint level if the same target word is being hinted again
    const hintLevel = stored?.targetWord === targetWord ? Math.min(stored.hintLevel + 1, 3) : 1;

    let hintTextToShow: string;
    if (targetWord) {
      const pos = activePuzzle.currentWord.split('').findIndex((ch, i) => ch !== targetWord[i]);
      if (hintLevel === 1) {
        hintTextToShow = pos >= 0
          ? `Try changing the ${ordinal(pos + 1)} letter.`
          : `You're one step away — think carefully.`;
      } else if (hintLevel === 2) {
        hintTextToShow = pos >= 0
          ? `Change the ${ordinal(pos + 1)} letter to "${targetWord[pos].toUpperCase()}".`
          : `The next word starts with "${targetWord[0].toUpperCase()}".`;
      } else {
        hintTextToShow = `Try the word "${targetWord.toUpperCase()}".`;
      }
    } else {
      // No BFS path found — rare edge case, guide toward target directly
      const diffIdx = getDifferingLetterIndex(activePuzzle.currentWord, activePuzzle.end_word);
      hintTextToShow = diffIdx !== null
        ? `Try changing the ${ordinal(diffIdx + 1)} letter — it differs from the target.`
        : 'No path found from here — tap Start over and try a different route.';
    }

    setHintText(hintTextToShow);
    setHintsUsed(prev => ({ ...prev, [activeLength]: (prev[activeLength] ?? 0) + 1 }));

    if (targetWord) {
      await setHintTargetAsync('changebyone', puzzleId, targetWord, hintLevel);
    }
  }, [activePuzzle, activeLength]);

  // ── Loading / error ───────────────────────────────────────────────────────

  if (loading) {
    return (
      <State>
        <div className="animate-pulse text-sm font-semibold" style={{ color: '#5f5e5a' }}>
          {isPastPuzzle ? `Loading ${dateStr} challenge…` : "Loading today's challenge…"}
        </div>
      </State>
    );
  }

  if (error || !gameState || !activePuzzle) {
    return (
      <State>
        <p className="text-sm font-semibold m-0" style={{ color: '#141414' }}>{error ?? 'Could not load game'}</p>
        <button type="button" className="yk-btn yk-btn--lime" style={{ width: 'auto', padding: '0 20px' }} onClick={() => window.location.reload()}>
          Retry
        </button>
      </State>
    );
  }

  const keep = (e: React.MouseEvent) => e.preventDefault();

  const { optimal_steps: optimal, moves, maxMoves } = activePuzzle;
  const chain = activePuzzle.wordChain;
  const nextLadder = gameState.puzzles.find(p => p.length > activeLength && p.status !== 'won')
    ?? gameState.puzzles.find(p => p.status !== 'won');

  const summary: ResultSummary = {
    game: 'changebyone',
    outcome: 'solved',
    stars: starsChangeByOne(moves, optimal),
    title: 'Ladder climbed',
    // Only the 4-letter ladder counts the game: a share for another ladder names its length.
    resultLine: `${activeLength === 4 ? '' : `${activeLength} letters · `}Solved in ${plural(moves, 'move')} (best ${optimal})`,
    note: (
      <>
        <p>{chain.map(w => w.toUpperCase()).join(' → ')}</p>
        <p>Word ladders were invented by Lewis Carroll in 1877.</p>
      </>
    ),
  };

  const secondary = nextLadder
    ? { label: `Next ladder: ${nextLadder.length} letters`, onClick: () => { setActiveLength(nextLadder.length); setPanelClosed(false); } }
    : undefined;

  return (
    <>
      <GameScreen
        game="changebyone"
        date={gameState.date}
        puzzle={`${gameState.date}-${activePuzzle.length}`}
        finished={solved}
        cardTag={`${activePuzzle.length} LETTERS`}
        card={
          <>
            <div className="yk-card__main yk-cgoal" data-yk-goal>
              {activePuzzle.start_word.toUpperCase()} → {activePuzzle.end_word.toUpperCase()}
            </div>
            <div className="yk-card__sub">Best possible: {plural(optimal, 'move')}</div>
            {isPastPuzzle && (
              <div className="yk-lbl" style={{ fontSize: 11, marginTop: 8 }}>
                Puzzle of {formatShareDate(gameState.date)}
              </div>
            )}
            {hintText && !solved && (
              <div className="yk-chint" data-yk-hint>
                <span aria-hidden="true">💡</span> {hintText}
              </div>
            )}
          </>
        }
        status={
          <div className="yk-cleft">
          <div className="yk-cchips">
            {gameState.puzzles.map(ps => (
              <button
                key={ps.length}
                type="button"
                className={`yk-cchip${ps.length === activeLength ? ' is-on' : ps.status === 'won' ? ' is-won' : ''}`}
                data-yk-len={ps.length}
                aria-pressed={ps.length === activeLength}
                aria-label={`${ps.length} letters${ps.status === 'won' ? ', solved' : ''}`}
                onMouseDown={keep}
                onClick={() => { setActiveLength(ps.length); setPanelClosed(false); }}
              >
                {ps.length}
              </button>
            ))}
          </div>
          {!solved && (
            <button
              type="button"
              className="yk-cstart"
              data-yk-startover
              disabled={moves === 0 && chain.length < 2}
              onMouseDown={keep}
              onClick={handleReset}
            >
              Start over
            </button>
          )}
          </div>
        }
        pill={`${moves} of ${maxMoves} moves`}
        feedback={feedback}
        onHelp={openHelp}
        deck={solved ? undefined : (
          <OnScreenKeyboard
            theme="yk"
            showEnter={false}
            onKey={typeLetter}
            onBackspace={backspace}
            onEnter={submit}
          />
        )}
        actions={solved ? (panelClosed ? (
          <button type="button" className="yk-btn yk-btn--lime" onClick={() => setPanelClosed(false)}>
            See result
          </button>
        ) : undefined) : (
          <>
            <button type="button" className="yk-btn yk-cact yk-cact--hint" onMouseDown={keep} onClick={handleHint}>
              Hint
            </button>
            <button type="button" data-haptic className="yk-btn yk-btn--lime yk-cact yk-cact--enter" onMouseDown={keep} onClick={submit}>
              Enter
            </button>
          </>
        )}
      >
        <div className="yk-ladder">
          {chain.map((w, i) => <LadderRow key={i} word={w} prev={i > 0 ? chain[i - 1] : undefined} />)}
          {solved ? (
            <p className="yk-cnote">Ladder solved.</p>
          ) : (
            <div className="yk-ctyped" data-yk-typed ref={typedRef} aria-label="Your word">
              {Array.from({ length: activeLength }).map((_, i) => {
                const last = activePuzzle.currentWord;
                return (
                  <button
                    key={i}
                    type="button"
                    data-yk-cslot
                    // The last word, drawn faintly by CSS while nothing is typed (kept out of the row's text).
                    data-ghost={input === '' ? last[i]?.toUpperCase() : undefined}
                    className={`yk-cslot${i < input.length ? ' is-filled' : ''}${picked === null && i === input.length ? ' is-cursor' : ''}${picked === i ? ' is-picked' : ''}`}
                    aria-pressed={picked === i}
                    aria-label={`Letter ${i + 1}, ${(input === '' ? last[i] : input[i] ?? 'empty').toUpperCase()}`}
                    // A mouse click must not leave focus here, or typing would stop working.
                    onMouseDown={keep}
                    onClick={() => tapSlot(i, last)}
                  >
                    {input[i]?.toUpperCase() ?? ''}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </GameScreen>

      {solved && !panelClosed && (
        <ResultPanel
          summary={summary}
          date={gameState.date}
          onClose={() => setPanelClosed(true)}
          shareCard={{ gameId: `changebyone-${gameState.date}-${activeLength}`, title: 'CHANGE BY ONE', accentColor: '#5bc9ff' }}
          secondary={secondary}
        />
      )}
      <HowToPlaySheet game="changebyone" open={helpOpen} onClose={closeHelp} steps={HELP_STEPS} stars={HELP_STARS} />
    </>
  );
}

// A puzzle older than 7 days is in the paid library: the gate decides before the
// board starts.
export default function ChangeByOnePage() {
  return (
    <ArchiveGate game="Change by One" todayPath="/changebyone/play">
      <ChangeByOneGame />
    </ArchiveGate>
  );
}
