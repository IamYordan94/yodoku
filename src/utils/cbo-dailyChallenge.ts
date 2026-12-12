// The daily Change by One ladders: word pairs from public/cbo-pairs-N.json, in
// the order of src/data/calendar/cbo.json.

import calendar from '../data/calendar/cbo.json';
import { dailyPicker } from './dailyPick';
import { getTodayDateStr } from './dailySeed';

export interface CboPair {
  start_word: string;
  end_word: string;
  optimal_steps: number;
  /** Keep for past days, never schedule again. */
  retired?: boolean;
}

export interface CboPuzzle {
  length: number;
  start_word: string;
  end_word: string;
  optimal_steps: number;
  max_moves: number;
}

export interface CboDailyChallenge {
  date: string;
  puzzles: CboPuzzle[];
}

export const CBO_START = calendar.start;

export const getTodayCboDateStr = getTodayDateStr;

export async function loadCboDailyChallenge(dateStr?: string): Promise<CboDailyChallenge> {
  const date = dateStr ?? getTodayCboDateStr();

  const lengths = [4, 5, 6, 7];
  const pairFiles: Record<number, string> = {
    4: '/cbo-pairs-4.json',
    5: '/cbo-pairs-5.json',
    6: '/cbo-pairs-6.json',
    7: '/cbo-pairs-7.json',
  };
  const maxMoves: Record<number, number> = { 4: 10, 5: 12, 6: 12, 7: 14 };

  // Fetch all pair files in parallel (with error guards)
  const fetches = lengths.map(len =>
    fetch(pairFiles[len])
      .then(r => {
        if (!r.ok) throw new Error(`Failed to load ${pairFiles[len]}`);
        return r.json() as Promise<CboPair[]>;
      })
  );
  const allPairs = await Promise.all(fetches);

  const puzzles: CboPuzzle[] = lengths.map((len, i) => {
    const pairs = allPairs[i];
    if (!Array.isArray(pairs) || pairs.length === 0) {
      throw new Error(`Empty pair list for length ${len}`);
    }
    const track = { start: calendar.start, days: calendar.days.map((day) => day[i]) };
    const pair = dailyPicker(track, pairs, (p) => `${p.start_word}>${p.end_word}`).forDate(date).item;
    return {
      length: len,
      start_word: pair.start_word,
      end_word: pair.end_word,
      optimal_steps: pair.optimal_steps,
      max_moves: maxMoves[len],
    };
  });

  return { date, puzzles };
}
