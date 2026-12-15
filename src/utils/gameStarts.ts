// The first day each game has a puzzle, read from the same calendars the games use.
// The Past tab starts at the month of the latest of these: the first day all seven exist.
import cbo from '../data/calendar/cbo.json';
import wordpool from '../data/calendar/wordpool.json';
import orderle from '../data/calendar/orderle.json';
import fermi from '../data/calendar/fermi.json';
import quiz from '../data/calendar/quiz.json';
import seven from '../data/calendar/seven.json';
import type { GameId } from './gameMeta';

export const GAME_START: Record<GameId, string> = {
  // Clear the String has no calendar file: its calendar page uses this fixed date (pages/LetterMixCalendar.tsx).
  lettermix: '2026-03-01',
  changebyone: cbo.start,
  wordpool: wordpool.start,
  orderle: orderle.start,
  fermi: fermi.start,
  quiz: quiz.start,
  seven: seven.start,
};

/** The first day every game has a puzzle (the latest of the seven start dates). */
export const ALL_GAMES_START: string = Object.values(GAME_START).reduce((a, b) => (b > a ? b : a));
