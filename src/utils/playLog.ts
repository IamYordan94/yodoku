// playLog.ts — keeps the list of played days on the device (see playLogCore.ts).
//
// No game has to report anything: this reads the same "played today" marks the
// home screen shows (dailySummary.ts) and writes today's line of the log.

import { getDailySummary } from './dailySummary';
import { getTodayDateStr } from './dailySeed';
import { addPlayed, dayBefore, readPlayLog, type PlayLog } from './playLogCore';

const KEY = 'yodoku_play_log';

// The day the log was last written while the app has been open. When the app
// stays open past midnight, the next write also records that day, so a game
// opened before midnight and played on after it still counts for its own day
// (and the streak keeps it). A session that starts after midnight does not.
let lastDay: string | null = null;

export function loadPlayLog(): PlayLog {
  try {
    return readPlayLog(localStorage.getItem(KEY));
  } catch {
    return {};
  }
}

/** Writes today's played games into the log and returns the log as it now is. */
export function recordToday(): PlayLog {
  const log = loadPlayLog();
  try {
    const today = getTodayDateStr();
    const days = lastDay !== null && lastDay === dayBefore(today) ? [lastDay, today] : [today];
    lastDay = today;
    let next = log;
    for (const day of days) {
      const ids = getDailySummary(day).items.filter((item) => item.played).map((item) => item.id);
      next = addPlayed(next, day, ids) ?? next;
    }
    if (next === log) return log;
    localStorage.setItem(KEY, JSON.stringify(next));
    return next;
  } catch {
    return log;
  }
}
