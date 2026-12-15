import { Chess } from 'chess.js';
import raw from './openings.json';
import type { OpeningInfo } from '../db/schema';

const table = raw as unknown as Record<string, [string, string, number]>;
const MAX_PLIES = 36; // deepest line in the dataset

export const UNCLASSIFIED: OpeningInfo = { eco: '', name: 'Unclassified', family: 'Unclassified', plies: 0 };

export function familyOf(name: string): string {
  const i = name.indexOf(':');
  return (i === -1 ? name : name.slice(0, i)).trim();
}

/** Replays SAN moves and returns the deepest named position reached (handles transpositions). */
export function detectOpening(moves: string[]): OpeningInfo {
  const chess = new Chess();
  let best: OpeningInfo = UNCLASSIFIED;
  const n = Math.min(moves.length, MAX_PLIES);
  for (let i = 0; i < n; i++) {
    try {
      chess.move(moves[i]);
    } catch {
      break;
    }
    const hit = table[chess.fen().split(' ').slice(0, 4).join(' ')];
    if (hit) best = { eco: hit[0], name: hit[1], family: familyOf(hit[1]), plies: i + 1 };
  }
  return best;
}
