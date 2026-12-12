// dailyPick.ts — turns a calendar file plus a list of puzzles into "the puzzle
// for this date". Used by every game that has one puzzle per day.

import { dayNumber, idForDay, type SingleCalendar } from './calendar';

export interface DailyPick<T> {
  /** Days since the game started. Shown to players as the puzzle number. */
  num: number;
  /** Position in the puzzle list (used to recognise a saved game). */
  idx: number;
  item: T;
}

export interface DailyPicker<T> {
  start: string;
  forDate: (dateStr: string) => DailyPick<T>;
  /** A random puzzle from the days before `today`, never today's own puzzle. */
  practice: (today: string) => DailyPick<T>;
}

export function dailyPicker<T extends { retired?: boolean }>(
  calendar: SingleCalendar,
  items: T[],
  idOf: (item: T) => string,
): DailyPicker<T> {
  const position = new Map(items.map((item, i) => [idOf(item), i]));
  const pool = items.filter((item) => !item.retired).map(idOf);

  const forDate = (dateStr: string): DailyPick<T> => {
    const num = dayNumber(dateStr, calendar.start);
    const found = position.get(idForDay(calendar.days, pool, num));
    // Only reachable if a puzzle was deleted from the list; test-calendar fails
    // before that can ship, but a player must never see an empty page.
    const idx = found ?? ((num % items.length) + items.length) % items.length;
    return { num, idx, item: items[idx] };
  };

  const practice = (today: string): DailyPick<T> => {
    const now = forDate(today);
    const played = [...new Set(calendar.days.slice(0, now.num))]
      .map((id) => position.get(id))
      .filter((i): i is number => i !== undefined && i !== now.idx);
    const idx = played[Math.floor(Math.random() * played.length)] ?? now.idx;
    return { num: now.num, idx, item: items[idx] };
  };

  return { start: calendar.start, forDate, practice };
}
