import { thinkBucket, troubleAt } from '../db/clockFacts';
import type { ChessDB, Game } from '../db/schema';
import { parseClocks, parseTimeControl } from './clocks';
import { judgeAllMethods, moveReview, type ReviewGame } from './buildReview';
import { explainReasons } from './explain';
import { REVIEW_METHODS } from './methods';
import type { JudgedMove } from './methods/types';
import { phaseOf } from './phases';
import { COUNTED_REASONS, packWhy, type CountedReason } from './reasonKinds';
import { transactionsEnd } from './scoresFill';
import { REVIEW_FACTS_VERSION, type Phase, type PlyAnalysis, type ReviewMethod, type StoredReview } from './types';
import { moverPct, whiteWinOfPly } from './winProbability';

/**
 * One slim row per reviewed game with what the Insights page reads from a review: per method and side the accuracy,
 * phase accuracy, ACPL and error counts, and (method-independent, on lichess's win% scale) how the evaluation went.
 * Derived from `db.reviews` + `db.games` and local only: never synced or backed up, rebuilt in the background by
 * `fillReviewFacts`. Both sides are kept, so a change of usernames (which side is "you") needs no rebuild.
 */

export { REVIEW_FACTS_VERSION };

/** Win% (mover's view, lichess's scale) from which a position counts as winning: about +4 pawns. */
export const WINNING = 80;

const PHASES: Phase[] = ['opening', 'middlegame', 'endgame'];
type PerPhase<T> = [opening: T, middlegame: T, endgame: T];
export type PerThink = [number, number, number, number];

export interface SideFacts {
  acc: number;
  phaseAcc: PerPhase<number | null>;
  acpl: number;
  inacc: number;
  mistakes: number;
  blunders: number;
  /** Chess.com style only; 0 for the others */
  misses: number;
  /** mistakes, misses and blunders in each phase */
  errByPhase: PerPhase<number>;
  /** this side's moves in each phase */
  movesByPhase: PerPhase<number>;
  /** ply of this side's first mistake, miss or blunder */
  firstError?: number;
  /** moves made in time trouble (`troubleAt` or less on the clock before the move), and the errors among them;
   * undefined without clock comments */
  movesLow?: number;
  errLow?: number;
  /** moves and errors by thinking time (`thinkBucket`), without book moves and recaptures, which are played fast and
   * are rarely wrong; undefined without clock comments */
  movesByThink?: PerThink;
  errByThink?: PerThink;
  /** the named reasons of the errors (`unpackWhy` in reasonKinds.ts), at most one of a kind and role per move; an error
   * without one is in none */
  why: number[];
  /** the opponent's blunders this side could answer, and those it punished (`punishes`) */
  gifts: number;
  punished: number;
}

export interface ThrowFact {
  /** the move (1-based ply) that gave away the most */
  ply: number;
  /** win% it lost, mover's view */
  loss: number;
}

/** This side's endgame move that let the most slip of a win, or of a level position that was lost with it. */
export interface SpoilFact {
  ply: number;
  /** what the position before the move was good for */
  goal: 'win' | 'draw';
}

export interface ReviewFact {
  gameId: string;
  /** the review's `createdAt`: a different one means the review changed and this fact is stale. Indexed. */
  createdAt: string;
  /** REVIEW_FACTS_VERSION it was built with. Indexed. */
  v: number;
  /** undefined if the review's plies don't replay against the moves (nothing else can be read then) */
  m?: Record<ReviewMethod, { w: SideFacts; b: SideFacts }>;
  /** White's win% in the final position */
  endWin?: number;
  /** White's win% after move 10 and 15 (ply 20 and 30), when the game got that far */
  win20?: number;
  win30?: number;
  /** first ply after which White / Black stood winning (WINNING or more for that side) */
  wWinning?: number;
  bWinning?: number;
  /** each side's own move that lost the most win% after that side first stood winning */
  wThrow?: ThrowFact;
  bThrow?: ThrowFact;
  /** the endgames worth playing again (src/play) */
  wSpoil?: SpoilFact;
  bSpoil?: SpoilFact;
}

const ERR = new Set(['mistake', 'miss', 'blunder']);

/** The fact for one review, or a fact without `m` when its plies don't replay. Pure. */
export function buildReviewFact(
  game: ReviewGame,
  review: Pick<StoredReview, 'gameId' | 'createdAt' | 'plies'>,
): ReviewFact {
  const base: ReviewFact = { gameId: review.gameId, createdAt: review.createdAt, v: REVIEW_FACTS_VERSION };
  let judged: ReturnType<typeof judgeAllMethods>;
  try {
    judged = judgeAllMethods(game, review.plies);
  } catch {
    return base;
  }
  const clock = plyClocks(game);
  const m = {} as NonNullable<ReviewFact['m']>;
  // the methods share the lines the reasons are read from, so each move is explained once
  const why = new Map<number, number[]>();
  const whyOf = (mv: JudgedMove) => {
    let codes = why.get(mv.ply);
    if (!codes) why.set(mv.ply, (codes = reasonsOf(mv)));
    return codes;
  };
  for (const method of REVIEW_METHODS) {
    const { judged: moves, summary } = judged.byMethod[method];
    const side = (color: 'w' | 'b'): SideFacts => {
      const f: SideFacts = {
        acc: summary.accuracy[color],
        phaseAcc: PHASES.map((p) => summary.phaseAccuracy[p][color]) as PerPhase<number | null>,
        acpl: summary.acpl[color],
        inacc: 0,
        mistakes: 0,
        blunders: 0,
        misses: 0,
        why: [],
        gifts: 0,
        punished: 0,
        errByPhase: [0, 0, 0],
        movesByPhase: [0, 0, 0],
      };
      if (clock) {
        f.movesLow = 0;
        f.errLow = 0;
        f.movesByThink = [0, 0, 0, 0];
        f.errByThink = [0, 0, 0, 0];
      }
      for (const [i, mv] of moves.entries()) {
        if (mv.color !== color) continue;
        const ph = PHASES.indexOf(phaseOf(mv.ply, summary.phases));
        f.movesByPhase[ph]++;
        if (mv.cls === 'inaccuracy') f.inacc++;
        else if (mv.cls === 'mistake') f.mistakes++;
        else if (mv.cls === 'blunder') f.blunders++;
        else if (mv.cls === 'miss') f.misses++;
        const err = ERR.has(mv.cls) ? 1 : 0;
        if (err) {
          f.errByPhase[ph]++;
          f.firstError ??= mv.ply;
          f.why.push(...whyOf(mv));
        }
        const before = moves[i - 1] as JudgedMove | undefined;
        if (before?.cls === 'blunder') {
          f.gifts++;
          if (punishes(mv, before)) f.punished++;
        }
        if (clock?.low.has(mv.ply)) {
          f.movesLow!++;
          f.errLow! += err;
        }
        const spent = clock?.spent[mv.ply - 1];
        if (spent !== undefined && !mv.isBook && mv.cls !== 'book' && !isRecapture(mv, moves[i - 1])) {
          const k = thinkBucket(spent);
          f.movesByThink![k]++;
          f.errByThink![k] += err;
        }
      }
      return f;
    };
    m[method] = { w: side('w'), b: side('b') };
  }
  const { endgame } = judged.byMethod[REVIEW_METHODS[0]].summary.phases; // the same for every method
  const spoils = endgame === null ? {} : spoilFacts(judged.plies, endgame);
  return { ...base, m, ...evalFacts(judged.plies), ...spoils };
}

/** The reply keeps at least half of what the blunder before it gave away. */
const punishes = (reply: JudgedMove, blunder: JudgedMove) => reply.loss <= blunder.loss / 2;

const counted = (kind: string): kind is CountedReason => (COUNTED_REASONS as readonly string[]).includes(kind);
/** What an error missed and allowed, as `SideFacts.why` holds it. */
function reasonsOf(mv: JudgedMove): number[] {
  try {
    const codes = explainReasons(moveReview(mv, mv)).flatMap(({ kind, role }) =>
      counted(kind) && role !== 'done' ? [packWhy({ ply: mv.ply, kind, role })] : [],
    );
    return [...new Set(codes)];
  } catch {
    // a stored line that can't be played: no reason
    return [];
  }
}

/** Takes back on the square where the other side has just captured. */
const isRecapture = (mv: { san: string; uci: string }, prev?: { san: string; uci: string }) =>
  !!prev && mv.san.includes('x') && prev.san.includes('x') && mv.uci.slice(2, 4) === prev.uci.slice(2, 4);

/**
 * The seconds spent on each ply (index = ply - 1), and the plies played with `troubleAt` or less on the mover's clock
 * before the move; undefined without clocks.
 */
function plyClocks(game: {
  pgn?: string;
  timeControl?: string;
  moves: string[];
}): { low: Set<number>; spent: (number | undefined)[] } | undefined {
  if (!game.pgn || !game.timeControl) return undefined;
  const { base } = parseTimeControl(game.timeControl);
  if (!base) return undefined;
  const data = parseClocks(game.pgn, game.timeControl, game.moves.length);
  if (!data) return undefined;
  const limit = troubleAt(base);
  const low = new Set<number>();
  for (let i = 0; i < data.clocks.length; i++) {
    const before = i >= 2 ? data.clocks[i - 2] : base;
    if (before !== undefined && before <= limit) low.add(i + 1);
  }
  return { low, spent: data.spent };
}

/** The method-independent part: how the evaluation went, from White's win% after each ply. */
export function evalFacts(
  plies: PlyAnalysis[],
): Pick<ReviewFact, 'endWin' | 'win20' | 'win30' | 'wWinning' | 'bWinning' | 'wThrow' | 'bThrow'> {
  const ww = plies.map(whiteWinOfPly);
  const out: ReturnType<typeof evalFacts> = {};
  if (ww.length) out.endWin = Math.round(ww[ww.length - 1] * 10) / 10;
  if (ww.length > 20) out.win20 = Math.round(ww[20] * 10) / 10;
  if (ww.length > 30) out.win30 = Math.round(ww[30] * 10) / 10;
  for (const color of ['w', 'b'] as const) {
    const first = ww.findIndex((w, i) => i > 0 && moverPct(w, color) >= WINNING);
    if (first < 0) continue;
    let worst: ThrowFact | undefined;
    // this side's moves after it first stood winning: ply i is White's move when i is odd
    for (let i = first + 1; i < ww.length; i++) {
      if ((i % 2 === 1 ? 'w' : 'b') !== color) continue;
      const loss = moverPct(ww[i - 1], color) - moverPct(ww[i], color);
      if (loss > 0 && (!worst || loss > worst.loss)) worst = { ply: i, loss: Math.round(loss * 10) / 10 };
    }
    if (color === 'w') {
      out.wWinning = first;
      out.wThrow = worst;
    } else {
      out.bWinning = first;
      out.bThrow = worst;
    }
  }
  return out;
}

/** Win% (mover's view) below which a won endgame has slipped, and the range that counts as level. */
const WIN_GONE = 65;
const LEVEL = [35, 65] as const;

/** Each side's worst endgame move among those that gave a win away, or lost a level position. */
export function spoilFacts(plies: PlyAnalysis[], endgame: number): Pick<ReviewFact, 'wSpoil' | 'bSpoil'> {
  const ww = plies.map(whiteWinOfPly);
  const worst: Partial<Record<'w' | 'b', SpoilFact & { loss: number }>> = {};
  for (let i = endgame + 1; i < ww.length; i++) {
    const color = i % 2 === 1 ? 'w' : 'b';
    const before = moverPct(ww[i - 1], color);
    const after = moverPct(ww[i], color);
    const goal =
      before >= WINNING && after < WIN_GONE
        ? 'win'
        : before >= LEVEL[0] && before <= LEVEL[1] && after <= 100 - WINNING
          ? 'draw'
          : undefined;
    const loss = before - after;
    if (goal && loss > (worst[color]?.loss ?? 0)) worst[color] = { ply: i, goal, loss };
  }
  const slim = (s?: SpoilFact) => s && { ply: s.ply, goal: s.goal };
  return { wSpoil: slim(worst.w), bSpoil: slim(worst.b) };
}

/* ---------------- background fill ---------------- */

/** Facts built per transaction. */
const BATCH = 20;

/**
 * Which reviews need a (new) fact and which facts lost their review, from index keys only: no review or fact is
 * loaded. A fact is stale when its review's `createdAt` differs or it was built by an older REVIEW_FACTS_VERSION
 * (a newer one is left alone: this may be an old tab, still open after an update).
 */
export async function reviewFactsWork(db: ChessDB): Promise<{ build: string[]; orphans: string[] }> {
  const [rIds, rAt, fIds, fAt, current] = await Promise.all([
    db.reviews.orderBy('createdAt').primaryKeys(),
    db.reviews.orderBy('createdAt').keys(),
    db.reviewFacts.orderBy('createdAt').primaryKeys(),
    db.reviewFacts.orderBy('createdAt').keys(),
    db.reviewFacts.where('v').aboveOrEqual(REVIEW_FACTS_VERSION).primaryKeys(),
  ]);
  const ok = new Set(current);
  const have = new Map<string, unknown>();
  fIds.forEach((id, i) => have.set(id, fAt[i]));
  const reviewed = new Set(rIds);
  const build = rIds.filter((id, i) => !ok.has(id) || have.get(id) !== rAt[i]);
  const orphans = fIds.filter((id) => !reviewed.has(id));
  return { build, orphans };
}

/**
 * Builds the facts of every review that has none or a stale one, and deletes facts whose review is gone. A review
 * that changed while its fact was built is left for the next pass. Returns how many facts were written.
 */
export async function fillReviewFacts(db: ChessDB, signal?: AbortSignal): Promise<number> {
  const { build, orphans } = await reviewFactsWork(db);
  if (orphans.length) await db.reviewFacts.bulkDelete(orphans);
  let written = 0;
  for (let i = 0; i < build.length && !signal?.aborted; i += BATCH) {
    const part = build.slice(i, i + BATCH);
    const [reviews, games] = await Promise.all([db.reviews.bulkGet(part), db.games.bulkGet(part)]);
    await transactionsEnd();
    const facts: ReviewFact[] = [];
    reviews.forEach((r, j) => {
      const g: Game | undefined = games[j];
      // no game yet (a sync can store a review first): built on a pass after it arrives
      if (r && g) facts.push(buildReviewFact(g, r));
    });
    await db.transaction('rw', db.reviews, db.reviewFacts, async () => {
      const now = await db.reviews.bulkGet(facts.map((f) => f.gameId));
      const same = facts.filter((f, j) => now[j]?.createdAt === f.createdAt);
      await db.reviewFacts.bulkPut(same);
      written += same.length;
    });
  }
  return written;
}
