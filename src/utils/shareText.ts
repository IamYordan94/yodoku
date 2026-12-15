// The text a player copies to share a result. No imports.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2026-12-14' -> '14 Dec 2026' (string split only, so no time-zone shift). */
export function formatShareDate(date: string): string {
  const [y, m, d] = date.split('-');
  const month = MONTHS[Number(m) - 1];
  if (!y || !month || !d) return date;
  return `${Number(d)} ${month} ${y}`;
}

export function buildShareText(o: { gameName: string; date: string; stars: number; resultLine: string; streak: number }): string {
  const stars = Math.max(0, Math.min(3, Math.round(o.stars)));
  const lines = [
    `Yodoku · ${o.gameName} · ${formatShareDate(o.date)}`,
    `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} ${o.resultLine}`,
  ];
  if (o.streak > 0) lines.push(`🔥 ${o.streak} ${o.streak === 1 ? 'day' : 'days'}`);
  lines.push('yodoku.app');
  return lines.join('\n');
}
