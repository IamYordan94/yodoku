import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import OnScreenKeyboard from '../components/OnScreenKeyboard';
import { wordpoolHintText } from '../utils/wordpoolHints';
import { getTodayDateStr } from '../utils/dailySeed';
import { playableDate } from '../utils/calendar';
import { wordpoolDaily, WORDPOOL_START } from '../utils/wordpoolDaily';
import {
  unlockWordPoolLevel,
  getWordPoolUnlockedLevel,
  getWordPoolSessionWords,
  saveWordPoolSessionWords,
  clearWordPoolSessionWords,
  getWordPoolDailyEntry,
  getWordPoolDailySessionWords,
  saveWordPoolDailySessionWords,
  getWordPoolDailySessionHints,
  saveWordPoolDailySessionHints,
  clearWordPoolDailySessionWords,
  completeWordPoolDailyLevel,
  type WPDailyEntry,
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
import './WordPoolPage.css';

type Level = { level: number; name: string; words: string[] };
/** `also`: more words that fit the theme. They are not hidden, but a player who
 *  types one hears that it fits instead of "wrong". */
type Category = { id: string; name: string; levels: Level[]; also?: string[] };
type WordPoolData = { categories: Category[] };
type HintState = { word: string; stage: 1 | 2 | 3 | 4 } | null;

const MAX_TYPED = 16;

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

const HELP_STEPS: [ReactNode, ReactNode, ReactNode] = [
  'Every level hides a list of words that belong to the category on the card. Type a word with your keys and press Enter. Each word you find shows up as a lime tag.',
  'Find every word to clear the level and unlock the next one. Later levels narrow the category, from broad to very specific. Level buttons: lime means cleared, dark is the one you are on, grey is still locked.',
  'Stuck? Press Hint: each press shows one more letter position of a word you are missing. The fewer hints you use, the more stars you earn.',
];

const HELP_STARS = [
  { label: 'No hints', value: '3 stars' },
  { label: '1–2 hints', value: '2 stars' },
  { label: '3 or more', value: '1 star' },
];

/** Enter and Space belong to a focused button, link or the like. Letters and Backspace always go to the game (no text boxes here). */
const yieldsToControl = (e: KeyboardEvent) =>
  (e.key === 'Enter' || e.key === ' ') && e.target instanceof Element
  && !!e.target.closest('button, a, input, textarea, select, summary, [role="button"]');

/** Loading and error states sit in a padded box with a way back (no layout header in the app). */
function State({ children }: { children: ReactNode }) {
  return (
    <div className="yk-wstate">
      {isNativeApp() && <Link to="/" className="yk-wstate__back">← Back</Link>}
      {children}
    </div>
  );
}

/** The words of a level as the phone keeps them: a cleared daily level has its saved words, an open one its session. */
function levelStart(isDaily: boolean, date: string, cat: Category, lvl: Level): { words: string[]; hints: number } {
  if (isDaily) {
    const saved = getWordPoolDailyEntry(date).levels[String(lvl.level)];
    if (saved) return { words: saved.words, hints: saved.hintsUsed ?? 0 };
    return { words: getWordPoolDailySessionWords(date, lvl.level), hints: getWordPoolDailySessionHints(date, lvl.level) };
  }
  return { words: getWordPoolSessionWords(cat.id, lvl.level), hints: 0 };
}

function WordPoolGame() {
  const { date, categoryId } = useParams();
  // Fixed while the page is open: a game started before midnight stays that game.
  const [today] = useState(() => getTodayDateStr());
  const puzzleDate = playableDate(date, WORDPOOL_START, today);
  const isDaily = !categoryId;
  const isPast = isDaily && puzzleDate !== today;

  const [data, setData] = useState<WordPoolData | null>(null);
  const [category, setCategory] = useState<Category | null>(null);
  const [level, setLevel] = useState<Level | null>(null);
  const [input, setInput] = useState('');
  const [foundWords, setFoundWords] = useState<string[]>([]);
  const [hint, setHint] = useState<HintState>(null);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [dailyEntry, setDailyEntry] = useState<WPDailyEntry>({ levels: {}, unlockedLevel: 1 });
  const [catUnlocked, setCatUnlocked] = useState(1);
  const [panelClosed, setPanelClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hintsRef = useRef(0);
  const levelRef = useRef<Level | null>(null);
  const typedRef = useRef<HTMLDivElement>(null);
  const { helpOpen, openHelp, closeHelp } = useHelp('wordpool');
  const { feedback, say } = useFeedback();

  const setHints = (n: number) => { hintsRef.current = n; setHintsUsed(n); };
  const openLevel = (lvl: Level | null) => { levelRef.current = lvl; setLevel(lvl); };

  useEffect(() => {
    setInput(''); setHint(null); setHints(0); setPanelClosed(false); setError(null);
    let cancelled = false;

    fetch('/data/wordpool-categories.json')
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((d: WordPoolData) => {
        if (cancelled) return;
        setData(d);
        const cat: Category = categoryId
          ? (d.categories.find((c) => c.id === categoryId) ?? d.categories[0])
          : wordpoolDaily(d.categories).forDate(puzzleDate).item;
        setCategory(cat);

        let lvlNum: number;
        if (isDaily) {
          const entry = getWordPoolDailyEntry(puzzleDate);
          setDailyEntry(entry);
          // A finished day reopens on its last level (the panel shows); otherwise the unlocked level resumes.
          lvlNum = Math.min(entry.unlockedLevel, cat.levels.length);
        } else {
          const unlocked = getWordPoolUnlockedLevel(cat.id);
          setCatUnlocked(unlocked);
          lvlNum = Math.min(unlocked, cat.levels.length);
        }
        const lvl = cat.levels[lvlNum - 1];
        const start = levelStart(isDaily, puzzleDate, cat, lvl);
        openLevel(lvl);
        setFoundWords(start.words);
        setHints(start.hints);
      })
      .catch(() => {
        if (!cancelled) setError("Couldn't load the word lists. Check your connection and try again.");
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the day or category changes
  }, [puzzleDate, categoryId]);

  const switchLevel = (lvl: Level) => {
    if (!category) return;
    openLevel(lvl); setHint(null); setInput(''); setPanelClosed(false);
    const start = levelStart(isDaily, puzzleDate, category, lvl);
    setFoundWords(start.words);
    setHints(start.hints);
  };

  const isComplete = !!(level && foundWords.length === level.words.length);

  // Saving a cleared level (and unlocking the next one).
  useEffect(() => {
    if (!isComplete || !category || !level) return;
    if (isDaily) {
      if (!getWordPoolDailyEntry(puzzleDate).levels[String(level.level)]) {
        completeWordPoolDailyLevel(puzzleDate, level.level, foundWords, hintsRef.current);
        clearWordPoolDailySessionWords(puzzleDate, level.level);
        setDailyEntry(getWordPoolDailyEntry(puzzleDate));
      }
    } else {
      unlockWordPoolLevel(category.id, level.level);
      clearWordPoolSessionWords(category.id, level.level);
      setCatUnlocked(getWordPoolUnlockedLevel(category.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per cleared level
  }, [isComplete, level]);

  // Clearing level 1 counts the game as done for that day (a past day marks that day; category mode never does).
  const levelOneCleared = isDaily && !!dailyEntry.levels['1'];
  useEffect(() => {
    if (levelOneCleared) markDone('wordpool', puzzleDate);
  }, [levelOneCleared, puzzleDate]);

  const typeLetter = useCallback((letter: string) => {
    setInput((prev) => (prev.length < MAX_TYPED ? prev + letter : prev));
  }, []);
  const backspace = useCallback(() => { setInput((prev) => prev.slice(0, -1)); }, []);

  const submit = useCallback(() => {
    if (!level || !category || isComplete) return;
    const word = input.trim().toLowerCase();
    if (!word) { say('Type a word first', 'bad'); return; }
    setInput('');
    if (foundWords.includes(word)) { say('Already found', 'bad'); return; }
    if (!level.words.includes(word)) {
      const other = category.levels.find((l) => l.words.includes(word));
      const text = other
        ? `“${word}” is not hidden in this level, but it is in level ${other.level}`
        : category.also?.includes(word)
          ? `“${word}” fits ${category.name}, but it isn’t one of the hidden words`
          : 'Not one of the hidden words';
      say(text, 'bad');
      return;
    }
    const next = [...foundWords, word];
    setFoundWords(next);
    if (isDaily) saveWordPoolDailySessionWords(puzzleDate, level.level, next);
    else saveWordPoolSessionWords(category.id, level.level, next);
    if (next.length === level.words.length) playSound('win');
    else say(`✓ ${word}`, 'good');
    if (hint && hint.word === word) {
      setHint(null);
      clearHintTargetAsync('wordpool', `${isDaily ? puzzleDate : category.id}_${level.level}`);
    }
  }, [input, level, category, foundWords, hint, isDaily, isComplete, puzzleDate, say]);

  // The found words sit above the typed word; when they grow, the card scrolls up
  // and the typed word stays in view above the deck.
  const foundCount = foundWords.length;
  useEffect(() => {
    if (input.length > 0 || foundCount > 0) typedRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [input.length, foundCount]);

  // ── Physical keyboard listener ────────────────────────────────────────────
  // Nothing while a sheet or panel is open or with Ctrl/Meta/Alt held. Enter on a
  // focused button or link is that control's; letters and Backspace are the game's.
  useEffect(() => {
    if (isComplete || !level) return;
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
  }, [isComplete, level, backspace, submit, typeLetter]);

  const handleHint = async () => {
    if (!level || !category || isComplete) return;
    const puzzleId = `${isDaily ? puzzleDate : category.id}_${level.level}`;
    const unfound = level.words.filter((w) => !foundWords.includes(w));
    if (unfound.length === 0) return;
    const stored = await getHintTargetAsync('wordpool', puzzleId);
    if (levelRef.current !== level) return; // the player moved to another level meanwhile
    let targetWord = stored?.targetWord ?? unfound.slice().sort()[0];
    if (!unfound.includes(targetWord)) targetWord = unfound.slice().sort()[0];
    const hintLevel = stored?.targetWord === targetWord ? stored!.hintLevel : 1;
    setHint({ word: targetWord, stage: hintLevel as 1 | 2 | 3 | 4 });
    const n = hintsRef.current + 1;
    setHints(n);
    if (isDaily) saveWordPoolDailySessionHints(puzzleDate, level.level, n);
    await setHintTargetAsync('wordpool', puzzleId, targetWord, Math.min(hintLevel + 1, 4));
  };

  const hintText = wordpoolHintText(hint);

  // ── Loading / error ───────────────────────────────────────────────────────

  if (error) {
    return (
      <State>
        <p className="text-sm font-semibold m-0" style={{ color: '#141414' }}>{error}</p>
        <button type="button" className="yk-btn yk-btn--lime" style={{ width: 'auto', padding: '0 20px' }} onClick={() => window.location.reload()}>
          Retry
        </button>
      </State>
    );
  }

  if (!data || !category || !level) {
    return (
      <State>
        <div className="animate-pulse text-sm font-semibold" style={{ color: '#5f5e5a' }}>Loading puzzle…</div>
      </State>
    );
  }

  const keep = (e: React.MouseEvent) => e.preventDefault();
  const total = level.words.length;
  const unlockedLevel = isDaily ? dailyEntry.unlockedLevel : catUnlocked;
  // Words of this level still to find, per length (shown as chips in the card).
  const lengths = Object.entries(
    level.words.reduce((acc, w) => { acc[w.length] = (acc[w.length] || 0) + (foundWords.includes(w) ? 0 : 1); return acc; }, {} as Record<number, number>),
  ).map(([len, left]) => ({ len: Number(len), left })).sort((a, b) => a.len - b.len);
  const nextLevel = category.levels.find((l) => l.level === level.level + 1);

  const summary: ResultSummary = {
    game: 'wordpool',
    outcome: 'solved',
    stars: starsByHints(hintsUsed),
    title: nextLevel ? `Level ${level.level} cleared` : 'Category cleared',
    // Only level 1 counts the game: a share for a higher level names it.
    resultLine: `${level.level > 1 ? `L${level.level} · ` : ''}${plural(total, 'word')}, ${plural(hintsUsed, 'hint')}`,
    note: (
      <>
        <p>{category.name} · L{level.level}: {level.name}</p>
        <p>Each level narrows the category, from broad to very specific.</p>
      </>
    ),
  };

  return (
    <>
      <GameScreen
        game="wordpool"
        date={isDaily ? puzzleDate : today}
        puzzle={`${isDaily ? puzzleDate : category.id}-${level.level}`}
        finished={isComplete}
        cardTag={category.name}
        card={
          <>
            <div className="yk-card__main">L{level.level} · {level.name}</div>
            <div className="yk-card__sub">{plural(total, 'hidden word')}</div>
            <div className="yk-wlens" data-yk-lens>
              {lengths.map(({ len, left }) => (
                <span
                  key={len}
                  className={`yk-wlen${left === 0 ? ' is-done' : ''}${!isComplete && input.length === len ? ' is-lit' : ''}`}
                  data-yk-len={len}
                  data-left={left}
                  data-done={left === 0 ? '' : undefined}
                  data-lit={!isComplete && input.length === len ? '' : undefined}
                >
                  {len} letters · {left === 0 ? 'done ✓' : `${left} left`}
                </span>
              ))}
            </div>
            {isPast && (
              <div className="yk-lbl" style={{ fontSize: 11, marginTop: 8 }}>
                Puzzle of {formatShareDate(puzzleDate)}
              </div>
            )}
            {hintText && !isComplete && (
              <div className="yk-whint" data-yk-hint>
                <span aria-hidden="true">💡</span> {hintText}
              </div>
            )}
          </>
        }
        status={
          <div className="yk-wchips">
            {category.levels.map((lvl) => {
              const isLocked = lvl.level > unlockedLevel;
              const isDone = isDaily ? !!dailyEntry.levels[String(lvl.level)] : lvl.level < catUnlocked;
              const isOn = lvl.level === level.level;
              return (
                <button
                  key={lvl.level}
                  type="button"
                  className={`yk-wchip${isOn ? ' is-on' : isDone ? ' is-won' : ''}`}
                  disabled={isLocked}
                  aria-pressed={isOn}
                  aria-label={`Level ${lvl.level}: ${lvl.name}${isDone ? ', cleared' : isLocked ? ', locked' : ''}`}
                  onMouseDown={keep}
                  onClick={() => switchLevel(lvl)}
                >
                  L{lvl.level}
                </button>
              );
            })}
          </div>
        }
        pill={`${foundWords.length}/${total}`}
        feedback={feedback}
        onHelp={openHelp}
        deck={isComplete ? undefined : (
          <OnScreenKeyboard
            theme="yk"
            showEnter={false}
            onKey={typeLetter}
            onBackspace={backspace}
            onEnter={submit}
          />
        )}
        actions={isComplete ? (panelClosed ? (
          <button type="button" className="yk-btn yk-btn--lime" onClick={() => setPanelClosed(false)}>
            See result
          </button>
        ) : undefined) : (
          <>
            <button type="button" className="yk-btn yk-wact yk-wact--hint" onMouseDown={keep} onClick={handleHint}>
              Hint
            </button>
            <button type="button" data-haptic className="yk-btn yk-btn--lime yk-wact yk-wact--enter" onMouseDown={keep} onClick={submit}>
              Enter
            </button>
          </>
        )}
      >
        <div>
          {foundWords.length > 0 && (
            <div className="yk-wfounds">
              {foundWords.map((w) => <span key={w} className="yk-wfound">{w}</span>)}
            </div>
          )}
          {isComplete ? (
            <p className="yk-wnote">Level cleared.</p>
          ) : (
            <div className="yk-wtyped" data-yk-typed ref={typedRef} aria-label="Your word">{input.toUpperCase()}</div>
          )}
        </div>
      </GameScreen>

      {isComplete && !panelClosed && (
        <ResultPanel
          summary={summary}
          date={isDaily ? puzzleDate : today}
          practice={!isDaily}
          onClose={() => setPanelClosed(true)}
          shareCard={{ gameId: `wordpool-${isDaily ? puzzleDate : category.id}-${level.level}`, title: 'WORD POOL', accentColor: '#7aa7ff' }}
          secondary={nextLevel ? { label: `Next level: L${nextLevel.level}`, onClick: () => switchLevel(nextLevel) } : undefined}
        />
      )}
      <HowToPlaySheet game="wordpool" open={helpOpen} onClose={closeHelp} steps={HELP_STEPS} stars={HELP_STARS} />
    </>
  );
}

// A puzzle older than 7 days is in the paid library: the gate decides before the
// board starts.
export default function WordPoolPage() {
  return (
    <ArchiveGate game="Word Pool" todayPath="/wordpool/play">
      <WordPoolGame />
    </ArchiveGate>
  );
}
