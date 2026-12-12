// The daily 7 Letters board.
import calendar from '../data/calendar/seven.json';
import { addDays, dayNumber } from './calendar';
import { dailyPicker, type DailyPicker } from './dailyPick';

export const SEVEN_START = calendar.start;

export const sevenNumber = (dateStr: string): number => dayNumber(dateStr, SEVEN_START);

export function sevenDaily<T extends { id: number; retired?: boolean }>(boards: T[]): DailyPicker<T> {
  return dailyPicker(calendar, boards, (b) => String(b.id));
}

/** The last day up to `today` on which a board was played (for old archive links). */
export function lastDayOfBoard(boardId: string, today: string): string | null {
  const day = calendar.days.lastIndexOf(boardId, sevenNumber(today));
  return day < 0 ? null : addDays(SEVEN_START, day);
}
