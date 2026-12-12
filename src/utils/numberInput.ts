// numberInput.ts — reads a number the way a person writes it. Import-free, so
// scripts/test-fermi-logic.mjs can run it directly.
//
// Accepts 300000 · 300,000 · 300 000 · 1.500.000 · 5 million · 5m · 300k ·
// 2.5bn · 2,5 · 1e6 · 10^6 · 3x10^8. The page shows how the number was read, so
// a player can see "= 300" before using up a guess.

const SCALE: Record<string, number> = {
  k: 1e3, thousand: 1e3, thousands: 1e3,
  m: 1e6, mn: 1e6, mil: 1e6, million: 1e6, millions: 1e6,
  b: 1e9, bn: 1e9, billion: 1e9, billions: 1e9,
  t: 1e12, tn: 1e12, trillion: 1e12, trillions: 1e12,
};

/** Plain digits with separators, or null when the grouping makes no sense. */
function readDigits(raw: string): number | null {
  let s = raw;
  // Spaces, apostrophes and underscores can only separate thousands.
  if (/[\s'’_]/.test(s)) {
    if (!/^\d{1,3}([\s'’_]\d{3})+([.,]\d+)?$/.test(s)) return null;
    s = s.replace(/[\s'’_]/g, '').replace(',', '.');
    return Number(s);
  }
  if (/^\d+$/.test(s)) return Number(s);
  // One kind of separator used several times: it separates thousands.
  if (/^\d{1,3}(,\d{3}){2,}(\.\d+)?$/.test(s)) return Number(s.replace(/,/g, ''));
  if (/^\d{1,3}(\.\d{3}){2,}(,\d+)?$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  // Indian grouping: 1,00,000
  if (/^\d{1,2}(,\d{2})+,\d{3}$/.test(s)) return Number(s.replace(/,/g, ''));
  // Both kinds: the last one is the decimal point.
  if (/^\d{1,3},\d{3}\.\d+$/.test(s)) return Number(s.replace(',', ''));
  if (/^\d{1,3}\.\d{3},\d+$/.test(s)) return Number(s.replace('.', '').replace(',', '.'));
  // A single comma: thousands in "300,000", a decimal comma in "2,5" and "0,005".
  if (/^[1-9]\d{0,2},\d{3}$/.test(s)) return Number(s.replace(',', ''));
  if (/^\d*,\d+$/.test(s)) return Number(s.replace(',', '.'));
  // A single dot is always a decimal point.
  if (/^(\d+\.\d*|\.\d+)$/.test(s)) return Number(s);
  return null;
}

/** The number in `text`, or null when it cannot be read as one. */
export function readNumber(text: string): number | null {
  const s = text.trim().toLowerCase().replace(/\s+/g, ' ').replace(/^[~≈=]\s*/, '');
  if (!s) return null;

  const ok = (n: number | null) => (n !== null && Number.isFinite(n) ? n : null);

  const power = s.match(/^(?:(.+?)\s*[x×*]\s*)?10\s*\^\s*([+-]?\d{1,3})$/);
  if (power) {
    const factor = power[1] === undefined ? 1 : readDigits(power[1]);
    return factor === null ? null : ok(Number(`${factor}e${Number(power[2])}`));
  }
  const exp = s.match(/^([\d.,]+)e([+-]?\d{1,3})$/);
  if (exp) {
    const factor = readDigits(exp[1]);
    return factor === null ? null : ok(Number(`${factor}e${Number(exp[2])}`));
  }
  const worded = s.match(/^([\d.,\s'’_]*\d)\s*([a-z]+)$/);
  if (worded) {
    const digits = readDigits(worded[1]);
    if (digits === null || !Object.hasOwn(SCALE, worded[2])) return null;
    return ok(digits * SCALE[worded[2]]);
  }
  return ok(readDigits(s));
}
