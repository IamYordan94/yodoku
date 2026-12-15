// Stats.tsx — the player's streak and the days they played.
// Counted on this device from the list of played days (utils/playLog.ts).

import { useState } from 'react';
import { Link } from 'react-router-dom';
import SubPageHeader from '../components/SubPageHeader';
import { getTodayProgress } from '../utils/dailyProgress';
import { getTodayDateStr } from '../utils/dailySeed';
import { recordToday } from '../utils/playLog';
import { bestStreak, currentStreak, lastDays, playTotals } from '../utils/playLogCore';

const mono = "'JetBrains Mono', ui-monospace, monospace";

const card = {
  background: 'var(--yodoku-panel)',
  border: '2.5px solid var(--yodoku-ink)',
  borderRadius: '12px',
  boxShadow: '4px 4px 0 var(--yodoku-ink)',
} as const;

function Figure({ value, label, lime = false }: { value: number; label: string; lime?: boolean }) {
  return (
    <div style={{ ...card, background: lime ? 'var(--yodoku-lime)' : card.background, padding: '14px 12px', textAlign: 'center' }}>
      <div style={{ fontFamily: mono, fontWeight: 800, fontSize: '32px', lineHeight: 1, color: 'var(--yodoku-ink)' }}>{value}</div>
      <div
        className="text-[10px] font-black uppercase"
        style={{ fontFamily: mono, letterSpacing: '0.12em', marginTop: 8, color: lime ? 'var(--yodoku-ink)' : 'var(--yodoku-ink-soft)' }}
      >
        {label}
      </div>
    </div>
  );
}

function Heading({ children }: { children: string }) {
  return (
    <h2
      className="m-0 mb-2 text-[11px] font-black uppercase"
      style={{ fontFamily: mono, letterSpacing: '0.16em', color: 'var(--yodoku-ink-soft)', marginTop: 26 }}
    >
      {children}
    </h2>
  );
}

const longDate = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

export default function Stats() {
  // Read once, when the screen opens.
  const [today] = useState(() => getTodayDateStr());
  const [log] = useState(() => recordToday());
  const [games] = useState(() => getTodayProgress());
  const totals = playTotals(log);
  const streak = currentStreak(log, today);
  const weeks = lastDays(log, today, 28);
  const playedToday = (log[today]?.length ?? 0) > 0;

  return (
    <div className="yodoku-plate min-h-screen">
      <SubPageHeader title="Statistics" />

      <main className="max-w-[680px] mx-auto px-4 py-6" style={{ color: 'var(--yodoku-ink)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
          <Figure value={streak} label={streak === 1 ? 'day in a row' : 'days in a row'} lime />
          <Figure value={bestStreak(log)} label="longest streak" />
          <Figure value={totals.days} label={totals.days === 1 ? 'day played' : 'days played'} />
          <Figure value={totals.games} label={totals.games === 1 ? 'game played' : 'games played'} />
        </div>

        <p className="m-0 mt-4 text-[13px] font-semibold" style={{ color: 'var(--yodoku-ink-soft)' }}>
          {totals.days === 0
            ? 'Play any game today and your streak starts.'
            : playedToday
              ? 'Today counts. Come back tomorrow to keep the streak going.'
              : streak > 0
                ? 'Play any game before midnight to keep your streak.'
                : 'Play any game today to start a new streak.'}
          {totals.fullDays > 0 && ` You played all seven games on ${totals.fullDays} ${totals.fullDays === 1 ? 'day' : 'days'}.`}
        </p>

        <Heading>The last four weeks</Heading>
        <div style={{ ...card, padding: '14px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '6px' }}>
            {weeks.map((day) => {
              const full = day.played === 7;
              return (
                <div
                  key={day.date}
                  title={`${longDate(day.date)}: ${day.played} of 7`}
                  style={{
                    aspectRatio: '1',
                    borderRadius: '8px',
                    border: `2px solid ${day.played > 0 ? 'var(--yodoku-ink)' : 'rgba(20,20,20,0.16)'}`,
                    background: full ? 'var(--yodoku-ink)' : day.played > 0 ? 'var(--yodoku-lime)' : 'transparent',
                    color: full ? 'var(--yodoku-lime)' : 'var(--yodoku-ink)',
                    display: 'grid',
                    placeItems: 'center',
                    fontFamily: mono,
                    fontWeight: 800,
                    fontSize: '13px',
                    outline: day.date === today ? '2.5px solid var(--yodoku-ink)' : 'none',
                    outlineOffset: '2px',
                  }}
                >
                  {day.played > 0 ? day.played : ''}
                </div>
              );
            })}
          </div>
          <p className="m-0 mt-3 text-[11.5px] font-semibold" style={{ color: 'var(--yodoku-ink-soft)' }}>
            One square is one day, today is the last one. The number is how many of the seven games you played.
          </p>
        </div>

        <Heading>Days played, by game</Heading>
        <div style={{ ...card, padding: '6px 14px' }}>
          {games.map((game, i) => (
            <Link
              key={game.id}
              to={game.to}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                minHeight: '46px',
                borderTop: i === 0 ? 'none' : '2px dashed rgba(20,20,20,0.14)',
                color: 'var(--yodoku-ink)',
                textDecoration: 'none',
              }}
            >
              <span
                aria-hidden="true"
                style={{ width: 16, height: 16, borderRadius: 5, border: '2px solid var(--yodoku-ink)', background: game.accent, flexShrink: 0 }}
              />
              <span style={{ flex: 1, fontWeight: 700, fontSize: '14px' }}>{game.label}</span>
              <span style={{ fontFamily: mono, fontWeight: 800, fontSize: '14px' }}>{totals.perGame[game.id] ?? 0}</span>
            </Link>
          ))}
        </div>

        <p className="m-0 mt-5 text-[11.5px] font-semibold" style={{ color: 'var(--yodoku-ink-soft)' }}>
          {totals.since
            ? `Counted on this device since ${longDate(totals.since)}.`
            : 'Counted on this device, starting with your first game.'}
        </p>
      </main>
    </div>
  );
}
