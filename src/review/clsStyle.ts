import type { Cls } from './types';

export const CLS_STYLE: Record<Cls, { color: string; glyph: string }> = {
  brilliant: { color: '#1baca6', glyph: '!!' },
  great: { color: '#5c8bb0', glyph: '!' },
  best: { color: '#7fa650', glyph: '★' },
  excellent: { color: '#96bc4b', glyph: '✓' },
  good: { color: '#a3b18a', glyph: '✓' },
  book: { color: '#a88865', glyph: '♘' },
  forced: { color: '#8a8a8a', glyph: '→' },
  inaccuracy: { color: '#f2b631', glyph: '?!' },
  mistake: { color: '#e58f2a', glyph: '?' },
  miss: { color: '#d8613b', glyph: '✗' },
  blunder: { color: '#ca3431', glyph: '??' },
  none: { color: 'transparent', glyph: '' },
};
