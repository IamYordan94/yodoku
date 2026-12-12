// plan-calendar.mjs — writes down which puzzle plays on which day.
//
//   node scripts/plan-calendar.mjs             add days until 14 days ahead
//   node scripts/plan-calendar.mjs --check     change nothing, fail if a file is wrong
//   node scripts/plan-calendar.mjs --seed --cutover=YYYY-MM-DD
//       rebuild the files: days before the cutover follow the old random rules
//       (what players really saw), days from the cutover follow the rest rule
//
// ADDING PUZZLES: run this first, then add them, then run it again. The written
// days stay as they are and the new puzzles start right after them.
//
// Written days never change. Clear the String is not here: its own file already
// has one puzzle per date.

import { pathToFileURL } from 'node:url';
import { addDays, dayNumber, extendQuiz, idForDay, isDateStr } from '../src/utils/calendar.ts';
import {
  loadContent, schedulable, readCalendar, writeCalendar, pairId, todayStr, STARTS, RAMP, CBO_LENGTHS,
} from './lib/content.mjs';
import { rotation, wordpoolIndex, cboIndexes, quizIds } from './lib/old-daily-rules.mjs';

/** How many days ahead are written down. The weekly job adds seven at a time. */
export const DAYS_AHEAD = 14;

function extendSingle(days, pool, length) {
  const out = days.slice();
  for (let n = out.length; n < length; n++) out.push(idForDay(days, pool, n));
  return out;
}

/** Every game's days extended to `length(start)` days; written days are kept. */
export function extendAll(calendars, pools, until) {
  const len = (game) => Math.max(calendars[game].days.length, dayNumber(until, calendars[game].start) + 1);
  const out = {};
  for (const game of ['orderle', 'fermi', 'seven', 'wordpool']) {
    out[game] = { ...calendars[game], days: extendSingle(calendars[game].days, pools[game], len(game)) };
  }
  const tracks = CBO_LENGTHS.map((_, i) =>
    extendSingle(calendars.cbo.days.map((d) => d[i]), pools.cbo[i], len('cbo')));
  out.cbo = { ...calendars.cbo, days: tracks[0].map((_, n) => tracks.map((t) => t[n])) };
  out.quiz = { ...calendars.quiz, days: extendQuiz(calendars.quiz.days, pools.quiz, RAMP, len('quiz')) };
  return out;
}

/** What players saw before the calendar existed, up to the day before `cutover`. */
function history(content, cutover) {
  const build = (game, pick) => {
    const start = STARTS[game];
    const days = [];
    for (let n = 0; n < dayNumber(cutover, start); n++) days.push(pick(addDays(start, n), start));
    return { start, days };
  };
  return {
    orderle: build('orderle', (d, s) => content.orderle[rotation(d, s, content.orderle.length)].rule),
    fermi: build('fermi', (d, s) => content.fermi[rotation(d, s, content.fermi.length)].prompt),
    seven: build('seven', (d, s) => String(content.seven[rotation(d, s, 180)].id)),
    wordpool: build('wordpool', (d) => content.wordpool[wordpoolIndex(d, content.wordpool.length)].id),
    cbo: build('cbo', (d) => cboIndexes(d, content.cbo.map((p) => p.length)).map((i, t) => pairId(content.cbo[t][i]))),
    quiz: build('quiz', (d) => quizIds(content.quiz, d, RAMP)),
  };
}

export const GAMES = Object.keys(STARTS);
export const readCalendars = () => Object.fromEntries(GAMES.map((g) => [g, readCalendar(g)]));

/** Problems that would show a player the wrong puzzle. Empty = all good. */
export function checkCalendars(calendars, content) {
  const errors = [];
  const known = {
    orderle: new Set(content.orderle.map((p) => p.rule)),
    fermi: new Set(content.fermi.map((p) => p.prompt)),
    seven: new Set(content.seven.map((b) => String(b.id))),
    wordpool: new Set(content.wordpool.map((c) => c.id)),
    quiz: new Set(content.quiz.map((q) => q.id)),
  };
  const knownPairs = content.cbo.map((pairs) => new Set(pairs.map(pairId)));
  for (const game of GAMES) {
    const { start, days } = calendars[game];
    if (start !== STARTS[game]) errors.push(`${game}: start is ${start}, expected ${STARTS[game]}`);
    days.forEach((entry, n) => {
      const date = addDays(start, n);
      const ids = [entry].flat();
      const want = game === 'quiz' ? RAMP.length : game === 'cbo' ? CBO_LENGTHS.length : 1;
      if (ids.length !== want || new Set(ids).size !== ids.length) errors.push(`${game} ${date}: expected ${want} different puzzles`);
      ids.forEach((id, i) => {
        if (!(game === 'cbo' ? knownPairs[i] : known[game])?.has(id)) {
          errors.push(`${game} ${date}: "${id}" no longer exists. If its text was edited, edit the calendar line too.`);
        }
      });
    });
  }
  return errors;
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const content = await loadContent();
  const pools = schedulable(content);
  const until = addDays(todayStr(), DAYS_AHEAD);

  let calendars;
  if (argv.includes('--seed')) {
    const cutover = opt('cutover');
    if (!isDateStr(cutover)) throw new Error('--seed needs --cutover=YYYY-MM-DD');
    calendars = history(content, cutover);
  } else {
    calendars = readCalendars();
  }

  if (argv.includes('--check')) {
    const errors = checkCalendars(calendars, content);
    for (const e of errors.slice(0, 20)) console.error('  ' + e);
    if (errors.length) { console.error(`CALENDAR CHECK FAILED: ${errors.length} problem(s)`); process.exit(1); }
    console.log(`calendar ok: ${GAMES.map((g) => `${g} to ${addDays(calendars[g].start, calendars[g].days.length - 1)}`).join(', ')}`);
    return;
  }

  const next = extendAll(calendars, pools, until);
  const errors = checkCalendars(next, content);
  if (errors.length) throw new Error(`refusing to write a broken calendar:\n  ${errors.slice(0, 10).join('\n  ')}`);
  for (const game of GAMES) {
    writeCalendar(game, next[game]);
    console.log(`${game.padEnd(9)} ${next[game].days.length} days, to ${addDays(next[game].start, next[game].days.length - 1)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
