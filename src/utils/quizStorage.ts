// Quiz Master — localStorage persistence (completion + streak)
//
// Results and half-finished quizzes are kept per date, so playing a quiz from
// the archive never touches today's.

type Answers = (number | null)[];

export interface QuizDone {
  date: string;
  answers: Answers;
}

export interface QuizProgress {
  date: string;
  answers: Answers;
  qIndex: number;
}

const DONE = { byDate: 'yodoku_quiz_done_v2', single: 'yodoku_quiz_done' };
const PROGRESS = { byDate: 'yodoku_quiz_progress_v2', single: 'yodoku_quiz_progress' };
const QUIZ_STREAK = 'yodoku_quiz_streak';
/** The archive reaches back 30 days; older results are never shown again. */
const KEEP_DATES = 45;

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function readDay<T extends { date: string }>(keys: typeof DONE, date: string): T | null {
  const entry = readJson<Record<string, T>>(keys.byDate)?.[date];
  if (entry) return entry;
  // Before 19 December 2026 there was one entry for all dates.
  const old = readJson<T>(keys.single);
  return old?.date === date ? old : null;
}

function writeDay<T extends { date: string }>(keys: typeof DONE, entry: T): void {
  try {
    const all = readJson<Record<string, T>>(keys.byDate) ?? {};
    all[entry.date] = entry;
    const kept = Object.entries(all).sort(([a], [b]) => b.localeCompare(a)).slice(0, KEEP_DATES);
    localStorage.setItem(keys.byDate, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // ignore
  }
}

export function getQuizDone(date: string): QuizDone | null {
  return readDay<QuizDone>(DONE, date);
}

export function saveQuizDone(date: string, answers: Answers): void {
  writeDay<QuizDone>(DONE, { date, answers });
}

// ── In-progress quiz (resume where you left off) ────────────────────────────

export function getQuizProgress(date: string): QuizProgress | null {
  const data = readDay<QuizProgress>(PROGRESS, date);
  return data && Array.isArray(data.answers) && data.answers.length > 0 ? data : null;
}

export function saveQuizProgress(date: string, answers: Answers, qIndex: number): void {
  writeDay<QuizProgress>(PROGRESS, { date, answers, qIndex });
}

export function clearQuizProgress(date: string): void {
  try {
    const all = readJson<Record<string, QuizProgress>>(PROGRESS.byDate) ?? {};
    delete all[date];
    localStorage.setItem(PROGRESS.byDate, JSON.stringify(all));
    if (readJson<QuizProgress>(PROGRESS.single)?.date === date) localStorage.removeItem(PROGRESS.single);
  } catch {
    // ignore
  }
}

function yesterdayOf(date: string): string {
  const d = new Date(date + 'T12:00:00');
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getStreak(): number {
  try {
    const s = localStorage.getItem(QUIZ_STREAK);
    return s ? ((JSON.parse(s) as { streak?: number }).streak ?? 0) : 0;
  } catch {
    return 0;
  }
}

/** Call once per completed quiz. Same-date replays don't double-count. */
export function bumpStreak(date: string): number {
  try {
    const s = localStorage.getItem(QUIZ_STREAK);
    const cur: { lastDate: string; streak: number } = s
      ? (JSON.parse(s) as { lastDate: string; streak: number })
      : { lastDate: '', streak: 0 };
    // Same day again, or a quiz finished after a later one: nothing to add.
    if (cur.lastDate >= date) return cur.streak;
    const streak = cur.lastDate === yesterdayOf(date) ? cur.streak + 1 : 1;
    localStorage.setItem(QUIZ_STREAK, JSON.stringify({ lastDate: date, streak }));
    return streak;
  } catch {
    return 1;
  }
}
