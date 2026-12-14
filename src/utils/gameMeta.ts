// Names, labels and addresses of the seven games. No imports.
export type GameId = 'lettermix' | 'changebyone' | 'wordpool' | 'orderle' | 'fermi' | 'quiz' | 'seven';

export const GAME_ORDER: readonly GameId[] = ['lettermix', 'changebyone', 'wordpool', 'orderle', 'fermi', 'quiz', 'seven'];

export const GAME_META: Record<GameId, { name: string; kind: string; accent: string; initial: string }> = {
  lettermix: { name: 'Clear the String', kind: 'Words', accent: '#ff5a5f', initial: 'C' },
  changebyone: { name: 'Change by One', kind: 'Word ladder', accent: '#5bc9ff', initial: 'C' },
  wordpool: { name: 'Word Pool', kind: 'Categories', accent: '#7aa7ff', initial: 'W' },
  orderle: { name: 'ORDERLE', kind: 'Put in order', accent: '#39c96b', initial: 'O' },
  fermi: { name: 'FERMI', kind: 'Estimate', accent: '#ff6b35', initial: 'F' },
  quiz: { name: 'Quiz Master', kind: 'Trivia', accent: '#a78bfa', initial: 'Q' },
  seven: { name: '7 Letters', kind: 'Make words', accent: '#e7b10a', initial: '7' },
};

/** Address of a game's play screen; with a date it opens that day. */
export function gamePath(id: GameId, date?: string): string {
  switch (id) {
    case 'lettermix':
      return date ? `/lettermix/play/${date}/easy` : '/lettermix/play';
    case 'changebyone':
      return date ? `/changebyone/play/${date}` : '/changebyone/play';
    case 'wordpool':
      return date ? `/wordpool/${date}` : '/wordpool/play';
    default:
      return date ? `/${id}/play?date=${date}` : `/${id}/play`;
  }
}

/** Position of the game in the daily order, 1 to 7. */
export function gameNumber(id: GameId): number {
  return GAME_ORDER.indexOf(id) + 1;
}
