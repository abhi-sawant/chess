import type { Termination } from '../db/schema';

/**
 * The ending a PGN `Termination` tag names, if it does. Of "X won by resignation" only the words after "won" count: a
 * name can hold any of the others. `draw`: running out of time then means the opponent could not win.
 */
export function termFromHeader(text: string, draw = false): Termination | undefined {
  const all = text.toLowerCase();
  const t = /^.*\b(?:won|drawn)\b(.*)$/.exec(all)?.[1] ?? all;
  if (t.includes('checkmate')) return 'checkmate';
  if (t.includes('resign')) return 'resignation';
  if (t.includes('abandon')) return 'abandoned';
  if (t.includes('insufficient')) return 'insufficient'; // "by timeout vs insufficient material"
  if (/\b(?:50|fifty)[- ]?move/.test(t)) return 'fifty';
  if (t.includes('time')) return draw ? 'insufficient' : 'timeout'; // "on time", "Time forfeit"
  if (t.includes('repetition')) return 'repetition';
  if (t.includes('stalemate')) return 'stalemate';
  if (t.includes('agreement') || t.includes('agreed')) return 'agreement';
  return undefined;
}
