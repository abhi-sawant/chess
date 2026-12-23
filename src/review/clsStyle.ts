import type { Cls } from './types';

/** Badge colours are tokens in styles.css (`--cls-*`), so the colour-blind safe palette can replace them. */
export const CLS_STYLE: Record<Cls, { color: string; glyph: string }> = {
  brilliant: { color: 'var(--cls-brilliant)', glyph: '!!' },
  great: { color: 'var(--cls-great)', glyph: '!' },
  best: { color: 'var(--cls-best)', glyph: '★' },
  excellent: { color: 'var(--cls-excellent)', glyph: '✓' },
  good: { color: 'var(--cls-good)', glyph: '✓' },
  book: { color: 'var(--cls-book)', glyph: '♘' },
  forced: { color: 'var(--cls-forced)', glyph: '→' },
  inaccuracy: { color: 'var(--cls-inaccuracy)', glyph: '?!' },
  mistake: { color: 'var(--cls-mistake)', glyph: '?' },
  miss: { color: 'var(--cls-miss)', glyph: '✗' },
  blunder: { color: 'var(--cls-blunder)', glyph: '??' },
  none: { color: 'transparent', glyph: '' },
};
