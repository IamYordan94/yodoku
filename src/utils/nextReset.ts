// nextReset.ts — when do the new daily puzzles arrive?
//
// All seven games change at the same moment: midnight on the player's own clock
// (getTodayDateStr). Import-free, so scripts/test-next-reset.mjs runs it as is.

/** Milliseconds until the next local midnight. */
export function msUntilNextReset(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  return Math.max(0, next - now.getTime());
}

/** HH:MM:SS (hours never truncated). */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}
