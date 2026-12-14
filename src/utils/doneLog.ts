// Which games are finished on which day (for the Today and Past tabs). No imports.
export const DONE_KEY = 'yodoku_done_v1';
export const HELP_KEY = 'yodoku_help_seen_v1';
export const DONE_EVENT = 'yk-done-change';
const KEEP_DATES = 800;

export type DoneLog = Record<string, string[]>;

export function readDoneLog(raw: string | null): DoneLog {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out: DoneLog = {};
  for (const [date, ids] of Object.entries(parsed as Record<string, unknown>)) {
    if (!Array.isArray(ids)) continue;
    out[date] = ids.filter((x): x is string => typeof x === 'string');
  }
  return out;
}

/** The log with the game added, or null when it was already there. */
export function addDone(log: DoneLog, date: string, id: string): DoneLog | null {
  const have = log[date] ?? [];
  if (have.includes(id)) return null;
  return { ...log, [date]: [...have, id] };
}

/** Games counted as done on a date: in the streak's play log or in the done log. */
export function doneIdsFor(playLog: Record<string, string[]>, doneLog: DoneLog, date: string): string[] {
  return Array.from(new Set([...(playLog[date] ?? []), ...(doneLog[date] ?? [])]));
}

/** First game not done, searching just after `after` and wrapping round; never `after` itself. */
export function nextUndone(order: readonly string[], done: readonly string[], after?: string): string | null {
  const start = after ? order.indexOf(after) : -1;
  for (let i = 1; i <= order.length; i++) {
    const id = order[(start + i + order.length) % order.length];
    if (id === after) continue;
    if (!done.includes(id)) return id;
  }
  return null;
}

export function loadDoneLog(): DoneLog {
  try {
    return readDoneLog(localStorage.getItem(DONE_KEY));
  } catch {
    return {};
  }
}

export function isDone(id: string, date: string): boolean {
  return (loadDoneLog()[date] ?? []).includes(id);
}

export function markDone(id: string, date: string): void {
  try {
    const next = addDone(loadDoneLog(), date, id);
    if (!next) return;
    const dates = Object.keys(next).sort();
    for (const d of dates.slice(0, Math.max(0, dates.length - KEEP_DATES))) delete next[d];
    localStorage.setItem(DONE_KEY, JSON.stringify(next));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(DONE_EVENT));
  } catch {
    // storage full or blocked: the game still works, it just is not remembered
  }
}

function readHelp(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(HELP_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function helpSeen(id: string): boolean {
  return readHelp().includes(id);
}

export function markHelpSeen(id: string): void {
  try {
    const have = readHelp();
    if (have.includes(id)) return;
    localStorage.setItem(HELP_KEY, JSON.stringify([...have, id]));
  } catch {
    // ignore
  }
}
