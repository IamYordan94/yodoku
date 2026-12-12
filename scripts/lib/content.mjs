// Reads every game's puzzles the same way the live game does. Shared by the
// calendar planner, the runway meter and the tests.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const at = (...parts) => path.join(REPO, ...parts);
const json = (...parts) => JSON.parse(fs.readFileSync(at(...parts), 'utf8'));
const CALENDAR_DIR = ['src', 'data', 'calendar'];

export const CBO_LENGTHS = [4, 5, 6, 7];
export const RAMP = [1, 1, 1, 1, 2, 2, 2, 3, 3, 3];
/** First day of each game's calendar. */
export const STARTS = {
  orderle: '2026-08-07',
  fermi: '2026-08-07',
  quiz: '2026-08-22',
  seven: '2026-08-23',
  wordpool: '2026-03-01',
  cbo: '2026-03-01',
};

export const pairId = (pair) => `${pair.start_word}>${pair.end_word}`;

/** Fresh import each call, so a keeper that just edited the bank is seen. */
async function banks() {
  const url = pathToFileURL(at('src', 'utils', 'puzzleGenerator.ts'));
  url.searchParams.set('v', String(fs.statSync(at('src', 'utils', 'puzzleGenerator.ts')).mtimeMs));
  return import(url.href);
}

export async function loadContent() {
  const { ORDERLE_BANK, FERMI_BANK } = await banks();
  return {
    orderle: ORDERLE_BANK,
    fermi: FERMI_BANK,
    quiz: json('public', 'data', 'quiz-bank.json').questions,
    seven: json('public', 'data', 'seven-boards.json').boards,
    wordpool: json('public', 'data', 'wordpool-categories.json').categories,
    cbo: CBO_LENGTHS.map((n) => json('public', `cbo-pairs-${n}.json`)),
  };
}

/** Ids that may still be scheduled, in the order unseen ones should be used. */
export function schedulable(content) {
  const live = (items) => items.filter((x) => !x.retired);
  return {
    orderle: live(content.orderle).map((p) => p.rule),
    fermi: live(content.fermi).map((p) => p.prompt),
    seven: live(content.seven).map((b) => String(b.id)),
    wordpool: live(content.wordpool).map((c) => c.id),
    cbo: content.cbo.map((pairs) => live(pairs).map(pairId)),
    quiz: live(content.quiz),
  };
}

export const calendarPath = (game) => at(...CALENDAR_DIR, `${game}.json`);
export const readCalendar = (game) => JSON.parse(fs.readFileSync(calendarPath(game), 'utf8'));

/** One day per line, so a git diff shows exactly which days were added. */
export function writeCalendar(game, { start, days }) {
  const lines = days.map((d) => '    ' + JSON.stringify(d)).join(',\n');
  fs.mkdirSync(at(...CALENDAR_DIR), { recursive: true });
  fs.writeFileSync(calendarPath(game), `{\n  "start": "${start}",\n  "days": [\n${lines}\n  ]\n}\n`, 'utf8');
}

export const todayStr = () => new Date().toISOString().slice(0, 10);
