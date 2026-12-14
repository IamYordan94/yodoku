// One to three stars for a finished game; 0 means not solved. No imports.
export type Stars = 0 | 1 | 2 | 3;

export function starsByHints(hints: number): Stars {
  if (hints <= 0) return 3;
  if (hints <= 2) return 2;
  return 1;
}

export function starsChangeByOne(moves: number, optimal: number): Stars {
  const extra = moves - optimal;
  if (extra <= 2) return 3;
  if (extra <= 4) return 2;
  return 1;
}

export function starsOrderle(won: boolean, attempts: number, optimal: number): Stars {
  if (!won) return 0;
  const extra = attempts - optimal;
  if (extra <= 0) return 3;
  if (extra <= 1) return 2;
  return 1;
}

export function starsFermi(won: boolean, attempts: number): Stars {
  if (!won) return 0;
  if (attempts <= 2) return 3;
  if (attempts <= 4) return 2;
  return 1;
}

export function starsQuiz(correct: number, total: number): Stars {
  if (total <= 0) return 0;
  if (correct * 10 >= total * 9) return 3;
  if (correct * 10 >= total * 6) return 2;
  if (correct * 10 >= total * 3) return 1;
  return 0;
}

export function starsSeven(tierLabel: string): Stars {
  if (tierLabel === 'Perfect' || tierLabel === 'Mastermind') return 3;
  if (tierLabel === 'Amazing' || tierLabel === 'Great') return 2;
  if (tierLabel === 'Solid' || tierLabel === 'Good') return 1;
  return 0;
}
