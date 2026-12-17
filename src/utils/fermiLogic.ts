// FERMI game logic — ported from DailyBrain logic.js

export interface FermiPuzzle {
  category: string;
  units: string;
  prompt: string;
  answer: number;
  reveal: string;
  citation: string;
  difficulty: string;
}

export interface FermiGuess {
  guess: number;
  fb: FermiFeedback;
}

export interface FermiFeedback {
  direction: 'lower' | 'higher' | null;
  times: string | null;
  color: 'green' | 'yellow' | 'orange' | 'red';
  win: boolean;
}

export interface FermiState {
  puzzle: FermiPuzzle | null;
  guesses: FermiGuess[];
  attempts: number;
  maxAttempts: number;
  won: boolean;
  over: boolean;
}

// Format large numbers nicely
export function formatNumber(x: number): string {
  if (x >= 1e12) return trimNum(x / 1e12) + ' trillion';
  if (x >= 1e9) return trimNum(x / 1e9) + ' billion';
  if (x >= 1e6) return trimNum(x / 1e6) + ' million';
  if (x >= 1e3) return trimNum(x / 1e3) + ' thousand';
  return String(trimNum(x));
}

function trimNum(x: number): string {
  // Values of 1 or more keep the existing two-decimal rounding.
  if (Math.abs(x) >= 1) return String(Math.round(x * 100) / 100);
  // Sub-1 values must keep significant digits instead of collapsing to "0"
  // (e.g. the red-light wavelength 7e-7). Show up to 10 decimal places, then
  // fall back to exponential notation for anything still smaller.
  const fixed = Number(x.toFixed(10));
  if (fixed !== 0) return String(fixed);
  return x.toExponential();
}

/** Within 5%. The tiny extra keeps exactly 5% a win (105 / 100 - 1 is 0.05000…04). */
const isWin = (ratio: number): boolean => Math.abs(ratio - 1) <= 0.05 + 1e-9;

export function fermiColor(guess: number, answer: number): 'green' | 'yellow' | 'orange' | 'red' {
  const ratio = guess / answer;
  if (isWin(ratio)) return 'green';
  if (ratio >= 0.5 && ratio <= 2) return 'yellow';
  if (ratio >= 0.1 && ratio <= 10) return 'orange';
  return 'red';
}

/**
 * How far off a guess is, as ranges. `from` and `to` are "times too high/low".
 * The label says the whole range, so "3× to 10×" never hides a 9× miss.
 */
const DISTANCES = [
  { from: 1.05, to: 1.5, label: 'less than 1.5×' },
  { from: 1.5, to: 3, label: '1.5× to 3×' },
  { from: 3, to: 10, label: '3× to 10×' },
  { from: 10, to: 100, label: '10× to 100×' },
  { from: 100, to: 1000, label: '100× to 1,000×' },
  { from: 1000, to: Infinity, label: 'more than 1,000×' },
];

function distanceFor(times: number) {
  return DISTANCES.find((d) => times < d.to) ?? DISTANCES[DISTANCES.length - 1];
}

export function fermiFeedback(guess: number, answer: number): FermiFeedback {
  const ratio = guess / answer;
  const win = isWin(ratio);
  if (win) return { direction: null, times: null, color: 'green', win: true };
  const direction = ratio > 1 ? 'lower' : 'higher';
  const times = distanceFor(ratio > 1 ? ratio : 1 / ratio).label;
  return { direction, times, color: fermiColor(guess, answer), win: false };
}

export interface FermiScale {
  /** Left and right end of the scale, always whole powers of ten. */
  min: number;
  max: number;
  /** Where the answer can still be, worked out only from the feedback given. */
  low: number;
  high: number;
  /** The answer may even lie beyond this end (a guess more than 1,000× off). */
  openLow: boolean;
  openHigh: boolean;
}

/**
 * The scale under the guesses. It is built from the guesses and the feedback the
 * player already has, never from the answer itself: an earlier version centred
 * the scale on the answer, so the middle gave it away.
 */
export function fermiScale(guesses: FermiGuess[], answerWhenOver?: number): FermiScale {
  let low = 0;
  let high = Infinity;
  for (const { guess, fb } of guesses) {
    const d = DISTANCES.find((x) => x.label === fb.times);
    if (!d) continue;
    if (fb.direction === 'lower') {
      high = Math.min(high, guess / d.from);
      low = Math.max(low, guess / d.to);
    } else {
      low = Math.max(low, guess * d.from);
      high = Math.min(high, guess * d.to);
    }
  }
  const marks = guesses.map((g) => g.guess);
  if (low > 0) marks.push(low);
  if (high < Infinity) marks.push(high);
  if (answerWhenOver) marks.push(answerWhenOver);
  const from = Math.floor(Math.log10(Math.min(...marks)) - 0.15);
  const to = Math.ceil(Math.log10(Math.max(...marks)) + 0.15);
  // Number('1e-7') instead of 10 ** -7, which is 1.0000000000000001e-7.
  const min = Number(`1e${from}`);
  const max = Number(`1e${to}`);
  return { min, max, low: Math.max(low, min), high: Math.min(high, max), openLow: low === 0, openHigh: high === Infinity };
}

/** The shaded part in words, rounded outward to two figures so it stays honest and short. */
export function fermiRange({ low, high, openLow, openHigh }: FermiScale): string {
  const two = (x: number, up: boolean) => {
    const p = Number(`1e${Math.floor(Math.log10(x)) - 1}`);
    return formatNumber((up ? Math.ceil(x / p - 1e-9) : Math.floor(x / p + 1e-9)) * p);
  };
  if (openLow && openHigh) return '';
  // "or less" / "or more": a miss of exactly 1,000× puts the answer on the edge itself.
  if (openLow) return `${two(high, true)} or less`;
  if (openHigh) return `${two(low, false)} or more`;
  const from = two(low, false);
  const to = two(high, true);
  // Two guesses exactly on the edges of their hints leave a single number.
  return from === to ? `About ${from}` : `Between ${from} and ${to}`;
}

export function initFermiState(puzzle: FermiPuzzle): FermiState {
  return {
    puzzle,
    guesses: [],
    attempts: 0,
    maxAttempts: 6,
    won: false,
    over: false,
  };
}

const EMOJI = { green: '🟩', yellow: '🟨', orange: '🟧', red: '🟥' };

export function shareFermiText(guesses: FermiGuess[], label: string, score: string, prompt: string): string {
  const line = guesses.map((g) => EMOJI[g.fb.color]).join('');
  return [
    `FERMI ${label} ${score}`,
    prompt,
    line,
    'yodoku.app/fermi — guess the number, learn the scale',
  ].join('\n');
}
