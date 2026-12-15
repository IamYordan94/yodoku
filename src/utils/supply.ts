// supply.ts — does this copy of Yodoku still hold new puzzles for a game?
//
// The website gets new puzzles the moment they are published. The Android app
// carries its own copy, so it gets them only with an app update. When the site
// is built, vite.config.ts asks scripts/sustain/runway.mjs for the last date on
// which each game still plays a puzzle nobody has had before, and stores the
// answers in __FRESH_UNTIL__. From the day after that date the game brings back
// older puzzles, and the app says so (components/UpdateNotice.tsx).
//
// This file must stay free of imports: node runs it directly in
// scripts/test-supply.mjs. There the build value does not exist, so keep the
// `typeof` check.

export type SupplyGame = 'lettermix' | 'cbo' | 'wordpool' | 'orderle' | 'fermi' | 'quiz' | 'seven';
export type Supply = Partial<Record<SupplyGame, string>>;

declare const __FRESH_UNTIL__: Supply | undefined;

/** Every game, in the order of the home page. */
export const SUPPLY_GAMES: readonly { key: SupplyGame; name: string }[] = [
  { key: 'lettermix', name: 'Clear the String' },
  { key: 'cbo', name: 'Change by One' },
  { key: 'wordpool', name: 'Word Pool' },
  { key: 'orderle', name: 'ORDERLE' },
  { key: 'fermi', name: 'FERMI' },
  { key: 'quiz', name: 'Quiz Master' },
  { key: 'seven', name: '7 Letters' },
];

/** Last date with a new puzzle per game, as stored when this copy was built. */
export function builtSupply(): Supply {
  return typeof __FRESH_UNTIL__ === 'undefined' ? {} : (__FRESH_UNTIL__ ?? {});
}

const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** True from the day after `freshUntil`. A missing or broken date never counts as ended. */
export function supplyEnded(freshUntil: string | undefined, today: string): boolean {
  return isDate(freshUntil) && isDate(today) && today > freshUntil;
}

/** The games that have no new puzzle left on `today`, in home page order. */
export function gamesWithoutNew(supply: Supply, today: string): SupplyGame[] {
  return SUPPLY_GAMES.filter((g) => supplyEnded(supply[g.key], today)).map((g) => g.key);
}

/** "Quiz Master", "Quiz Master and Word Pool", "ORDERLE, FERMI and Quiz Master". */
export function gameNames(keys: readonly SupplyGame[]): string {
  const names = SUPPLY_GAMES.filter((g) => keys.includes(g.key)).map((g) => g.name);
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
