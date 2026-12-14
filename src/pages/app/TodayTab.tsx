// The app's home: today's progress and the seven games. App only (App.tsx).
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import '../../components/app/app.css';
import NextDailyCountdown from '../../components/NextDailyCountdown';
import NativeReminderCard from '../../components/NativeReminderCard';
import UpdateNotice from '../../components/UpdateNotice';
import { useGamesWaitingForUpdate } from '../../utils/appSupply';
import type { SupplyGame } from '../../utils/supply';
import { useDoneIds } from '../../components/game/useDoneIds';
import { useToday } from '../../components/app/useToday';
import { GAME_META, GAME_ORDER, gamePath, type GameId } from '../../utils/gameMeta';
import { markDone, nextUndone } from '../../utils/doneLog';
import { finishedInSavedGames } from '../../utils/savedDone';
import { recordToday } from '../../utils/playLog';
import { currentStreak } from '../../utils/playLogCore';

const dateLine = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

// The supply list names Change by One 'cbo'.
const SUPPLY_KEY: Record<GameId, SupplyGame> = {
  lettermix: 'lettermix', changebyone: 'cbo', wordpool: 'wordpool', orderle: 'orderle', fermi: 'fermi', quiz: 'quiz', seven: 'seven',
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default function TodayTab() {
  const today = useToday();
  const done = useDoneIds(today);
  // Games finished before the done list existed (update day) are added from
  // their own saved data; markDone redraws the page and ignores repeats.
  useEffect(() => {
    for (const id of finishedInSavedGames(today)) markDone(id, today);
  }, [today]);
  // Counted on every redraw, and the page redraws when the done list changes.
  const streak = currentStreak(recordToday(), today);
  const waiting = useGamesWaitingForUpdate();
  const next = nextUndone(GAME_ORDER, done) as GameId | null;

  return (
    <div className="yk-tabpage">
      <header className="yk-tabhead">
        <div className="yk-brand">
          <span className="yk-brand__y" aria-hidden="true">Y</span>
          <span className="yk-brand__name">YODOKU</span>
        </div>
        <span className="yk-chip" aria-label={`Streak: ${plural(streak, 'day')}`}>
          <svg className="yk-app-ic" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .5 1.5 1.5 2 2 2 0-3-1-5 1-8z" />
          </svg>
          {plural(streak, 'day')}
        </span>
      </header>

      <div className="yk-tabpage__body">
        <div>
          <div className="yk-mono" style={{ marginBottom: 8 }}>{dateLine(today)}</div>
          <NextDailyCountdown />
        </div>

        <section className="yk-acard yk-today" aria-label="Today">
          <div className="yk-mono">Today</div>
          <div className="yk-today__count" data-yk-today-count>{done.length} of 7</div>
          <div className="yk-today__bar" aria-hidden="true">
            {GAME_ORDER.map((id) => (
              <span
                key={id}
                className="yk-today__seg"
                data-yk-seg
                data-on={done.includes(id) ? '' : undefined}
                style={{ ['--yk-accent' as string]: GAME_META[id].accent }}
              />
            ))}
          </div>
          {next ? (
            <Link to={gamePath(next)} className="yk-abtn" data-yk-playnext>
              PLAY NEXT {GAME_META[next].name}
            </Link>
          ) : (
            <div className="yk-abtn yk-abtn--quiet" role="status">All 7 done</div>
          )}
        </section>

        <div className="yk-rows">
          {GAME_ORDER.map((id) => {
            const meta = GAME_META[id];
            const isDone = done.includes(id);
            const isWaiting = waiting.includes(SUPPLY_KEY[id]);
            return (
              <Link
                key={id}
                to={gamePath(id)}
                className="yk-arow"
                data-yk-row
                data-done={isDone ? '' : undefined}
                aria-label={`${meta.name}, ${meta.kind}${isDone ? ', done' : ''}${isWaiting ? ', new after update' : ''}`}
              >
                <span className="yk-row__tile" style={{ background: meta.accent }} aria-hidden="true">{meta.initial}</span>
                <span className="yk-row__text">
                  <span className="yk-row__name">{meta.name}</span>
                  <span className="yk-row__kind">{meta.kind}</span>
                  {isWaiting && <span className="yk-row__new" data-yk-new>new after update</span>}
                </span>
                <span className="yk-row__end" aria-hidden="true">
                  {isDone ? (
                    <svg className="yk-app-ic" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                  ) : id === next ? (
                    <span className="yk-row__play">PLAY</span>
                  ) : (
                    <svg className="yk-app-ic" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg>
                  )}
                </span>
              </Link>
            );
          })}
        </div>

        {/* New puzzles come with the next update (as on the old Home). */}
        <UpdateNotice games={waiting} />

        {/* Daily reminder nudge: shown until the reminder is switched on (it stays in Settings). */}
        <NativeReminderCard />
      </div>
    </div>
  );
}
