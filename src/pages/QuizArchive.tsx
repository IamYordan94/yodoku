import { useState } from 'react';
import { Link } from 'react-router-dom';
import { getQuizNumber, QUIZ_LAUNCH_DATE } from '../utils/quizLogic';
import { addDays, dayNumber } from '../utils/calendar';
import { getTodayDateStr } from '../utils/dailySeed';
import { PAID_ENABLED, showsPlusHint } from '../utils/monetization';
import { usePlusActive } from '../utils/usePlusActive';
import { LockBadge, PlusSheet } from '../components/PlusLocked';
import { useFullActive } from '../utils/full/useFull';

// Past Quiz Master puzzles: /quiz/play?date=YYYY-MM-DD shows the same 10
// questions players had that day.
const DAYS = 30;
// With Yodoku+ the whole library is listed, this many more days per tap.
const MORE_DAYS = 60;

export default function QuizArchive() {
  const [lockOpen, setLockOpen] = useState(false);
  useFullActive(); // in the app, a buy in the lock sheet opens the locked days at once
  const [extraDays, setExtraDays] = useState(0);
  const plus = usePlusActive();
  const today = getTodayDateStr();
  // Every day before today, back to the first quiz.
  const allDays = Math.max(dayNumber(today, QUIZ_LAUNCH_DATE), 0);
  const shown = Math.min(allDays, DAYS + (plus ? extraDays : 0));
  const olderDays = allDays - shown;
  const dates = Array.from({ length: shown }, (_, i) => addDays(today, -(i + 1)));
  const rowStyle = {
    background: 'var(--qz-panel)',
    border: '2.5px solid var(--qz-ink)',
    borderRadius: '10px',
    boxShadow: '3px 3px 0 var(--qz-ink)',
    textDecoration: 'none',
    color: 'var(--qz-ink)',
  };

  return (
    <div>
      <PlusSheet open={lockOpen} onClose={() => setLockOpen(false)} context="Quiz Master" />
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-black m-0" style={{ fontFamily: "'JetBrains Mono', monospace", color: 'var(--qz-ink)' }}>
          QUIZ ARCHIVE
        </h2>
        <Link to="/quiz" className="text-sm font-bold underline" style={{ color: 'var(--qz-ink-soft)' }}>← Quiz home</Link>
      </div>

      <p className="text-sm font-semibold mb-4" style={{ color: 'var(--qz-ink-soft)' }}>
        Play any quiz from the last {dates.length} days. Same questions for everyone on that date.
      </p>

      <div className="flex flex-col gap-2">
        {dates.map((d) => {
          const label = (
            <span className="flex flex-col">
              <span className="font-black text-sm" style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                Quiz #{getQuizNumber(d)}
              </span>
              <span className="text-xs font-bold" style={{ color: 'var(--qz-ink-soft)' }}>{d}</span>
            </span>
          );
          return showsPlusHint(d) ? (
            <button
              key={d}
              type="button"
              onClick={() => setLockOpen(true)}
              className="flex items-center justify-between gap-3 px-4 py-3 w-full text-left"
              style={{ ...rowStyle, opacity: 0.75, cursor: 'pointer', fontFamily: 'inherit' }}
            >
              {label}
              <LockBadge />
            </button>
          ) : (
            <Link key={d} to={`/quiz/play?date=${d}`} className="flex items-center justify-between gap-3 px-4 py-3" style={rowStyle}>
              {label}
              <span className="font-black text-sm" style={{ color: 'var(--qz-accent)' }}>Play →</span>
            </Link>
          );
        })}
      </div>

      {PAID_ENABLED && olderDays > 0 && (plus ? (
        <button type="button" onClick={() => setExtraDays((n) => n + MORE_DAYS)} className="w-full text-sm font-bold mt-3"
          style={{ background: 'var(--qz-panel)', color: 'var(--qz-ink)', border: '2.5px solid var(--qz-ink)', borderRadius: '10px', padding: '11px 16px', cursor: 'pointer' }}>
          Show older quizzes ({olderDays} more)
        </button>
      ) : (
        <Link to="/plus" className="block text-sm font-bold text-center mt-3"
          style={{ color: 'var(--qz-ink)', border: '2.5px dashed var(--qz-ink)', borderRadius: '10px', padding: '11px 16px', textDecoration: 'none' }}>
          🔒 {olderDays} older quizzes are in the library. See Yodoku+ →
        </Link>
      ))}

      <p className="text-xs font-bold mt-4" style={{ color: 'var(--qz-ink-soft)' }}>
        Today is {today}. Archive plays don&apos;t change your daily streak.
      </p>
    </div>
  );
}
