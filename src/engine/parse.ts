// Pure UCI parsing, kept free of Worker/DOM so it is unit-testable.

export interface PvLine {
  multipv: number;
  depth: number;
  /** centipawns, from WHITE's perspective */
  cp?: number;
  /** mate in N plies-of-moves, from WHITE's perspective (positive = white mates) */
  mate?: number;
  /** principal variation in UCI notation (e2e4) */
  pv: string[];
  seldepth?: number;
  nodes?: number;
  nps?: number;
}

export interface AnalysisResult {
  /** sorted by multipv rank; lines[0] is the best line */
  lines: PvLine[];
  bestmove: string | null;
}

/** Parse an `info ... score ... pv ...` line. Returns null for lines without a score/pv (e.g. currmove). */
export function parseInfo(line: string, whiteToMove: boolean): PvLine | null {
  if (!line.startsWith('info ') || !line.includes(' score ') || !line.includes(' pv ')) return null;
  // bound-only scores are unreliable partial results
  if (/\b(lowerbound|upperbound)\b/.test(line)) return null;
  const t = line.split(/\s+/);
  const sign = whiteToMove ? 1 : -1;
  let depth = 0;
  let multipv = 1;
  let cp: number | undefined;
  let mate: number | undefined;
  let pv: string[] = [];
  let seldepth: number | undefined;
  let nodes: number | undefined;
  let nps: number | undefined;
  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case 'depth':
        depth = Number(t[++i]);
        break;
      case 'multipv':
        multipv = Number(t[++i]);
        break;
      case 'seldepth':
        seldepth = Number(t[++i]);
        break;
      case 'nodes':
        nodes = Number(t[++i]);
        break;
      case 'nps':
        nps = Number(t[++i]);
        break;
      case 'score': {
        const kind = t[++i];
        const v = Number(t[++i]);
        if (kind === 'cp') cp = v * sign;
        else if (kind === 'mate') mate = v * sign;
        break;
      }
      case 'pv':
        pv = t.slice(i + 1);
        i = t.length;
        break;
    }
  }
  if (cp === undefined && mate === undefined) return null;
  const out: PvLine = { multipv, depth, cp, mate, pv };
  if (seldepth !== undefined) out.seldepth = seldepth;
  if (nodes !== undefined) out.nodes = nodes;
  if (nps !== undefined) out.nps = nps;
  return out;
}

export function parseBestmove(line: string): string | null | undefined {
  const m = /^bestmove\s+(\S+)/.exec(line);
  if (!m) return undefined; // not a bestmove line
  return m[1] === '(none)' || m[1] === '0000' ? null : m[1];
}

export function sideToMove(fen: string): 'w' | 'b' {
  return fen.split(' ')[1] === 'b' ? 'b' : 'w';
}
