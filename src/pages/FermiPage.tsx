import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import AdSlot from '../components/AdSlot';
import ShareCardModal from '../components/ShareCardModal';
import {
  type FermiState,
  type FermiGuess,
  initFermiState,
  fermiFeedback,
  fermiScale,
  formatNumber,
  shareFermiText,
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
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const label = kind === 'practice' ? 'practice' : `#${pick.num}`;

  useEffect(() => {
    if (state.won && kind === 'daily') markPlayed('fermi', date);
  }, [state.won, kind, date]);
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

  useEffect(() => {
    if (!state.over && inputRef.current) {
      inputRef.current.focus();
    }
  }, [state.attempts, state.over]);

  const handleSubmit = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    if (state.over) return;
    setError('');

    const v = readNumber(inputVal);
    if (v === null) {
      setError(inputVal.trim()
        ? 'I can’t read that as a number. Try 7000000, 7,000,000 or 7 million.'
        : 'Type a number first.');
      return;
    }
    if (v <= 0) {
      setError('Enter a number above zero.');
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
  }, [state.over, inputVal, pick]);

  const handleShare = useCallback(async () => {
    const score = state.won ? `${state.attempts}/6` : 'X/6';
    const text = shareFermiText(state.guesses, label, score, pick.item.prompt);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }, [state, label, pick]);

  const puzzle = pick.item;
  const answer = puzzle.answer;
  const typed = readNumber(inputVal);
  const scale = state.guesses.length > 0 ? fermiScale(state.guesses, state.over ? answer : undefined) : null;
  const pos = (x: number) => scale
    ? Math.max(2, Math.min(98, (Math.log10(x / scale.min) / Math.log10(scale.max / scale.min)) * 100))
    : 0;

  return (
    <div>
      {/* Resume sticker */}
      {resumed && <ResumeBanner date={`${state.attempts}/6 guesses in`} accent="var(--fm-orange)" />}

      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-black m-0 flex items-center gap-2"
          style={{ fontFamily: "'JetBrains Mono', monospace", color: 'var(--fm-ink)' }}>
          FERMI
          <span className="text-xs px-2 py-0.5 font-bold"
            style={{
              background: 'var(--fm-orange)',
              color: '#fff',
              border: '2px solid var(--fm-ink)',
              borderRadius: '4px',
              transform: 'rotate(1deg)',
            }}>
            {puzzle.category}
          </span>
          {kind !== 'daily' && (
            <span className="text-xs font-bold" style={{ color: 'var(--fm-ink-soft)' }}>
              {kind === 'practice' ? 'practice puzzle' : `puzzle of ${date}`}
            </span>
          )}
        </h2>
        <span className="text-xs font-bold"
          style={{
            background: 'var(--fm-accent)',
            color: '#fff',
            padding: '3px 10px',
            border: '2px solid var(--fm-ink)',
            borderRadius: '4px',
            transform: 'rotate(-1deg)',
          }}>
          6 tries · ±5%
        </span>
      </div>

      {/* Prompt card */}
      <div style={{
        background: 'var(--fm-panel)',
        border: '2.5px solid var(--fm-ink)',
        borderRadius: '12px',
        padding: '18px 20px',
        boxShadow: '4px 4px 0 var(--fm-ink)',
        marginBottom: '16px',
      }}>
        <p className="text-lg font-black m-0 mb-1" style={{ color: 'var(--fm-ink)' }}>{puzzle.prompt}</p>
        <p className="text-sm font-bold m-0" style={{ color: 'var(--fm-ink-soft)', fontFamily: "'JetBrains Mono', monospace" }}>
          {puzzle.units ? `Answer in ${puzzle.units}` : ''}
        </p>
      </div>

      {/* Input form */}
      {!state.over && (
        <form onSubmit={handleSubmit} className="flex gap-2 mb-2">
          <input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            aria-label="Your guess"
            aria-describedby="fermi-reads-as"
            autoComplete="off"
            value={inputVal}
            onChange={e => { setInputVal(e.target.value); setError(''); }}
            placeholder="e.g. 7 million"
            disabled={state.over}
            style={{
              flex: 1,
              minWidth: 0,
              background: 'var(--fm-panel)',
              border: '2.5px solid var(--fm-ink)',
              borderRadius: '8px',
              padding: '10px 14px',
              fontWeight: 700,
              fontSize: '16px',
              color: 'var(--fm-ink)',
              boxShadow: '3px 3px 0 var(--fm-ink)',
              outline: 'none',
              fontFamily: "'JetBrains Mono', monospace",
            }}
          />
          <button type="submit" data-haptic
            style={{
              flexShrink: 0,
              background: 'var(--fm-ink)',
              color: 'var(--fm-bg)',
              border: '2.5px solid var(--fm-ink)',
              borderRadius: '8px',
              padding: '10px 20px',
              fontWeight: 700,
              fontSize: '14px',
              boxShadow: '3px 3px 0 rgba(0,0,0,0.25)',
              cursor: 'pointer',
            }}>
            Guess
          </button>
        </form>
      )}
      {!state.over && (
        <p id="fermi-reads-as" aria-live="polite" className="text-sm font-bold m-0 mb-3"
          style={{ color: error ? '#c22f2f' : 'var(--fm-ink-soft)', minHeight: '20px' }}>
          {error || (typed !== null && typed > 0
            ? `Your guess: ${spellOut(typed)}${puzzle.units ? ' ' + puzzle.units : ''}`
            : inputVal.trim() ? '…' : '')}
        </p>
      )}
      {/* Number pad for mobile */}
      {!state.over && (
        <div className="grid grid-cols-3 gap-2 mb-4 max-w-[320px] mx-auto">
          {['7','8','9','4','5','6','1','2','3','.','0','⌫',' thousand',' million',' billion'].map((key) => (
            <button key={key} data-haptic
              type="button"
              onClick={() => {
                setError('');
                if (key === '⌫') {
                  setInputVal(prev => prev.replace(/(\s*[a-z]+|.)$/i, ''));
                } else {
                  setInputVal(prev => (key.length > 1 ? prev.replace(/\s*[a-z]+$/i, '') : prev) + key);
                }
              }}
              style={{
                background: 'var(--fm-panel)',
                border: '2.5px solid var(--fm-ink)',
                borderRadius: '8px',
                padding: '10px 0',
                fontWeight: 800,
                fontSize: key.length > 1 ? '12px' : '18px',
                color: 'var(--fm-ink)',
                boxShadow: '3px 3px 0 var(--fm-ink)',
                cursor: 'pointer',
                fontFamily: "'JetBrains Mono', monospace",
              }}>
              {key.trim()}
            </button>
          ))}
        </div>
      )}

      {/* Feedback */}
      {state.guesses.length > 0 && !state.over && (
        (() => {
          const last = state.guesses[state.guesses.length - 1];
          return (
            <div className="text-sm font-bold mb-4" style={{ color: 'var(--fm-ink)' }}>
              {last.fb.direction === 'lower' ? '↓ Lower' : '↑ Higher'}
              {' — your guess is '}{last.fb.times}{last.fb.direction === 'lower' ? ' too high' : ' too low'}
            </div>
          );
        })()
      )}

      {/* Guess history */}
      {state.guesses.length > 0 && (
        <div className="flex flex-col gap-2 mb-4">
          {state.guesses.map((g, i) => (
            <div key={i} className="flex items-center gap-2">
              <span style={{
                width: '28px', height: '28px',
                background: MARK_COLORS[g.fb.color],
                border: '2px solid var(--fm-ink)',
                borderRadius: '6px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }} />
              <span className="font-bold text-sm" style={{ fontFamily: "'JetBrains Mono', monospace", color: 'var(--fm-ink)' }}>
                {formatNumber(g.guess)}
              </span>
              <span className="text-xs font-bold" style={{ color: 'var(--fm-ink-soft)' }}>
                {g.fb.win ? '✓ WIN!' : g.fb.direction === 'lower' ? `↓ ${g.fb.times} too high` : `↑ ${g.fb.times} too low`}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Log-scale chart */}
      {scale && (
        <div className="mb-4" style={{ display: 'block' }}>
          <div className="flex justify-between items-center text-[10px] font-bold mb-1"
            style={{ color: 'var(--fm-ink-soft)', fontFamily: "'JetBrains Mono', monospace" }}>
            <span>{formatNumber(scale.min)}{scale.openLow && !state.over ? ' or less' : ''}</span>
            <span style={{ opacity: 0.85 }}>
              {state.over ? `your guesses${puzzle.units ? `, in ${puzzle.units}` : ''}` : 'orange: where the answer can still be'}
            </span>
            <span>{formatNumber(scale.max)}{scale.openHigh && !state.over ? ' or more' : ''}</span>
          </div>
          <div style={{
            position: 'relative',
            height: '24px',
            background: 'var(--fm-panel)',
            border: '2px solid var(--fm-ink)',
            borderRadius: '12px',
            overflow: 'hidden',
          }}>
            {/* Where the answer can still be, from the feedback so far */}
            {!state.over && (
              <div style={{
                position: 'absolute',
                left: `${pos(scale.low)}%`,
                width: `${Math.max(1, pos(scale.high) - pos(scale.low))}%`,
                top: 0,
                bottom: 0,
                background: 'var(--fm-orange)',
                opacity: 0.35,
              }} />
            )}
            {/* The answer itself: only once the game is over */}
            {state.over && (
              <div style={{
                position: 'absolute',
                left: `${pos(answer)}%`,
                top: '3px',
                width: '14px',
                height: '14px',
                background: 'var(--fm-ink)',
                border: '2.5px solid var(--fm-ink)',
                borderRadius: '50%',
                transform: 'translateX(-50%)',
                zIndex: 10,
                boxShadow: '0 0 0 3px var(--fm-bg)',
              }} />
            )}
            {/* Guess markers */}
            {state.guesses.map((g, i) => (
              <div key={i} style={{
                position: 'absolute',
                left: `${pos(g.guess)}%`,
                top: '5px',
                width: '8px',
                height: '8px',
                background: MARK_COLORS[g.fb.color],
                border: '1.5px solid var(--fm-ink)',
                borderRadius: '50%',
                transform: 'translateX(-50%)',
                zIndex: 5,
              }} />
            ))}
          </div>
        </div>
      )}

      {/* Win/lose message */}
      {state.over && (
        <p className="text-sm font-black mb-4" style={{ color: state.won ? '#39c96b' : 'var(--fm-accent)' }}>
          {state.won
            ? `🎯 Solved in ${state.attempts} guess${state.attempts === 1 ? '' : 'es'}!`
            : `Out of tries. The answer was ${formatNumber(answer)}${puzzle.units ? ' ' + puzzle.units : ''}.`}
        </p>
      )}

      {/* Reveal */}
      {state.over && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          style={{
            background: 'var(--fm-panel)',
            border: '3px solid var(--fm-ink)',
            borderRadius: '12px',
            padding: '20px',
            boxShadow: '6px 6px 0 var(--fm-ink)',
            position: 'relative',
          }}
        >
          <span style={{
            position: 'absolute', top: '-14px', right: '16px',
            background: state.won ? '#39c96b' : 'var(--fm-accent)',
            color: '#fff',
            padding: '4px 12px',
            border: '2.5px solid var(--fm-ink)',
            borderRadius: '6px',
            fontWeight: 900,
            fontSize: '12px',
            transform: 'rotate(2deg)',
            fontFamily: "'JetBrains Mono', monospace",
          }}>
            {state.won ? 'WIN ✓' : 'ANSWER'}
          </span>
          <div style={{
            display: 'inline-block',
            background: 'var(--fm-orange)',
            color: '#fff',
            padding: '2px 10px',
            border: '2px solid var(--fm-ink)',
            borderRadius: '4px',
            fontWeight: 800,
            fontSize: '11px',
            transform: 'rotate(1deg)',
            marginBottom: '8px',
            fontFamily: "'JetBrains Mono', monospace",
          }}>
            the answer
          </div>
          <h3 className="text-lg font-black m-0 mt-1 mb-2" style={{ color: 'var(--fm-ink)' }}>
            {formatNumber(puzzle.answer)}{puzzle.units ? ' ' + puzzle.units : ''}
          </h3>
          <p className="text-sm font-bold leading-relaxed m-0 mb-2" style={{ color: 'var(--fm-ink-soft)' }}>{puzzle.reveal}</p>
          {puzzle.citation && (
            <a href={puzzle.citation} target="_blank" rel="noopener"
              className="text-xs font-bold underline mb-3 inline-block"
              style={{ color: 'var(--fm-ink-soft)' }}>
              Source
            </a>
          )}
          <div className="flex gap-2 mt-3">
            <button onClick={handleShare}
              style={{
                background: 'var(--fm-ink)',
                color: 'var(--fm-bg)',
                border: '2.5px solid var(--fm-ink)',
                borderRadius: '8px',
                padding: '8px 16px',
                fontWeight: 700,
                fontSize: '13px',
                boxShadow: '3px 3px 0 rgba(0,0,0,0.25)',
                cursor: 'pointer',
              }}>
              {copied ? 'Copied!' : 'Copy share'}
            </button>
            <button onClick={() => setCardOpen(true)}
              style={{
                background: 'var(--fm-accent)',
                color: 'var(--fm-ink)',
                border: '2.5px solid var(--fm-ink)',
                borderRadius: '8px',
                padding: '8px 16px',
                fontWeight: 700,
                fontSize: '13px',
                boxShadow: '3px 3px 0 rgba(0,0,0,0.25)',
                cursor: 'pointer',
              }}>
              Share card
            </button>
            <button onClick={onPractice}
              style={{
                background: 'var(--fm-panel)',
                color: 'var(--fm-ink)',
                border: '2.5px solid var(--fm-ink)',
                borderRadius: '8px',
                padding: '8px 16px',
                fontWeight: 700,
                fontSize: '13px',
                boxShadow: '3px 3px 0 rgba(0,0,0,0.15)',
                cursor: 'pointer',
              }}>
              Practice another
            </button>
          </div>
        </motion.div>
      )}
      {state.over && <AdSlot slot="fermi-results" minHeight={110} />}

      <ShareCardModal
        open={cardOpen}
        onClose={() => setCardOpen(false)}
        options={{
          gameId: `fermi-${pick.num}`,
          title: 'FERMI',
          accentColor: '#ff6b35',
          lines: [
            state.won ? 'WIN ✓' : 'missed it',
            puzzle.prompt,
            `answer: ${formatNumber(answer)}${puzzle.units ? ' ' + puzzle.units : ''}`,
          ],
        }}
        shareText={shareFermiText(state.guesses, label, state.won ? `${state.attempts}/6` : 'X/6', puzzle.prompt)}
      />
    </div>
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
