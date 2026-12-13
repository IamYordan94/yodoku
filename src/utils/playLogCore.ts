// playLogCore.ts — which games were played on which day.
//
// This is what the streak and the statistics screen are counted from. The file
// has no imports, so scripts/test-play-log.mjs can run it directly.

/** '2026-12-13' -> ['quiz', 'seven'] */
export type PlayLog = Record<string, string[]>;

export const GAME_IDS = ['lettermix', 'changebyone', 'wordpool', 'orderle', 'fermi', 'quiz', 'seven'] as const;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** More than two years of days: old ones beyond this are dropped. */
const KEEP_DAYS = 800;

function shiftDay(date: string, by: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10);
}

export const dayBefore = (date: string): string => shiftDay(date, -1);

/** Reads what was stored. Anything that is not a real day or a known game is left out. */
export function readPlayLog(raw: string | null): PlayLog {
  const log: PlayLog = {};
  if (!raw) return log;
  try {
    const stored: unknown = JSON.parse(raw);
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return log;
    for (const [date, ids] of Object.entries(stored as Record<string, unknown>)) {
      if (!DAY.test(date) || !Array.isArray(ids)) continue;
      const known = GAME_IDS.filter((id) => ids.includes(id));
      if (known.length > 0) log[date] = known;
    }
  } catch {
    /* unreadable: start empty */
  }
  return log;
}

/** Adds games to a day. Returns the new log, or null when nothing changed. */
export function addPlayed(log: PlayLog, date: string, ids: readonly string[]): PlayLog | null {
  if (!DAY.test(date)) return null;
  const had = log[date] ?? [];
  const now = GAME_IDS.filter((id) => had.includes(id) || ids.includes(id));
  if (now.length === had.length) return null;
  const next: PlayLog = { ...log, [date]: now };
  const days = Object.keys(next).sort();
  for (const old of days.slice(0, Math.max(0, days.length - KEEP_DAYS))) delete next[old];
  return next;
}

const played = (log: PlayLog, date: string): boolean => (log[date]?.length ?? 0) > 0;

/**
 * Days in a row with at least one game, counted back from today. A day that has
 * not been played yet does not break the streak: it still has until midnight.
 */
export function currentStreak(log: PlayLog, today: string): number {
  let day = played(log, today) ? today : dayBefore(today);
  let streak = 0;
  while (played(log, day)) {
    streak++;
    day = dayBefore(day);
  }
  return streak;
}

export function bestStreak(log: PlayLog): number {
  let best = 0;
  let run = 0;
  let previous = '';
  for (const date of Object.keys(log).sort()) {
    if (!played(log, date)) continue;
    run = previous !== '' && dayBefore(date) === previous ? run + 1 : 1;
    if (run > best) best = run;
    previous = date;
  }
  return best;
}

export interface PlayTotals {
  /** days with at least one game */
  days: number;
  /** games played, all days together */
  games: number;
  /** days on which every game was played */
  fullDays: number;
  /** the first day in the log, or '' when empty */
  since: string;
  perGame: Record<string, number>;
}

export function playTotals(log: PlayLog): PlayTotals {
  const perGame: Record<string, number> = {};
  for (const id of GAME_IDS) perGame[id] = 0;
  let days = 0;
  let games = 0;
  let fullDays = 0;
  let since = '';
  for (const date of Object.keys(log).sort()) {
    const ids = log[date];
    if (ids.length === 0) continue;
    if (since === '') since = date;
    days++;
    games += ids.length;
    if (ids.length === GAME_IDS.length) fullDays++;
    for (const id of ids) perGame[id] = (perGame[id] ?? 0) + 1;
  }
  return { days, games, fullDays, since, perGame };
}

/** The last `count` days up to and including today, oldest first. */
export function lastDays(log: PlayLog, today: string, count: number): { date: string; played: number }[] {
  const out: { date: string; played: number }[] = [];
  for (let back = count - 1; back >= 0; back--) {
    const date = shiftDay(today, -back);
    out.push({ date, played: log[date]?.length ?? 0 });
  }
  return out;
}
