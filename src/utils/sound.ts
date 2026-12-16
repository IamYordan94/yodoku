// sound.ts — the game's sounds.
//
// Four short sounds, made by the device itself (Web Audio), so there are no
// sound files to load and nothing to download:
//   tap   a button was pressed
//   good  a right word, answer or step
//   bad   a wrong one
//   win   a puzzle is finished
//
// Every sound checks the player's switch first (settings.ts) and never throws:
// a phone without sound support simply stays silent.

import { useEffect, useRef } from 'react';
import { soundOn } from './settings';

export type SoundName = 'tap' | 'good' | 'bad' | 'win';

let context: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    if (!context) {
      const Ctor = window.AudioContext
        ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      context = new Ctor();
    }
    // Browsers keep sound paused until the first touch. Every sound here follows
    // a touch, so this wakes it up.
    if (context.state === 'suspended') void context.resume().catch(() => undefined);
    return context;
  } catch {
    return null;
  }
}

type Tone = { type?: OscillatorType; volume?: number; slideTo?: number };

function tone(ac: AudioContext, at: number, pitch: number, length: number, { type = 'triangle', volume = 0.09, slideTo }: Tone = {}) {
  const osc = ac.createOscillator();
  const level = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(pitch, at);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + length);
  // A quick fade in and out: without it every note starts and ends with a click.
  level.gain.setValueAtTime(0.0001, at);
  level.gain.exponentialRampToValueAtTime(volume, at + 0.008);
  level.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(level).connect(ac.destination);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

export function playSound(name: SoundName): void {
  if (!soundOn()) return;
  const ac = audio();
  if (!ac) return;
  try {
    const now = ac.currentTime;
    if (name === 'tap') {
      // A soft, low tick: a pure tone that drops a little, at under half the old
      // volume (the owner found the first one too loud on a real phone).
      tone(ac, now, 420, 0.035, { type: 'sine', volume: 0.02, slideTo: 320 });
    } else if (name === 'good') {
      tone(ac, now, 660, 0.09);
      tone(ac, now + 0.08, 990, 0.15);
    } else if (name === 'bad') {
      tone(ac, now, 196, 0.17, { type: 'square', volume: 0.035, slideTo: 147 });
    } else {
      [523.25, 659.25, 783.99, 1046.5].forEach((pitch, i) => {
        tone(ac, now + i * 0.1, pitch, i === 3 ? 0.34 : 0.16);
      });
    }
  } catch {
    /* stay silent */
  }
}

/**
 * Plays a sound when a number goes up while the screen is open: a puzzle that
 * turns from "not won" (0) to "won" (1), or one more finished part. A puzzle
 * that was already finished when the screen opened stays silent.
 *
 * `waitMs` lets the sound of the last right answer finish first.
 */
export function useSoundOnRise(value: number, name: SoundName, waitMs = 0): void {
  const before = useRef(value);
  useEffect(() => {
    const rose = value > before.current;
    before.current = value;
    if (!rose) return;
    if (waitMs <= 0) {
      playSound(name);
      return;
    }
    const timer = window.setTimeout(() => playSound(name), waitMs);
    return () => window.clearTimeout(timer);
  }, [value, name, waitMs]);
}
