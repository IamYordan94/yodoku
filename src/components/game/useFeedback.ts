// One message at a time in the strip above the deck (spec rule 6).
// 'bad' also plays the bad sound, gives a light vibration and shakes the board
// (GameScreen does the shake); 'good' plays the good sound.
import { useCallback, useEffect, useRef, useState } from 'react';
import { playSound } from '../../utils/sound';
import { hapticTap } from '../../utils/nativeShell';

export type Feedback = { text: string; kind: 'bad' | 'good' | 'info'; id: number };

const SHOW_MS = 1600;

export function useFeedback(): { feedback: Feedback | null; say(text: string, kind: 'bad' | 'good' | 'info'): void } {
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const nextId = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  const say = useCallback((text: string, kind: 'bad' | 'good' | 'info') => {
    if (kind === 'bad') {
      playSound('bad');
      hapticTap();
    } else if (kind === 'good') {
      playSound('good');
    }
    nextId.current += 1;
    const id = nextId.current;
    setFeedback({ text, kind, id });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setFeedback((now) => (now && now.id === id ? null : now));
    }, SHOW_MS);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return { feedback, say };
}
