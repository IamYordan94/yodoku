// Past days of the app: a month grid with how many of the seven games were done,
// and a day card to play the ones that were missed. App only (App.tsx).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import '../../components/app/app.css';
import { useDoneIds } from '../../components/game/useDoneIds';
import { useToday } from '../../components/app/useToday';
import { GAME_META, GAME_ORDER, gamePath, type GameId } from '../../utils/gameMeta';
import { ALL_GAMES_START } from '../../utils/gameStarts';
import { doneIdsFor, loadDoneLog } from '../../utils/doneLog';
import { loadPlayLog } from '../../utils/playLog';
import { showsPlusHint } from '../../utils/monetization';
import { useFullActive } from '../../utils/full/useFull';
import { PlusSheet } from '../../components/PlusLocked';

const WEEKDAYS: [string, string][] = [
  ['M', 'Monday'], ['T', 'Tuesday'], ['W', 'Wednesday'], ['T', 'Thursday'], ['F', 'Friday'], ['S', 'Saturday'], ['S', 'Sunday'],
];

const pad = (n: number) => String(n).padStart(2, '0');
const dateOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const longDate = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export default function PastTab() {
  const today = useToday();
  useFullActive(); // the day card opens up as soon as Yodoku Full is bought
  const todayDone = useDoneIds(today);
  // Read when the tab opens: nothing here changes while the tab is on screen except today.
  const [logs] = useState(() => ({ play: loadPlayLog(), done: loadDoneLog() }));
  const firstMonth = ALL_GAMES_START.slice(0, 7);
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [selected, setSelected] = useState<string | null>(null);

  const [y, m0] = month.split('-').map(Number);
  const m = m0 - 1;
  const doneOn = (date: string): string[] =>
    date === today ? todayDone : doneIdsFor(logs.play, logs.done, date);

  const move = (by: number) => {
    const d = new Date(y, m + by, 1);
    setMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
    setSelected(null);
  };

  const lead = (new Date(y, m, 1).getDay() + 6) % 7; // Monday first
  const days = new Date(y, m + 1, 0).getDate();
  const title = new Date(y, m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <div className="yk-tabpage">
      <header className="yk-tabhead">
        <span className="yk-brand__name">PAST PUZZLES</span>
      </header>
      <div className="yk-tabpage__body">
        <section className="yk-acard yk-calcard" aria-label="Calendar">
        <div className="yk-month">
          <button type="button" className="yk-month__btn" data-yk-prev aria-label="Previous month" disabled={month <= firstMonth} onClick={() => move(-1)}>
            <svg className="yk-app-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          </button>
          <div className="yk-month__title" data-yk-month aria-live="polite">{title}</div>
          <button type="button" className="yk-month__btn" data-yk-next aria-label="Next month" disabled={month >= thisMonth} onClick={() => move(1)}>
            <svg className="yk-app-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
          </button>
        </div>

        <div className="yk-grid">
          {WEEKDAYS.map(([short, full], i) => (
            <abbr key={i} className="yk-mono yk-grid__wd" data-yk-weekday title={full} aria-label={full} style={{ textDecoration: 'none' }}>{short}</abbr>
          ))}
          {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
          {Array.from({ length: days }, (_, i) => {
            const d = i + 1;
            const date = dateOf(y, m, d);
            if (date < ALL_GAMES_START || date > today) {
              return (
                <span key={date} className="yk-day" data-yk-day={date} data-plain="">{d}</span>
              );
            }
            const n = doneOn(date).length;
            const isToday = date === today;
            const locked = !isToday && showsPlusHint(date); // older than 7 days, without Yodoku Full
            return (
              <button
                key={date}
                type="button"
                className="yk-day"
                data-yk-day={date}
                data-today={isToday ? '' : undefined}
                data-gold={!isToday && n === 7 ? '' : undefined}
                data-empty={!isToday && n === 0 ? '' : undefined}
                data-selected={selected === date ? '' : undefined}
                aria-pressed={selected === date}
                aria-label={`${longDate(date)}, ${n} of 7 done${locked ? ', locked' : ''}`}
                onClick={() => setSelected(date)}
              >
                {d}
                {(isToday || (n > 0 && n < 7)) && <small>{n}/7</small>}
                {locked && (
                  <svg className="yk-day__lock" data-yk-lock viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="5" y="11" width="14" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
        </section>

        <div className="yk-legend" aria-hidden="true">
          <span><i className="yk-legend__all" />All 7 played</span>
          <span><i className="yk-legend__some" />Some played</span>
          <span><i className="yk-legend__none" />Missed</span>
        </div>

        {selected && <DayCard date={selected} today={today} done={doneOn(selected)} />}
      </div>
    </div>
  );
}

function DayCard({ date, today, done }: { date: string; today: string; done: string[] }) {
  const [offer, setOffer] = useState(false);
  const locked = date !== today && showsPlusHint(date);
  const missed = GAME_ORDER.filter((id) => !done.includes(id));
  // Today's games open as today's puzzle; a past day opens that day's.
  const to = (id: GameId) => (date === today ? gamePath(id) : gamePath(id, date));
  return (
    <section className="yk-acard yk-daycard" data-yk-daycard aria-label={longDate(date)}>
      <div>
        <div className="yk-mono">{longDate(date)}</div>
        <div style={{ fontWeight: 900, fontSize: 22, marginTop: 4 }}>{done.length} of 7 done</div>
      </div>
      <div>
        {GAME_ORDER.map((id) => {
          const isDone = done.includes(id);
          return (
            <Link
              key={id}
              to={to(id)}
              className="yk-daycard__game"
              data-yk-game={id}
              data-done={isDone ? '' : undefined}
              style={{ ['--yk-accent' as string]: GAME_META[id].accent }}
            >
              <span className="yk-daycard__tile" aria-hidden="true">{GAME_META[id].initial}</span>
              <span className="yk-daycard__name">{GAME_META[id].name}</span>
              {/* A locked day keeps the player's own results; opening a game still needs Full. */}
              <span className="yk-mono">{isDone ? 'Done' : locked ? 'Locked' : 'Missed'}</span>
            </Link>
          );
        })}
      </div>
      {locked ? (
        <button type="button" className="yk-abtn" data-yk-open-full onClick={() => setOffer(true)}>
          Open with Yodoku Full
        </button>
      ) : missed.length > 0 ? (
        <Link to={to(missed[0])} className="yk-abtn" data-yk-missed>
          Play the {missed.length} you missed
        </Link>
      ) : (
        <div className="yk-abtn yk-abtn--quiet" role="status">All 7 done</div>
      )}
      <PlusSheet open={offer} onClose={() => setOffer(false)} />
    </section>
  );
}
