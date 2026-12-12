// Daily progress — "played today" signals for the hub strip.
import { getDailySummary } from './dailySummary';

const PLAYED_KEYS: Record<string, string> = {
  orderle: 'yodoku_orderle_played',
  fermi: 'yodoku_fermi_played',
};

/** Call when a game is won (ORDERLE/FERMI keep no completion storage). */
export function markPlayed(game: 'orderle' | 'fermi', date: string): void {
  try {
    localStorage.setItem(PLAYED_KEYS[game], date);
  } catch {
    // ignore
  }
}

export interface HubGame {
  id: string;
  label: string;
  accent: string;
  to: string;
  played: boolean;
}

const HUB: Record<string, { accent: string; to: string }> = {
  lettermix: { accent: '#D63B3B', to: '/lettermix' },
  changebyone: { accent: '#3E9FA8', to: '/changebyone' },
  wordpool: { accent: '#9FC3DA', to: '/wordpool' },
  orderle: { accent: '#39c96b', to: '/orderle' },
  fermi: { accent: '#ff6b35', to: '/fermi' },
  quiz: { accent: '#8b5cf6', to: '/quiz' },
  seven: { accent: '#E7B10A', to: '/seven' },
};

export function getTodayProgress(): HubGame[] {
  return getDailySummary().items.map(({ id, label, played }) => ({ id, label, played, ...HUB[id] }));
}
