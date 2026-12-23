import Dexie from 'dexie';
import { db, type Game } from '../db/schema';
import type { ExplorerGroup } from './explorerGroups';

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

/** How long a position stays on the board before lichess is asked about it: stepping through a game sends nothing. */
export const REMOTE_SETTLE_MS = 250;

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
    })
      .catch((e: Error) => {
        if (e.name === 'AbortError') throw e;
        throw new Error('Could not reach Lichess. Check your internet connection.');
      })
      .then(async (r) => {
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

/** The position (FEN) is sent, and for the Lichess games which ratings and speeds to count (`group`). */
export function fetchLichessExplorer(
  source: 'masters' | 'lichess',
  fen: string,
  group: ExplorerGroup,
  token?: string,
  signal?: AbortSignal,
): Promise<ExplorerResult> {
  const q = new URLSearchParams({ fen, moves: '12', topGames: '0', recentGames: '0' });
  if (source === 'lichess') {
    q.set('variant', 'standard');
    q.set('speeds', group.speeds);
    q.set('ratings', group.ratings);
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

/** What the explorer needs of one of your games: its moves joined by spaces ("e4 e5 Nf3 "), and nothing else of it. */
export interface GameLine {
  moves: string;
  result: 'white' | 'draws' | 'black';
  myColor?: 'white' | 'black';
}

export const toGameLine = (g: Pick<Game, 'moves' | 'result' | 'myColor'>): GameLine => ({
  moves: g.moves.length ? `${g.moves.join(' ')} ` : '',
  result: g.result === '1-0' ? 'white' : g.result === '0-1' ? 'black' : 'draws',
  myColor: g.myColor,
});

/** The games that began with these moves, and what was played next. */
export function exploreLines(lines: GameLine[], sans: string[], myColor?: 'white' | 'black'): ExplorerResult {
  const prefix = sans.length ? `${sans.join(' ')} ` : '';
  const byMove = new Map<string, ExplorerMove>();
  const sum = { white: 0, draws: 0, black: 0 };
  for (const g of lines) {
    if ((myColor && g.myColor !== myColor) || !g.moves.startsWith(prefix)) continue;
    sum[g.result]++;
    const san = g.moves.slice(prefix.length, g.moves.indexOf(' ', prefix.length));
    if (!san) continue;
    const e = byMove.get(san) ?? { uci: '', san, white: 0, draws: 0, black: 0 };
    e[g.result]++;
    byMove.set(san, e);
  }
  const moves = [...byMove.values()].sort((a, b) => b.white + b.draws + b.black - (a.white + a.draws + a.black));
  return { ...sum, moves };
}

const PAGE = 1000;

/** Read once, a page of games at a time, and used for every position until the games change. */
let library: Promise<GameLine[]> | null = null;
let watching = false;

function gameLines(): Promise<GameLine[]> {
  if (!watching) {
    watching = true;
    Dexie.on('storagemutated', (parts) => {
      if (Object.keys(parts).some((k) => k.startsWith(`idb://${db.name}/games/`))) library = null;
    });
  }
  if (!library) {
    const read = async () => {
      const out: GameLine[] = [];
      let last = '';
      for (;;) {
        const page = await db.games.where('id').above(last).limit(PAGE).toArray();
        for (const g of page) out.push(toGameLine(g));
        if (page.length < PAGE) return out;
        last = page[page.length - 1].id;
      }
    };
    const p = read();
    library = p;
    p.catch(() => {
      if (library === p) library = null;
    });
  }
  return library;
}

/** Explorer over your own imported games: positions reached by the same move order. */
export async function localExplorer(sans: string[], myColor?: 'white' | 'black'): Promise<ExplorerResult> {
  return exploreLines(await gameLines(), sans, myColor);
}
