import { Chess } from 'chess.js';
import raw from './openings.json';
import type { OpeningInfo } from '../db/schema';
import { familyOf, UNCLASSIFIED } from './family';

// This module holds the whole opening table (about 480 KB): import names from `family.ts` where that is all you need.
const table = raw as unknown as Record<string, [string, string, number]>;
export const MAX_PLIES = 36; // deepest line in the dataset

/** The named opening of exactly this position, if it has one. */
export function openingAt(fen: string): { eco: string; name: string } | undefined {
  const hit = table[fen.split(' ').slice(0, 4).join(' ')] as [string, string, number] | undefined;
  return hit && { eco: hit[0], name: hit[1] };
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
    const hit = openingAt(chess.fen());
    if (hit) best = { ...hit, family: familyOf(hit.name), plies: i + 1 };
  }
  return best;
}
