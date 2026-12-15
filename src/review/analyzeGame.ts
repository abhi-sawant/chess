import { Chess } from 'chess.js';
import type { Game } from '../db/schema';
import type { Analyser } from '../engine/uci';
import type { PlyAnalysis } from './types';

/** plies of each principal variation kept in the stored review */
export const MAX_PV = 20;

export interface AnalyzeOptions {
  depth: number;
  multipv: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number, partial: PlyAnalysis[]) => void;
}

/** FENs for every position of the game: index 0 = start, index i = after i moves. */
export function gameFens(moves: string[]): string[] {
  const c = new Chess();
  const fens = [c.fen()];
  for (const san of moves) {
    c.move(san);
    fens.push(c.fen());
  }
  return fens;
}

function terminalWin(fen: string): number | undefined {
  const c = new Chess(fen);
  if (c.isCheckmate()) return c.turn() === 'w' ? 0 : 100;
  if (c.isStalemate() || c.isInsufficientMaterial()) return 50;
  return undefined;
}

export class AbortError extends Error {
  constructor() {
    super('Review cancelled');
    this.name = 'AbortError';
  }
}

export async function analyzeGame(
  game: Pick<Game, 'moves'>,
  engine: Analyser,
  opts: AnalyzeOptions,
): Promise<PlyAnalysis[]> {
  const fens = gameFens(game.moves);
  const out: PlyAnalysis[] = [];
  const onAbort = () => engine.stop();
  opts.signal?.addEventListener('abort', onAbort);
  try {
    for (let i = 0; i < fens.length; i++) {
      if (opts.signal?.aborted) throw new AbortError();
      const fen = fens[i];
      const term = terminalWin(fen);
      if (term !== undefined) {
        out.push({ fen, lines: [], terminalWhiteWin: term });
      } else {
        const r = await engine.analyse(fen, { depth: opts.depth, multipv: opts.multipv });
        if (opts.signal?.aborted) throw new AbortError();
        // keep full-ish PVs so the review can show the whole best line; drop search stats
        out.push({
          fen,
          lines: r.lines.map((l) => ({
            multipv: l.multipv,
            depth: l.depth,
            cp: l.cp,
            mate: l.mate,
            pv: l.pv.slice(0, MAX_PV),
          })),
        });
      }
      opts.onProgress?.(i + 1, fens.length, out);
    }
    return out;
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
  }
}
