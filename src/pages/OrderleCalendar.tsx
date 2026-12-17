import { useState } from 'react';
import { Link } from 'react-router-dom';
import { orderleDaily } from '../utils/bankDaily';
import { addDays, dayNumber } from '../utils/calendar';
import { getTodayDateStr } from '../utils/dailySeed';
import { isDayLocked } from '../utils/monetization';
import { isNativeApp } from '../utils/platform';
import { LockBadge, LockSheet } from '../components/LockSheet';
import { useFullActive } from '../utils/full/useFull';

const DAYS_SHOWN = 19;

export default function OrderleCalendar() {
  const [lockOpen, setLockOpen] = useState(false);
  useFullActive(); // in the app, a buy in the lock sheet opens the locked days at once

  const today = getTodayDateStr();
  // Every day since the first puzzle, today included.
  const allDays = Math.max(dayNumber(today, orderleDaily.start) + 1, 1);
  const shown = Math.min(allDays, DAYS_SHOWN);
  const dates = Array.from({ length: shown }, (_, i) => addDays(today, -i))
    .filter((dateStr) => dateStr >= orderleDaily.start)
    .map((dateStr) => ({
      dateStr,
      label: dateStr === today
        ? 'Today'
        : new Date(dateStr + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
    }));

  return (
    <div className="space-y-4">
      <LockSheet open={lockOpen} onClose={() => setLockOpen(false)} context="ORDERLE" />
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-black flex items-center gap-2" style={{ fontFamily: "'JetBrains Mono', monospace", color: 'var(--ol-ink)' }}>
          ORDERLE
          <span className="text-xs px-2 py-0.5 font-bold" style={{ background: '#d9f24b', border: '2px solid var(--ol-ink)', borderRadius: '4px' }}>
            calendar
          </span>
        </h2>
        <Link to="/orderle" className="text-sm font-bold" style={{ color: 'var(--ol-ink-soft)', textDecoration: 'none' }}>
          ← Back
        </Link>
      </div>

      <p className="text-sm font-bold" style={{ color: 'var(--ol-ink-soft)' }}>
        {isNativeApp()
          ? <>Play any puzzle from the last few weeks. Past puzzles don&apos;t change today&apos;s progress.</>
          : <>On the website you can play today&apos;s puzzle. Every past day is in the Yodoku app.</>}
      </p>

      <div className="flex flex-col gap-3">
        {dates.map((d, i) => {
          const { num, item: p } = orderleDaily.forDate(d.dateStr);
          const locked = isDayLocked(d.dateStr);
          const tile = (
            <div style={{
              background: 'var(--ol-panel)', border: '2.5px solid var(--ol-ink)',
              borderRadius: '12px', padding: '14px 18px',
              boxShadow: i === 0 ? '6px 6px 0 var(--ol-ink)' : '4px 4px 0 var(--ol-ink)',
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
              opacity: locked ? 0.72 : 1,
            }}>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="font-black text-sm" style={{ color: 'var(--ol-ink)' }}>{d.label}</span>
                  {i === 0 && <span className="text-[10px] px-2 py-0.5 font-bold rounded" style={{ background: '#d9f24b', border: '2px solid var(--ol-ink)' }}>today</span>}
                </div>
                <p className="text-xs font-bold mt-1 truncate" style={{ color: 'var(--ol-ink-soft)' }}>{p.rule}</p>
              </div>
              {locked ? <LockBadge /> : (
                <span className="text-xs font-bold flex-shrink-0 px-2 py-1 rounded"
                  style={{ background: '#39c96b', color: '#141414', border: '2px solid var(--ol-ink)' }}>
                  #{num} · {p.difficulty}
                </span>
              )}
            </div>
          );
          return locked ? (
            <button key={d.dateStr} type="button" onClick={() => setLockOpen(true)} className="w-full text-left"
              style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer' }}>
              {tile}
            </button>
          ) : (
            <Link key={d.dateStr} to={`/orderle/play?date=${d.dateStr}`} className="w-full text-left" style={{ textDecoration: 'none' }}>
              {tile}
            </Link>
          );
        })}
      </div>

    </div>
  );
}
