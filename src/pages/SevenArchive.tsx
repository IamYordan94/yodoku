import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays } from '../utils/calendar';
import { getTodayDateStr } from '../utils/dailySeed';
import { sevenDaily, sevenNumber } from '../utils/sevenDaily';
import { showsPlusHint } from '../utils/monetization';
import { usePlusActive } from '../utils/usePlusActive';
import { LockBadge, PlusSheet } from '../components/PlusLocked';
import { useFullActive } from '../utils/full/useFull';

// Past 7 Letters boards, newest first: /seven/play?date=YYYY-MM-DD. Boards that
// have not been the daily board yet are not listed, so nothing is spoiled.

interface Board {
  id: number;
  letters: string[];
  center: string;
  words: string[];
  maxScore: number;
}

export default function SevenArchive() {
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [lockOpen, setLockOpen] = useState(false);
  useFullActive(); // in the app, a buy in the lock sheet opens the locked days at once
  usePlusActive(); // the locks open as soon as a pass is confirmed
  const today = getTodayDateStr();
  const daily = boards && boards.length > 0 ? sevenDaily(boards) : null;
  const past = daily
    ? Array.from({ length: Math.max(sevenNumber(today), 0) }, (_, i) => {
        const date = addDays(today, -(i + 1));
        return { date, ...daily.forDate(date) };
      })
    : [];

  useEffect(() => {
    let cancelled = false;
    fetch('/data/seven-boards.json')
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((j: { boards: Board[] }) => { if (!cancelled) setBoards(j.boards); })
      .catch(() => { if (!cancelled) setBoards([]); });
    return () => { cancelled = true; };
  }, []);

  return (
    <div>
      <PlusSheet open={lockOpen} onClose={() => setLockOpen(false)} context="7 Letters" />
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-black m-0" style={{ fontFamily: "'JetBrains Mono', monospace", color: 'var(--sv-ink)' }}>
          7 LETTERS ARCHIVE
        </h2>
        <Link to="/seven" className="text-sm font-bold underline" style={{ color: 'var(--sv-ink-soft)' }}>← 7 Letters home</Link>
      </div>

      {!boards ? (
        <p className="text-sm font-bold" style={{ color: 'var(--sv-ink-soft)' }}>Loading boards…</p>
      ) : (
        <>
          <p className="text-sm font-semibold mb-4" style={{ color: 'var(--sv-ink-soft)' }}>
            {past.length} past boards to replay. They don&apos;t affect your daily progress.
          </p>
          <div className="flex flex-col gap-2">
            {past.map(({ date, num, item: b }) => {
              const rowStyle = {
                background: 'var(--sv-panel)',
                border: '2.5px solid var(--sv-ink)',
                borderRadius: '10px',
                boxShadow: '3px 3px 0 var(--sv-ink)',
                textDecoration: 'none',
                color: 'var(--sv-ink)',
              };
              const label = (
                <span className="flex flex-col">
                  <span className="font-black text-sm" style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                    Board #{num} · {date}
                  </span>
                  <span className="text-xs font-bold" style={{ color: 'var(--sv-ink-soft)' }}>
                    {b.center.toUpperCase()}+{b.letters.filter((l) => l !== b.center).map((l) => l.toUpperCase()).join('')} · {b.words.length} words
                  </span>
                </span>
              );
              return showsPlusHint(date) ? (
                <button
                  key={date}
                  type="button"
                  onClick={() => setLockOpen(true)}
                  className="flex items-center justify-between gap-3 px-4 py-3 w-full text-left"
                  style={{ ...rowStyle, opacity: 0.75, cursor: 'pointer', fontFamily: 'inherit' }}
                >
                  {label}
                  <LockBadge />
                </button>
              ) : (
                <Link key={date} to={`/seven/play?date=${date}`} className="flex items-center justify-between gap-3 px-4 py-3" style={rowStyle}>
                  {label}
                  <span className="font-black text-sm" style={{ color: '#b3870a' }}>Play →</span>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
