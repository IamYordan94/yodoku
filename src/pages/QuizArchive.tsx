import { Link } from 'react-router-dom';
import { getQuizNumber, QUIZ_LAUNCH_DATE } from '../utils/quizLogic';
import { addDays } from '../utils/calendar';
import { getTodayDateStr } from '../utils/dailySeed';

// Past Quiz Master puzzles: /quiz/play?date=YYYY-MM-DD shows the same 10
// questions players had that day.
const DAYS = 30;

export default function QuizArchive() {
  const today = getTodayDateStr();
  const dates = Array.from({ length: DAYS }, (_, i) => addDays(today, -(i + 1)))
    .filter((d) => d >= QUIZ_LAUNCH_DATE);

  return (
    <div>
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
        {dates.map((d) => (
          <Link
            key={d}
            to={`/quiz/play?date=${d}`}
            className="flex items-center justify-between gap-3 px-4 py-3"
            style={{
              background: 'var(--qz-panel)',
              border: '2.5px solid var(--qz-ink)',
              borderRadius: '10px',
              boxShadow: '3px 3px 0 var(--qz-ink)',
              textDecoration: 'none',
              color: 'var(--qz-ink)',
            }}
          >
            <span className="flex flex-col">
              <span className="font-black text-sm" style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                Quiz #{getQuizNumber(d)}
              </span>
              <span className="text-xs font-bold" style={{ color: 'var(--qz-ink-soft)' }}>{d}</span>
            </span>
            <span className="font-black text-sm" style={{ color: 'var(--qz-accent)' }}>Play →</span>
          </Link>
        ))}
      </div>

      <p className="text-xs font-bold mt-4" style={{ color: 'var(--qz-ink-soft)' }}>
        Today is {today}. Archive plays don&apos;t change your daily streak.
      </p>
    </div>
  );
}
