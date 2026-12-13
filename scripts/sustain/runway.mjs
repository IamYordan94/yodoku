// scripts/sustain/runway.mjs
//
// "How long until a daily player sees a puzzle again?" Answered per game from
// the calendars the live game plays, not by counting puzzles.
//
//   new for   days of puzzles left that nobody has had before
//   rest      the shortest wait before a puzzle comes back, in the year after the
//             written days
//   planned   days already written down in src/data/calendar
//
// --json also gives `freshUntil` per game: the last date that still plays a puzzle
// nobody has had before. vite.config.ts stores those dates in the site, and the
// Android app uses them to say "new puzzles come with the next update"
// (src/utils/supply.ts).
//
//   node scripts/sustain/runway.mjs            # table
//   node scripts/sustain/runway.mjs --check    # exit 1 when a game needs new puzzles
//   node scripts/sustain/runway.mjs --json     # machine-readable

import { pathToFileURL } from 'node:url';
import { p, readJson, daysBetween, todayUtcStr, arg, table, log, STATUS } from './lib.mjs';
import { addDays, dayNumber } from '../../src/utils/calendar.ts';
import { loadContent, schedulable, STARTS } from '../lib/content.mjs';
import { readCalendars, extendAll } from '../plan-calendar.mjs';

/** Fewer days of new puzzles than this: plan the next batch. */
export const FLOOR_DAYS = Number(arg('floor', 45));
/** Fewer than this: the game is repeating, or about to. The weekly job fails. */
export const CRIT_DAYS = Number(arg('crit', 14));
const YEAR = 365;

const NAMES = {
  lettermix: 'Clear the String', cbo: 'Change by One', wordpool: 'Word Pool', orderle: 'ORDERLE',
  fermi: 'FERMI', quiz: 'Quiz Master', seven: '7 Letters',
};

const statusOf = (fresh) => (fresh < CRIT_DAYS ? STATUS.FAIL : fresh < FLOOR_DAYS ? STATUS.LOW : STATUS.OK);

/**
 * Looks at the showings from day `from` up to (not including) day `to`.
 * fresh = days on which every puzzle is one nobody has had before.
 * rest  = shortest wait between two showings, from day `restFrom` on.
 * lastFresh = the last such day of all (before or after `from`), -1 when there is none.
 */
export function repeats(days, from, to, restFrom = from) {
  const last = new Map();
  let fresh = 0;
  let rest = null;
  let lastFresh = -1;
  days.slice(0, to).forEach((entry, n) => {
    const ids = [entry].flat();
    if (ids.every((id) => !last.has(id))) {
      lastFresh = n;
      if (n >= from) fresh++;
    }
    for (const id of ids) {
      if (n >= restFrom && last.has(id)) rest = Math.min(rest ?? Infinity, n - last.get(id));
      last.set(id, n);
    }
  });
  return { fresh, rest, lastFresh };
}

/** The live state of all seven games, games that need puzzles first in line. */
export async function measure(today = todayUtcStr()) {
  const content = await loadContent();
  const pools = schedulable(content);
  const calendars = readCalendars();
  const ahead = extendAll(calendars, pools, addDays(today, YEAR));
  const items = { ...Object.fromEntries(Object.keys(STARTS).map((g) => [g, pools[g].length])), cbo: Math.min(...pools.cbo.map((x) => x.length)) };

  // Clear the String has one puzzle per date in its own file. It never repeats;
  // it ends. On the last date there is nothing left to show.
  const puzzles = readJson(p('public', 'data', 'lettermix-puzzles.json'));
  const lastDate = puzzles.reduce((max, x) => (x.date > max ? x.date : max), '');
  const left = Math.max(0, daysBetween(today, lastDate));
  const games = [{
    key: 'lettermix', game: NAMES.lettermix, items: puzzles.length, fresh: left, rest: null, planned: left, status: statusOf(left),
    freshUntil: lastDate,
  }];

  for (const key of ['cbo', 'wordpool', 'orderle', 'fermi', 'quiz', 'seven']) {
    const { start, days } = ahead[key];
    // Tomorrow on: today's puzzle is already being played.
    const from = dayNumber(today, start) + 1;
    // Change by One shows four pairs a day, one per length: a pair only repeats within its own length.
    const tracks = key === 'cbo' ? pools.cbo.map((_, i) => days.map((d) => d[i])) : [days];
    const found = tracks.map((t) => repeats(t, from, from + YEAR - 1, calendars[key].days.length));
    const fresh = Math.min(...found.map((f) => f.fresh));
    const rests = found.map((f) => f.rest).filter((x) => x !== null);
    games.push({
      key, game: NAMES[key], items: items[key], fresh, rest: rests.length ? Math.min(...rests) : null,
      planned: Math.max(0, calendars[key].days.length - from), status: statusOf(fresh),
      // Change by One: the first word length to run out counts.
      freshUntil: addDays(start, Math.min(...found.map((f) => f.lastFresh))),
    });
  }
  return games;
}

const freshText = (g) => (g.fresh >= YEAR - 1 ? 'a year or more' : `${g.fresh} ${g.fresh === 1 ? 'day' : 'days'}`);
const restText = (g) => (g.rest === null ? 'no repeat' : `${g.rest} days`);

export function report(games) {
  const lines = [table(games.map((g) => ({
    game: g.game, puzzles: g.items, 'new for': freshText(g), 'an old one rests': restText(g), planned: `${g.planned} days`, status: g.status,
  })))];
  const out = games.filter((g) => g.status === STATUS.FAIL);
  const low = games.filter((g) => g.status === STATUS.LOW);
  lines.push('');
  for (const g of out) {
    lines.push(`NEEDS NEW PUZZLES  ${g.game}: ${g.fresh ? `only ${g.fresh} ${g.fresh === 1 ? 'day' : 'days'} of new puzzles left` : 'no new puzzles left'}${g.rest === null ? '' : `, old ones come back after ${g.rest} days`}.`);
  }
  for (const g of low) lines.push(`Plan the next batch  ${g.game}: new puzzles for ${g.fresh} more days.`);
  if (!out.length && !low.length) lines.push(`Every game has at least ${FLOOR_DAYS} days of puzzles nobody has seen.`);
  return lines.join('\n');
}

async function main() {
  const games = await measure();
  if (arg('json')) log(JSON.stringify({ generated: new Date().toISOString(), floor: FLOOR_DAYS, critical: CRIT_DAYS, games }, null, 2));
  else log(`Days of new puzzles left, ${todayUtcStr()}\n\n${report(games)}`);
  if (arg('check') && games.some((g) => g.status === STATUS.FAIL)) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
