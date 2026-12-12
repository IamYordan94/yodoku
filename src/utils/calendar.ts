// calendar.ts — which puzzle plays on which day.
//
// Every game has a calendar file in src/data/calendar/ that names the puzzle of
// each day since launch. Two rules keep it fair:
//
//   1. A day that is written down never changes. New puzzles are added AFTER the
//      last written day, so adding content can never swap today's puzzle.
//   2. After the last written day the next puzzle is always the one that has
//      rested longest, and puzzles nobody has seen yet go first. So a puzzle
//      only comes back when every other puzzle has had its turn.
//
// scripts/plan-calendar.mjs writes the files with the same functions, so the
// website, the Android app and the weekly job always agree.
//
// This file must stay free of imports: node runs it directly in the scripts.

export interface SingleCalendar {
  /** Date of days[0], YYYY-MM-DD. */
  start: string;
  /** One puzzle id per day. */
  days: string[];
}

export interface MultiCalendar {
  start: string;
  /** Several puzzle ids per day (Quiz Master, Change by One). */
  days: string[][];
}

const DAY_MS = 86400000;
const toDay = (dateStr: string): number => Math.round(Date.parse(dateStr + 'T00:00:00Z') / DAY_MS);

/** True for a real calendar date written as YYYY-MM-DD. */
export function isDateStr(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const t = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === value;
}

/** Days from `start` to `dateStr`; 0 on the start date, negative before it. */
export function dayNumber(dateStr: string, start: string): number {
  return toDay(dateStr) - toDay(start);
}

/** The date `n` days after `dateStr` (n may be negative). */
export function addDays(dateStr: string, n: number): string {
  return new Date((toDay(dateStr) + n) * DAY_MS).toISOString().slice(0, 10);
}

/** Use `requested` when it is a playable day (launch..today), otherwise today. */
export function playableDate(requested: string | null | undefined, start: string, today: string): string {
  return isDateStr(requested) && requested >= start && requested <= today ? requested : today;
}

/** Small stable text hash, used only to mix the order of unseen puzzles. */
export function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** `pool` in the order it should be played: never seen first, then longest rested. */
export function restingOrder(days: string[], pool: string[]): string[] {
  const lastSeen = new Map<string, number>();
  days.forEach((id, i) => lastSeen.set(id, i));
  return pool
    .map((id, i) => ({ id, i, last: lastSeen.get(id) ?? -1 }))
    .sort((a, b) => a.last - b.last || a.i - b.i)
    .map((x) => x.id);
}

/** Puzzle id for day `n`. `pool` = the ids that may still be scheduled. */
export function idForDay(days: string[], pool: string[], n: number): string {
  if (n >= 0 && n < days.length) return days[n];
  const order = restingOrder(days, pool);
  const i = n < 0 ? 0 : n - days.length;
  return order[i % order.length];
}

// ── Quiz Master: ten questions a day ────────────────────────────────────────

export interface PlannableQuestion {
  id: string;
  category: string;
  difficulty: number;
}

/**
 * How many of the longest-rested questions may be considered for one slot. A
 * small window keeps categories varied without bringing a question back early.
 */
const REST_WINDOW = 24;

/**
 * Question ids for day `n`. Days that are written down are returned as they are;
 * later days are worked out one by one with the rest rule above.
 */
export function quizIdsForDay(
  days: string[][],
  questions: PlannableQuestion[],
  ramp: readonly number[],
  n: number,
): string[] {
  if (n >= 0 && n < days.length) return days[n];
  return extendQuiz(days, questions, ramp, Math.max(n, 0) + 1)[Math.max(n, 0)];
}

/** Questions of one difficulty that can be asked. */
interface QuizPool {
  unseen: MixedQuestion[];
  /** Longest rested first. */
  rested: MixedQuestion[];
}
type MixedQuestion = PlannableQuestion & { mix: number };

/** `days` extended to `length` days. Existing days are never touched. */
export function extendQuiz(
  days: string[][],
  questions: PlannableQuestion[],
  ramp: readonly number[],
  length: number,
): string[][] {
  const out = days.slice();
  if (out.length >= length) return out;

  const lastSeen = new Map<string, number>();
  out.forEach((ids, day) => ids.forEach((id) => lastSeen.set(id, day)));

  const pools = new Map<number, QuizPool>();
  for (const difficulty of new Set(ramp)) {
    const all = questions
      .filter((q) => q.difficulty === difficulty)
      .map((q) => ({ ...q, mix: hashText(q.id) }));
    const seenOn = (q: PlannableQuestion) => lastSeen.get(q.id) ?? -1;
    pools.set(difficulty, {
      unseen: all.filter((q) => seenOn(q) < 0),
      rested: all.filter((q) => seenOn(q) >= 0).sort((a, b) => seenOn(a) - seenOn(b) || a.mix - b.mix),
    });
  }

  while (out.length < length) {
    const picked: MixedQuestion[] = [];
    const usedCategories = new Set<string>();
    for (const difficulty of ramp) {
      const pool = pools.get(difficulty);
      const choice = pool && takeQuestion(pool, usedCategories);
      if (!choice) continue;
      picked.push(choice);
      usedCategories.add(choice.category);
    }
    out.push(picked.map((q) => q.id));
    // Today's questions go to the back of the line.
    for (const q of picked.sort((a, b) => a.mix - b.mix)) pools.get(q.difficulty)?.rested.push(q);
  }
  return out;
}

/** Removes and returns the next question of a pool. */
function takeQuestion(pool: QuizPool, usedCategories: Set<string>): MixedQuestion | undefined {
  const isNew = (q: MixedQuestion) => !usedCategories.has(q.category);
  if (pool.unseen.length === 0) {
    const i = pool.rested.slice(0, REST_WINDOW).findIndex(isNew);
    return pool.rested.splice(Math.max(i, 0), 1)[0];
  }
  // Take from the category with the most unseen questions left, so no single
  // category is used up early and clumps together at the end.
  const left = new Map<string, number>();
  for (const q of pool.unseen) left.set(q.category, (left.get(q.category) ?? 0) + 1);
  const varied = pool.unseen.filter(isNew);
  const choice = (varied.length > 0 ? varied : pool.unseen).reduce((best, q) => {
    const diff = (left.get(q.category) ?? 0) - (left.get(best.category) ?? 0);
    return diff > 0 || (diff === 0 && q.mix < best.mix) ? q : best;
  });
  pool.unseen.splice(pool.unseen.indexOf(choice), 1);
  return choice;
}
