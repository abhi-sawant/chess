import { useCallback } from 'react';

export type SoundKind = 'move' | 'capture' | 'check' | 'castle' | 'correct' | 'wrong';

/** One for the whole app: a browser allows only a few, and leaving a page does not close its own. */
let context: AudioContext | undefined;

/** Tiny synthesized move sounds (no audio files). */
export function useSounds(enabled: boolean) {
  return useCallback(
    (kind: SoundKind) => {
      if (!enabled) return;
      try {
        const ctx = (context ??= new AudioContext());
        if (ctx.state === 'suspended') void ctx.resume();
        const tone = (freq: number, at: number, dur: number, type: OscillatorType = 'triangle', vol = 0.18) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.type = type;
          o.frequency.value = freq;
          g.gain.setValueAtTime(vol, ctx.currentTime + at);
          g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + dur);
          o.connect(g).connect(ctx.destination);
          o.start(ctx.currentTime + at);
          o.stop(ctx.currentTime + at + dur + 0.02);
        };
        switch (kind) {
          case 'move':
            tone(420, 0, 0.07, 'square', 0.06);
            break;
          case 'capture':
            tone(260, 0, 0.09, 'square', 0.09);
            tone(180, 0.03, 0.08, 'square', 0.06);
            break;
          case 'check':
            tone(660, 0, 0.08);
            tone(880, 0.08, 0.1);
            break;
          case 'castle':
            tone(420, 0, 0.06, 'square', 0.06);
            tone(420, 0.09, 0.06, 'square', 0.06);
            break;
          case 'correct':
            tone(523, 0, 0.1);
            tone(659, 0.1, 0.1);
            tone(784, 0.2, 0.16);
            break;
          case 'wrong':
            tone(300, 0, 0.14, 'sawtooth', 0.08);
            tone(220, 0.14, 0.2, 'sawtooth', 0.08);
            break;
        }
      } catch {
        /* audio unavailable */
      }
    },
    [enabled],
  );
}

export function soundForSan(san: string): SoundKind {
  if (san.includes('+') || san.includes('#')) return 'check';
  if (san.startsWith('O-O')) return 'castle';
  if (san.includes('x')) return 'capture';
  return 'move';
}
