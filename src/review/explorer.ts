import { db } from '../db/schema';

export interface ExplorerMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  averageRating?: number;
}

export interface ExplorerResult {
  white: number;
  draws: number;
  black: number;
  moves: ExplorerMove[];
  opening?: { eco: string; name: string } | null;
}

export type ExplorerSource = 'mine' | 'masters' | 'lichess';

export class ExplorerAuthError extends Error {}

const cache = new Map<string, Promise<unknown>>();

async function getJson<T>(url: string, token: string | undefined, signal?: AbortSignal): Promise<T> {
  const key = `${url}|${token ? 1 : 0}`;
  let p = cache.get(key) as Promise<T> | undefined;
  if (!p) {
    p = fetch(url, {
      signal,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    }).then(async (r) => {
      if (r.status === 401 || r.status === 403)
        throw new ExplorerAuthError('Lichess asked for a personal API token. Add one on the Import page.');
      if (r.status === 429) throw new Error('Lichess rate limit reached. Wait a minute and try again.');
      if (!r.ok) throw new Error(`Lichess returned ${r.status}`);
      return (await r.json()) as T;
    });
    cache.set(key, p);
    p.catch(() => cache.delete(key));
  }
  return p;
}

/** Only the position (FEN) is sent. */
export function fetchLichessExplorer(
  source: 'masters' | 'lichess',
  fen: string,
  token?: string,
  signal?: AbortSignal,
): Promise<ExplorerResult> {
  const q = new URLSearchParams({ fen, moves: '12', topGames: '0', recentGames: '0' });
  if (source === 'lichess') {
    q.set('variant', 'standard');
    q.set('speeds', 'blitz,rapid,classical');
    q.set('ratings', '1600,1800,2000,2200,2500');
  }
  return getJson<ExplorerResult>(`https://explorer.lichess.ovh/${source}?${q}`, token, signal);
}

export type TbCategory =
  | 'win'
  | 'unknown'
  | 'syzygy-win'
  | 'maybe-win'
  | 'cursed-win'
  | 'draw'
  | 'blessed-loss'
  | 'maybe-loss'
  | 'syzygy-loss'
  | 'loss';

export interface TablebaseMove {
  uci: string;
  san: string;
  /** from the side that moves NEXT (the opponent's view) */
  category: TbCategory;
  dtz?: number | null;
  dtm?: number | null;
  checkmate?: boolean;
  stalemate?: boolean;
}

export interface TablebaseResult {
  /** from the side to move */
  category: TbCategory;
  dtz?: number | null;
  dtm?: number | null;
  moves: TablebaseMove[];
}

export const pieceCount = (fen: string) => fen.split(' ')[0].replace(/[^a-z]/gi, '').length;

export function fetchTablebase(fen: string, signal?: AbortSignal): Promise<TablebaseResult> {
  return getJson<TablebaseResult>(
    `https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`,
    undefined,
    signal,
  );
}

const norm = (san: string) => san.replace(/[+#!?]/g, '');

/** Explorer over your own imported games: positions reached by the same move order. */
export async function localExplorer(sans: string[], myColor?: 'white' | 'black'): Promise<ExplorerResult> {
  const prefix = sans.map(norm);
  const byMove = new Map<string, ExplorerMove>();
  let white = 0;
  let draws = 0;
  let black = 0;
  await db.games.each((g) => {
    if (myColor && g.myColor !== myColor) return;
    if (g.moves.length < prefix.length) return;
    for (let i = 0; i < prefix.length; i++) if (norm(g.moves[i]) !== prefix[i]) return;
    const res = g.result === '1-0' ? 'white' : g.result === '0-1' ? 'black' : 'draws';
    if (res === 'white') white++;
    else if (res === 'black') black++;
    else draws++;
    const next = g.moves[prefix.length];
    if (!next) return;
    const k = norm(next);
    const e = byMove.get(k) ?? { uci: '', san: next, white: 0, draws: 0, black: 0 };
    e[res]++;
    byMove.set(k, e);
  });
  const moves = [...byMove.values()].sort((a, b) => b.white + b.draws + b.black - (a.white + a.draws + a.black));
  return { white, draws, black, moves };
}
