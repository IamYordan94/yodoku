// savedDone.ts — the games already finished on a date according to each game's
// own saved data, by the same rule each game page uses to mark itself done.
//
// The Today tab reads only the done list (doneLog.ts), and a game adds itself
// to that list when it is opened. Games finished before the done list existed
// (the day a player updates the app) would otherwise count only after being
// opened again. 7 Letters that reached Mastermind without "Done for today"
// still needs its page: the score needs the day's board.

import { getLetterMixCompletedFor, getWordPoolDailyEntry } from './storage';
import { loadCboState } from './cbo-gameState';
import { getQuizDone } from './quizStorage';
import { loadResume } from './gameResume';
import type { GameId } from './gameMeta';

function sevenMarkedDone(date: string): boolean {
  try {
    const all = JSON.parse(localStorage.getItem('yodoku_seven_letters') || '{}') as Record<string, { done?: unknown }>;
    return all?.[date]?.done === true;
  } catch {
    return false;
  }
}

export function finishedInSavedGames(date: string): GameId[] {
  const rules: [GameId, () => boolean][] = [
    ['lettermix', () => !!getLetterMixCompletedFor(date, 'easy')],
    ['changebyone', () => loadCboState(date)?.puzzles.find((p) => p.length === 4)?.status === 'won'],
    ['wordpool', () => !!getWordPoolDailyEntry(date).levels['1']],
    ['orderle', () => loadResume<{ over?: boolean }>('orderle', date)?.over === true],
    ['fermi', () => loadResume<{ over?: boolean }>('fermi', date)?.over === true],
    ['quiz', () => !!getQuizDone(date)],
    ['seven', () => sevenMarkedDone(date)],
  ];
  return rules.filter(([, finished]) => {
    try {
      return finished();
    } catch {
      return false;
    }
  }).map(([id]) => id);
}
