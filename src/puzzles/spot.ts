// "Which move is the blunder?": a few moves of a reviewed game with exactly one blunder among them. Built in the puzzle
// worker (`findSpot`), one game at a time until one fits.
import type { ChessDB, Game } from '../db/schema';
import type { PartialDate } from '../import/dates';
import { buildReview } from '../review/buildReview';
import { pvToSan, type LineMove } from '../review/lines';
import { REVIEW_FACTS_VERSION, type MoveReview, type ReviewMethod, type StoredReview } from '../review/types';
import { whiteWinOfPly } from '../review/winProbability';
import { newestReviewed } from './fromGames';
import { shuffle } from './codec';

export interface Spot {
  /** `<game>-<ply of the blunder>` */
  id: string;
  gameId: string;
  /** the position the moves start from */
  fen: string;
  moves: LineMove[];
  /** index of the blunder in `moves`, and its ply in the game */
  at: number;
  ply: number;
  /** the better move, and the mover's win% with it and after the blunder */
  best: { uci: string; san: string; win: number };
  win: number;
  /** played by the user, so it can come back as a puzzle */
  mine: boolean;
  myColor: 'white' | 'black';
  rating: number;
  from: { opponent?: string; playedAt: string; partialDate?: PartialDate };
}

/** Half-moves shown, and the fewest where the game ends or another mistake is near. */
const LONGEST = 8;
const SHORTEST = 5;
/** Half-moves before the blunder. */
const LEAD = 1;
const ERRORS = new Set(['mistake', 'miss', 'blunder']);
/** No method calls less of a loss a blunder: such games needn't be judged at all. */
const MIN_DROP = 5;

/** Where the moves shown start and end (indexes, end excluded), with the blunder anywhere but first. */
export function windowAround(moves: Pick<MoveReview, 'cls'>[], i: number, rand: () => number) {
  for (let len = LONGEST; len >= SHORTEST; len--) {
    const starts: number[] = [];
    for (let s = Math.max(0, i - len + 1); s <= i - LEAD && s + len <= moves.length; s++)
      if (!moves.slice(s, s + len).some((m, k) => s + k !== i && ERRORS.has(m.cls))) starts.push(s);
    if (starts.length) {
      const start = starts[Math.floor(rand() * starts.length)];
      return { start, end: start + len };
    }
  }
  return undefined;
}

/** Every blunder of a game that can be asked about, leaving out the ones in `seen`. */
export function spotsIn(
  game: Game,
  stored: Pick<StoredReview, 'plies'>,
  method: ReviewMethod,
  seen: ReadonlySet<string>,
  rand: () => number,
): Spot[] {
  if (!game.myColor) return [];
  const wins = stored.plies.map(whiteWinOfPly);
  const drops = wins.some((w, i) => i > 0 && Math.abs(w - wins[i - 1]) >= MIN_DROP && !seen.has(`${game.id}-${i}`));
  if (!drops) return [];
  const { moves } = buildReview(game, stored.plies, method);
  return moves.flatMap((m, i) => {
    const id = `${game.id}-${m.ply}`;
    if (m.cls !== 'blunder' || !m.bestUci || !m.bestSan || seen.has(id)) return [];
    const w = windowAround(moves, i, rand);
    if (!w) return [];
    const shown = moves.slice(w.start, w.end);
    return [
      {
        id,
        gameId: game.id,
        fen: shown[0].fenBefore,
        moves: pvToSan(
          shown[0].fenBefore,
          shown.map((x) => x.uci),
        ),
        at: i - w.start,
        ply: m.ply,
        best: { uci: m.bestUci, san: m.bestSan, win: Math.round(m.winBefore) },
        win: Math.round(m.winAfter),
        mine: m.color === game.myColor![0],
        myColor: game.myColor!,
        rating: game.myRating ?? 1500,
        from: {
          opponent: game.opponent,
          playedAt: game.playedAt,
          ...(game.partialDate && { partialDate: game.partialDate }),
        },
      },
    ];
  });
}

/** Games gone through before, by method: how many of `seen` were theirs when nothing was left to ask in them. */
const usedUp = new Map<string, number>();

/** A blunder from one of the newest reviewed games, not one of `seen`; undefined when all were asked. */
export async function findSpot(
  db: ChessDB,
  method: ReviewMethod,
  seen: ReadonlySet<string>,
  rand: () => number = Math.random,
): Promise<Spot | undefined> {
  const asked = new Map<string, number>();
  for (const s of seen) {
    const id = s.slice(0, s.lastIndexOf('-'));
    asked.set(id, (asked.get(id) ?? 0) + 1);
  }
  for (const id of shuffle(await newestReviewed(db), rand)) {
    // judging a game takes a while, so not the ones known to have nothing new
    const n = asked.get(id) ?? 0;
    const fact = await db.reviewFacts.get(id);
    const sides = fact?.v === REVIEW_FACTS_VERSION ? fact.m?.[method] : undefined;
    const key = `${method}|${id}|${fact?.createdAt}`;
    if (sides && (sides.w.blunders + sides.b.blunders <= n || usedUp.get(key) === n)) continue;
    const [game, review] = await Promise.all([db.games.get(id), db.reviews.get(id)]);
    if (!game || !review) continue;
    let spots: Spot[] = [];
    try {
      spots = spotsIn(game, review, method, seen, rand);
    } catch {
      /* skip a broken review */
    }
    if (spots.length) return spots[Math.floor(rand() * spots.length)];
    usedUp.set(key, n);
  }
  return undefined;
}

// ---- how many were found, and which ones were asked already

const KEY = 'chess-stats:spot';
/** the oldest are forgotten and may come again */
const REMEMBER = 1000;
export interface SpotTally {
  seen: string[];
  right: number;
  total: number;
}
export const NO_TALLY: SpotTally = { seen: [], right: 0, total: 0 };

export function loadTally(): SpotTally {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SpotTally | null;
    return t && Array.isArray(t.seen) ? { ...NO_TALLY, ...t } : NO_TALLY;
  } catch {
    return NO_TALLY;
  }
}
export function saveTally(t: SpotTally | undefined): void {
  try {
    if (t) localStorage.setItem(KEY, JSON.stringify({ ...t, seen: t.seen.slice(-REMEMBER) }));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage full or off: it just isn't kept */
  }
}
export const withSpot = (t: SpotTally, id: string, right: boolean): SpotTally => ({
  seen: [...t.seen, id],
  right: t.right + (right ? 1 : 0),
  total: t.total + 1,
});
