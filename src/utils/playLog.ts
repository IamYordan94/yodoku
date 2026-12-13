// playLog.ts — keeps the list of played days on the device (see playLogCore.ts).
//
// No game has to report anything: this reads the same "played today" marks the
// home screen shows (dailySummary.ts) and writes today's line of the log.

import { getDailySummary } from './dailySummary';
import { getTodayDateStr } from './dailySeed';
import { addPlayed, readPlayLog, type PlayLog } from './playLogCore';

const KEY = 'yodoku_play_log';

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
    const ids = getDailySummary().items.filter((item) => item.played).map((item) => item.id);
    const next = addPlayed(log, getTodayDateStr(), ids);
    if (!next) return log;
    localStorage.setItem(KEY, JSON.stringify(next));
    return next;
  } catch {
    return log;
  }
}
