// The daily Word Pool category.
import calendar from '../data/calendar/wordpool.json';
import { dailyPicker, type DailyPicker } from './dailyPick';

export const WORDPOOL_START = calendar.start;

export function wordpoolDaily<T extends { id: string; retired?: boolean }>(categories: T[]): DailyPicker<T> {
  return dailyPicker(calendar, categories, (c) => c.id);
}
