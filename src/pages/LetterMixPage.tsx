import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef, useId, type ReactNode } from 'react';
import { useParams, useNavigate, Link, useOutletContext } from 'react-router-dom';
import ResumeBanner from '../components/ResumeBanner';
import { getTodayDateStr } from '../utils/dailySeed';
import { playableDate } from '../utils/calendar';
import { saveResume, loadResume, clearResume } from '../utils/gameResume';
import {
  loadEnglishCommon,
  isCommonEnglishWord,
  getCommonEnglishWordsByLength,
} from '../utils/englishWords';
import { canFormFromLetters, isAcceptedGuess, hasFormableWord } from '../utils/lettermixLogic';
import {
  setLetterMixCompleted,
  getLetterMixCompletedFor,
  getHintTargetAsync,
  setHintTargetAsync,
  clearHintTargetAsync,
} from '../utils/storage';
import { ArchiveGate } from '../components/ArchiveGate';
import { playSound } from '../utils/sound';
import { isNativeApp } from '../utils/platform';
import GameScreen from '../components/game/GameScreen';
import ResultPanel, { type ResultSummary } from '../components/game/ResultPanel';
import HowToPlaySheet, { useHelp } from '../components/game/HowToPlaySheet';
import { useFeedback } from '../components/game/useFeedback';
import { markDone } from '../utils/doneLog';
import { hasOverlay } from '../utils/overlayStack';
import { starsByHints } from '../utils/stars';
import { formatShareDate } from '../utils/shareText';
import './LetterMixPage.css';

type LetterMixSaved = { foundWords: string[]; letters: string[]; hintsUsed: number };
type Puzzle = { date: string; level: string; scrambledLetters: string; solutionWords: string[] };
const LEVELS = ['easy', 'medium', 'hard'] as const;
const FIRST_PUZZLE_DATE = '2025-01-01';
type LayoutContextType = { setResetHandler: (handler: (() => void) | null) => void };

/** A past puzzle keeps its own saved game, so it can never replace today's. */
const resumeKey = (p: Puzzle, today: string): string =>
  p.date === today ? `lettermix:${p.level}` : `lettermix-archive:${p.level}`;

const HELP_STEPS: [ReactNode, ReactNode, ReactNode] = [
  'A string of scrambled letters hides several words. Find them all to clear the string.',
  'Tap letters to pick them in any order, then press Submit. Any valid English word is accepted. Matched letters disappear, so the order you remove words matters: some letters are shared.',
  'Stuck? Press Hint for a progressive clue about a word that is still hidden. Lime words on the card are hidden words you found, pale ones are bonus words, dashed boxes are words still to find. Start over puts the level back to its full string.',
];

const HELP_STARS = [
  { label: 'No hints', value: '3 stars' },
  { label: '1–2 hints', value: '2 stars' },
  { label: '3 or more', value: '1 star' },
];

/** The deck splits the letters into these and the rest (Y counts as a consonant). */
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);
// A tile is at least 44 x 44. The gap between tiles and the room between the two groups
// (gap, 2 px divider line and its padding) are read from LetterMixPage.css (--yk-lgap,
// --yk-lsep-gap, --yk-lsep-pad), which makes them smaller on narrow phones.
const TILE = 44;
type Split = { v: number; c: number };

/** Vowels and Consonants sit side by side, so both are always in view. The columns that fit
 *  are shared out so the taller group is as short as it can be. Decided from the full string,
 *  so the columns stay put while tiles vanish. */
function splitColumns(width: number, v: number, c: number, gap: number, sep: number): Split {
  // cols tiles with a gap inside each group (cols - 2 gaps in all) plus the room between the groups.
  const cols = Math.max(2, Math.floor((width - sep + 2 * gap) / (TILE + gap)));
  const rows = (n: number, k: number) => Math.ceil(n / k);
  let best: Split = { v: 1, c: cols - 1 };
  for (let a = 2; a < cols; a++) {
    if (Math.max(rows(v, a), rows(c, cols - a)) < Math.max(rows(v, best.v), rows(c, best.c))) best = { v: a, c: cols - a };
  }
  return best;
}

const pluralHints = (n: number) => `${n} ${n === 1 ? 'hint' : 'hints'}`;

/** Enter and Space belong to a focused button, link or the like. Letters and Backspace always go to the game (no text boxes here). */
const yieldsToControl = (e: KeyboardEvent) =>
  (e.key === 'Enter' || e.key === ' ') && e.target instanceof Element
  && !!e.target.closest('button, a, input, textarea, select, summary, [role="button"]');

/** Loading and error states sit in a padded box with a way back (no layout header in the app). */
function State({ children }: { children: ReactNode }) {
  return (
    <div className="yk-lstate">
      {isNativeApp() && (
        <Link to="/" className="yk-lstate__back">← Back</Link>
      )}
      {children}
    </div>
  );
}

function LetterMixGame() {
  const { date: dateParam, level: levelParam } = useParams();
  const navigate = useNavigate();
  const { setResetHandler } = useOutletContext<LayoutContextType>();
  // Fixed while the page is open: a game started before midnight stays that game.
  const [today] = useState(() => getTodayDateStr());
  const puzzleDate = playableDate(dateParam, FIRST_PUZZLE_DATE, today);
  const level: (typeof LEVELS)[number] =
    levelParam && LEVELS.includes(levelParam as (typeof LEVELS)[number])
      ? (levelParam as (typeof LEVELS)[number])
      : 'easy';

  const [commonLoading, setCommonLoading] = useState(true);
  useEffect(() => {
    let mounted = true;
    loadEnglishCommon()
      .catch(() => {})
      .finally(() => { if (mounted) setCommonLoading(false); });
    return () => { mounted = false; };
  }, []);

  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [puzzleLoaded, setPuzzleLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [letters, setLetters] = useState<string[]>([]);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [foundWords, setFoundWords] = useState<string[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [resumed, setResumed] = useState(false);
  // The panel shows whenever the level is over (also on reopening it); closing
  // it leaves the finished board on screen.
  const [panelClosed, setPanelClosed] = useState(false);
  const { helpOpen, openHelp, closeHelp } = useHelp('lettermix');
  const { feedback, say } = useFeedback();
  const typedRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [gridMax, setGridMax] = useState<number | undefined>(undefined);
  const [moreBelow, setMoreBelow] = useState(false);
  const [split, setSplit] = useState<Split>({ v: 2, c: 4 });
  const groupId = useId();

  // Opening another level or day starts loading again: the board resets first.
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- same reset the page always did (loads data, then fills the board) */
    setPuzzleLoaded(false);
    setLoadFailed(false);
    setFoundWords([]);
    setSelectedIndices([]);
    setHint(null);
    setHintsUsed(0);
    setResumed(false);
    setPanelClosed(false);
    /* eslint-enable react-hooks/set-state-in-effect */

    fetch('/data/lettermix-puzzles.json')
      .then(r => { if (!r.ok) throw new Error(); return r.json(); })
      .then((data: Puzzle[]) => {
        const p = data.find(q => q.date === puzzleDate && q.level === level) ?? null;
        setPuzzle(p);
        const completed = p ? getLetterMixCompletedFor(p.date, p.level) : undefined;
        const saved = p ? loadResume<LetterMixSaved>(resumeKey(p, today), p.date) : null;
        if (completed && p) {
          // A level finished before the hint count was stored counts as no hints.
          setFoundWords(completed.words);
          setLetters([]);
          setHintsUsed(completed.hintsUsed ?? 0);
        } else if (saved && p && saved.foundWords.length > 0) {
          setFoundWords(saved.foundWords);
          setLetters(saved.letters ?? p.scrambledLetters.split(''));
          setHintsUsed(saved.hintsUsed ?? 0);
          setResumed(true);
        }
        else setLetters(p?.scrambledLetters.split('') ?? []);
        setPuzzleLoaded(true);
      })
      .catch(() => { setLoadFailed(true); setPuzzle(null); setPuzzleLoaded(true); });
  }, [puzzleDate, level, today]);

  const selectedWord = selectedIndices.map(i => letters[i]).join('').toLowerCase();

  const foundSolutionWords = puzzle ? foundWords.filter(w => puzzle.solutionWords.includes(w)) : [];
  const isWon = !!(puzzle && foundSolutionWords.length === puzzle.solutionWords.length);

  // "Stuck" is only honest when NO remaining valid word can be formed from the
  // leftover letters (solution words or any other common word). Fewer than 2
  // letters left on an unwon level is always stuck (every bonus word eats letters
  // a hidden word needs). Not decided until the puzzle and the word list are loaded.
  const isStuck = useMemo(() => {
    if (!puzzle || !puzzleLoaded || commonLoading || isWon) return false;
    if (letters.length < 2) return true;
    return !hasFormableWord(
      letters.join(''),
      foundWords,
      puzzle?.solutionWords ?? [],
      (len) => getCommonEnglishWordsByLength(len)
    );
  }, [letters, puzzle, puzzleLoaded, commonLoading, foundWords, isWon]);
  const over = isWon || isStuck;

  const toggleLetter = (index: number) => {
    setSelectedIndices(prev => prev.includes(index) ? prev.filter(i => i !== index) : [...prev, index]);
  };

  const backspace = useCallback(() => {
    setSelectedIndices(prev => prev.slice(0, -1));
  }, []);

  const submit = useCallback(() => {
    if (over) return;
    if (selectedWord.length < 2) { say('Pick at least 2 letters', 'bad'); return; }
    const accepted = puzzle
      ? isAcceptedGuess(selectedWord, {
          isValidDictionaryWord: isCommonEnglishWord,
          isCommonWord: isCommonEnglishWord,
          solutionWords: puzzle.solutionWords,
        })
      : isCommonEnglishWord(selectedWord);
    if (!accepted) { say('Not a word we recognize, try another', 'bad'); return; }
    if (foundWords.includes(selectedWord)) { say('Already found', 'bad'); return; }
    setFoundWords(prev => [...prev, selectedWord]);
    setLetters(prev => prev.filter((_, i) => !selectedIndices.includes(i)));
    setSelectedIndices([]);
    setHint(null);
    const solved = !!puzzle
      && [...foundWords, selectedWord].filter(w => puzzle.solutionWords.includes(w)).length === puzzle.solutionWords.length;
    if (solved) {
      playSound('win');
      say(`Found: ${selectedWord}`, 'info');
    } else {
      say(`Found: ${selectedWord}`, 'good');
    }
  }, [over, selectedWord, puzzle, foundWords, selectedIndices, say]);

  const handleReset = useCallback(() => {
    if (puzzle) {
      setLetters(puzzle.scrambledLetters.split(''));
      setFoundWords([]);
      setSelectedIndices([]);
      setHint(null);
      setHintsUsed(0);
      setResumed(false);
      setPanelClosed(false);
      clearResume(resumeKey(puzzle, today), puzzle.date);
      clearHintTargetAsync('lettermix', `${puzzle.date}_${puzzle.level}`);
    }
  }, [puzzle, today]);

  useEffect(() => {
    if (isWon && puzzle) setLetterMixCompleted(puzzle.date, puzzle.level, foundWords, hintsUsed);
  }, [isWon, puzzle, foundWords, hintsUsed]);

  // Winning the Easy level counts the game as done for that day (a past day marks that day).
  useEffect(() => {
    if (isWon && puzzle && puzzle.level === 'easy') markDone('lettermix', puzzle.date);
  }, [isWon, puzzle]);

  // Persist in-progress state (partial finds + remaining letters) so leaving the
  // site never resets the string. Cleared once the puzzle is solved.
  useEffect(() => {
    if (!puzzle) return;
    if (isWon) { clearResume(resumeKey(puzzle, today), puzzle.date); return; }
    saveResume<LetterMixSaved>(resumeKey(puzzle, today), puzzle.date, { foundWords, letters, hintsUsed });
  }, [puzzle, today, foundWords, letters, hintsUsed, isWon]);

  useEffect(() => {
    if (!puzzle || foundWords.length === 0) return;
    (async () => {
      const puzzleId = `${puzzle.date}_${puzzle.level}`;
      const target = await getHintTargetAsync('lettermix', puzzleId);
      if (target && foundWords.includes(target.targetWord)) await clearHintTargetAsync('lettermix', puzzleId);
    })();
  }, [puzzle, foundWords]);

  useEffect(() => { setResetHandler(() => handleReset); return () => setResetHandler(null); }, [setResetHandler, handleReset]);

  // In the app the letters are the puzzle, so the tile grid takes all the room the
  // card and typed word leave free before it scrolls (never fewer than 3 full rows).
  // On the website the page scrolls, so the grid shows every tile.
  const measureGrid = useCallback(() => {
    const grid = gridRef.current;
    if (!grid) return;
    // Columns for the two letter groups, from the full string's counts and the width (less the 3 px shadow room).
    const wrap = grid.parentElement;
    if (wrap) {
      const css = getComputedStyle(wrap);
      const px = (name: string, fallback: number) => parseFloat(css.getPropertyValue(name)) || fallback;
      const gap = px('--yk-lgap', 6);
      const sep = px('--yk-lsep-gap', 8) + px('--yk-lsep-pad', 8) + 2;
      const next = splitColumns(wrap.clientWidth - 3, Number(wrap.dataset.vowels), Number(wrap.dataset.consonants), gap, sep);
      setSplit(prev => (prev.v === next.v && prev.c === next.c ? prev : next));
    }
    const game = grid.closest<HTMLElement>('.yk-game--app');
    if (game) {
      const board = game.querySelector<HTMLElement>('[data-yk-board]');
      const middle = board?.parentElement;
      const deck = grid.closest<HTMLElement>('[data-yk-deck]');
      const top = game.querySelector<HTMLElement>('[data-yk-topbar]');
      if (board && middle && deck) {
        const boardBottom = board.getBoundingClientRect().bottom - middle.getBoundingClientRect().top + middle.scrollTop;
        const chrome = deck.offsetHeight - grid.offsetHeight;
        const room = Math.floor(game.clientHeight - (top?.offsetHeight ?? 0) - boardBottom - 20 - chrome);
        const max = Math.max(172, room);
        setGridMax(prev => (prev === max ? prev : max));
      }
    }
    const more = grid.scrollHeight - grid.scrollTop - grid.clientHeight > 4;
    setMoreBelow(prev => (prev === more ? prev : more));
  }, []);
  useLayoutEffect(() => { measureGrid(); });
  useEffect(() => {
    window.addEventListener('resize', measureGrid);
    return () => window.removeEventListener('resize', measureGrid);
  }, [measureGrid]);
  // Heights that change without this page re-rendering (a late font swap re-wrapping
  // the card, the resume banner going away, a larger system font) are watched too.
  // No loop: measureGrid only sets a whole number that does not depend on the grid's
  // own height, so the second measure after a change finds the same value and stops.
  useEffect(() => {
    const grid = gridRef.current;
    const game = grid?.closest<HTMLElement>('.yk-game--app');
    if (!game || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureGrid());
    ro.observe(game);
    const middle = game.querySelector<HTMLElement>('.yk-game__middle');
    if (middle) {
      ro.observe(middle);
      for (const child of Array.from(middle.children)) ro.observe(child);
      const board = game.querySelector<HTMLElement>('[data-yk-board]');
      if (board) for (const child of Array.from(board.children)) ro.observe(child);
    }
    return () => ro.disconnect();
  }, [measureGrid, puzzleLoaded, over, resumed, hint]);

  // A longer typed word never hides below the deck.
  useEffect(() => {
    if (selectedIndices.length > 0) typedRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedIndices.length]);

  // Physical keys: a letter picks the first matching free tile, Backspace drops
  // the last pick, Enter submits. Nothing while a sheet or panel is open or with
  // Ctrl/Meta/Alt held; Enter on a focused button or link is that control's.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (hasOverlay() || e.ctrlKey || e.metaKey || e.altKey) return;
      if (over || yieldsToControl(e)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      } else if (e.key === 'Backspace') {
        backspace();
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        const ch = e.key.toLowerCase();
        setSelectedIndices(prev => {
          const i = letters.findIndex((l, idx) => l === ch && !prev.includes(idx));
          return i < 0 ? prev : [...prev, i];
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [over, submit, backspace, letters]);

  const getHint = async () => {
    if (!puzzle || puzzle.solutionWords.length === 0 || over) return;
    const puzzleId = `${puzzle.date}_${puzzle.level}`;
    const remainingLetters = letters.join('');
    const unseenSolution = puzzle.solutionWords.filter(w => !foundWords.includes(w));
    if (unseenSolution.length === 0) { setHint('You found all solution words!'); return; }

    let targetWord: string;
    const stored = await getHintTargetAsync('lettermix', puzzleId);
    if (stored && unseenSolution.includes(stored.targetWord)) {
      targetWord = stored.targetWord;
    } else {
      const formable = unseenSolution.find(w => canFormFromLetters(remainingLetters, w));
      targetWord = formable ?? unseenSolution.slice().sort((a, b) => a.length - b.length)[0];
    }

    const hintLevel = stored?.targetWord === targetWord ? stored.hintLevel : 1;
    let hintText: string;
    if (hintLevel === 1) hintText = `Look for a ${targetWord.length}-letter word.`;
    else if (hintLevel === 2) hintText = `Look for a ${targetWord.length}-letter word starting with "${targetWord[0].toUpperCase()}".`;
    else if (hintLevel === 3) hintText = `Look for a ${targetWord.length}-letter word starting with "${targetWord.slice(0, 2).toUpperCase()}".`;
    else hintText = `The word is "${targetWord.toUpperCase()}".`;

    setHint(hintText);
    setHintsUsed(prev => prev + 1);
    await setHintTargetAsync('lettermix', puzzleId, targetWord, Math.min(hintLevel + 1, 4));
  };

  const switchLevel = (newLevel: (typeof LEVELS)[number]) => {
    if (dateParam) navigate(`/lettermix/play/${puzzleDate}/${newLevel}`);
    else navigate(`/lettermix/play/${newLevel}`);
  };

  // ── Loading states ───────────────────────────────────────────────────────
  if (!puzzleLoaded || commonLoading) {
    return (
      <State>
        <div className="animate-pulse text-sm font-semibold" style={{ color: '#5f5e5a' }}>Loading puzzle…</div>
      </State>
    );
  }
  if (!puzzle) {
    return (
      <State>
        <p className="text-sm text-center" style={{ color: '#5f5e5a' }}>
          {loadFailed
            ? 'The puzzle couldn’t load. Check your connection and try again.'
            : `There is no puzzle for ${puzzleDate}.`}
        </p>
        <Link to="/lettermix" className="yk-btn yk-btn--lime" style={{ width: 'auto', padding: '0 20px' }}>Try again</Link>
      </State>
    );
  }

  const total = puzzle.solutionWords.length;
  const foundCount = foundSolutionWords.length;
  const bonusWords = foundWords.filter(w => !puzzle.solutionWords.includes(w));
  const unfound = puzzle.solutionWords.filter(w => !foundWords.includes(w));
  const fullVowels = Array.from(puzzle.scrambledLetters).filter(l => VOWELS.has(l)).length;
  const nextLevel = level === 'easy' ? 'medium' : level === 'medium' ? 'hard' : null;

  // Only Easy counts the game: a share for another level names that level.
  const levelTag = puzzle.level === 'easy' ? '' : `${puzzle.level === 'medium' ? 'Medium' : 'Hard'} · `;

  const summary: ResultSummary = isWon
    ? {
        game: 'lettermix',
        outcome: 'solved',
        stars: starsByHints(hintsUsed),
        title: 'String cleared',
        resultLine: `${levelTag}All ${total} words found${hintsUsed > 0 ? `, ${pluralHints(hintsUsed)}` : ''}`,
        note: bonusWords.length > 0
          ? <p>{bonusWords.length === 1 ? '1 bonus word' : `${bonusWords.length} bonus words`}: {bonusWords.join(', ')}</p>
          : undefined,
      }
    : {
        game: 'lettermix',
        outcome: 'stuck',
        stars: 0,
        title: 'No moves left',
        resultLine: `${levelTag}Stuck with ${foundCount} of ${total} found`,
        answer: unfound.map(w => w.toUpperCase()).join(', '),
        bestAttempt: bonusWords.length > 0 ? `${foundWords.length} words found in total` : undefined,
      };

  const secondary = isWon
    ? nextLevel ? { label: `Next level: ${nextLevel === 'medium' ? 'Medium' : 'Hard'}`, onClick: () => switchLevel(nextLevel) } : undefined
    : { label: 'Try again', onClick: handleReset };

  const keep = (e: React.MouseEvent) => e.preventDefault();

  return (
    <>
      <GameScreen
        game="lettermix"
        date={puzzle.date}
        puzzle={`${puzzle.date}-${puzzle.level}`}
        finished={over}
        cardTag="HIDDEN WORDS"
        card={
          <>
            <div className="yk-lslots">
              {foundWords.map((w) => (
                <span
                  key={w}
                  className={`yk-lword${puzzle.solutionWords.includes(w) ? '' : ' is-bonus'}`}
                  data-yk-found
                >
                  {w}
                </span>
              ))}
              {unfound.map((w) => (
                <span key={w} className="yk-lslot" data-yk-slot aria-label={`${w.length} letters`}>
                  {Array.from(w).map((_, i) => <i key={i} />)}
                </span>
              ))}
            </div>
            {puzzle.date !== today && (
              <div className="yk-lbl" style={{ fontSize: 11, marginTop: 8 }}>
                Puzzle of {formatShareDate(puzzle.date)}
              </div>
            )}
            {hint && !over && (
              <div className="yk-lhint" data-yk-hint>
                <span aria-hidden="true">💡</span> {hint}
              </div>
            )}
          </>
        }
        status={
          <div className="yk-lleft">
            <div className="yk-lchips">
              {LEVELS.map((l) => (
                <button
                  key={l}
                  type="button"
                  className={`yk-lchip${l === puzzle.level ? ' is-on' : ''}`}
                  data-yk-level={l}
                  aria-pressed={l === puzzle.level}
                  onMouseDown={keep}
                  onClick={() => switchLevel(l)}
                >
                  {l === 'easy' ? 'Easy' : l === 'medium' ? 'Medium' : 'Hard'}
                </button>
              ))}
            </div>
            {!isWon && foundWords.length > 0 && (
              <button
                type="button"
                className="yk-lstart"
                data-yk-startover
                onMouseDown={keep}
                onClick={handleReset}
              >
                Start over
              </button>
            )}
          </div>
        }
        pill={`${foundCount} of ${total} found`}
        feedback={feedback}
        onHelp={openHelp}
        deck={over ? undefined : (
          <div className="yk-ltiles-wrap" data-vowels={fullVowels} data-consonants={puzzle.scrambledLetters.length - fullVowels}>
          <div
            className="yk-ltiles"
            role="group"
            aria-label="Letters"
            ref={gridRef}
            style={{
              maxHeight: gridMax,
              gridTemplateColumns: `minmax(0, ${split.v}fr) minmax(0, ${split.c}fr)`,
            }}
            onScroll={measureGrid}
          >
            {([['vowels', 'Vowels', split.v], ['consonants', 'Consonants', split.c]] as const).map(([key, name, cols]) => {
              // Indices into the whole string, so picking, typing and saving work as before.
              const mine = letters.flatMap((l, i) => (VOWELS.has(l) === (key === 'vowels') ? [i] : []));
              return (
                <div key={key} className="yk-lgroup" role="group" aria-labelledby={`${groupId}-${key}`} data-yk-group={key}>
                  <div className="yk-lbl yk-lgroup__name" id={`${groupId}-${key}`}>{name}</div>
                  <div className="yk-lgroup__tiles" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                    {mine.length === 0 && <div className="yk-lnone" data-yk-none>None left</div>}
                    {mine.map((i) => (
                      <button
                        key={`${i}-${letters[i]}`}
                        type="button"
                        data-haptic
                        data-yk-letter
                        className={`yk-ltile${selectedIndices.includes(i) ? ' is-on' : ''}`}
                        aria-pressed={selectedIndices.includes(i)}
                        // A mouse click must not leave focus here, or typing would stop working.
                        onMouseDown={keep}
                        onClick={() => toggleLetter(i)}
                      >
                        {letters[i].toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          {moreBelow && (
            <div className="yk-lmore" data-yk-more aria-hidden="true"><span>More letters ↓</span></div>
          )}
          </div>
        )}
        actions={over ? (panelClosed ? (
          <button type="button" className="yk-btn yk-btn--lime" onClick={() => setPanelClosed(false)}>
            See result
          </button>
        ) : undefined) : (
          <>
            <button type="button" className="yk-btn yk-lact yk-lact--hint" onMouseDown={keep} onClick={getHint}>
              Hint
            </button>
            <button type="button" data-haptic className="yk-btn yk-lact yk-lact--back" aria-label="Remove last letter" onMouseDown={keep} onClick={backspace}>
              ⌫
            </button>
            <button type="button" data-haptic className="yk-btn yk-btn--lime yk-lact yk-lact--submit" onMouseDown={keep} onClick={submit}>
              Submit
            </button>
          </>
        )}
      >
        {resumed && <ResumeBanner date={`${foundCount} of ${total} found`} accent="#ff5a5f" />}
        {over ? (
          <p className="yk-lnote">
            {isWon ? 'Every hidden word is found.' : 'No more words can be made from the letters left.'}
          </p>
        ) : (
          <div className="yk-ltyped" data-yk-typed ref={typedRef} aria-label="Your word">
            {selectedWord ? (
              <>
                <span className="yk-ltyped__val">{selectedWord.toUpperCase()}</span>
                <span className="yk-lcaret" aria-hidden="true" />
              </>
            ) : (
              <>
                <span className="yk-lcaret" aria-hidden="true" />
                <span className="yk-ltyped__hint">Tap letters below</span>
              </>
            )}
          </div>
        )}
      </GameScreen>

      {over && !panelClosed && (
        <ResultPanel
          summary={summary}
          date={puzzle.date}
          onClose={() => setPanelClosed(true)}
          shareCard={{ gameId: `lettermix-${puzzle.date}-${puzzle.level}`, title: 'CLEAR THE STRING', accentColor: '#ff5a5f' }}
          secondary={secondary}
        />
      )}
      <HowToPlaySheet game="lettermix" open={helpOpen} onClose={closeHelp} steps={HELP_STEPS} stars={HELP_STARS} />
    </>
  );
}

// A puzzle older than 7 days is in the paid library: the gate decides before the
// board starts.
export default function LetterMixPage() {
  return (
    <ArchiveGate game="Clear the String" todayPath="/lettermix/play">
      <LetterMixGame />
    </ArchiveGate>
  );
}
