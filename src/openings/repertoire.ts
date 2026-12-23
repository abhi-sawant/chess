import { Chess } from 'chess.js';
import type { RepertoireMove } from '../db/schema';
import { epdOf } from './courses';
import { pitfallsAt, sharesAt, type OpeningData } from './pitfalls';

/**
 * The user's repertoire: one move per position (by EPD, so a transposition finds it too) for White and one for Black.
 * Everything else is worked out from those rows: the lines to practise, the popular replies without an answer, and
 * where the user's own games leave it. A move whose position is no longer reached (an earlier move was changed or
 * removed) stays stored and counts again when the line comes back.
 */

export type Side = 'white' | 'black';
/** One side's moves by position (EPD). */
export type Chosen = ReadonlyMap<string, RepertoireMove>;

export const repId = (side: Side, epd: string) => `${side}|${epd}`;
export const chosenBy = (rows: readonly RepertoireMove[], side: Side): Chosen =>
  new Map(rows.filter((r) => r.side === side).map((r) => [r.epd, r]));

const START = epdOf(new Chess().fen());
/** Half-moves: how deep a repertoire is followed, and how deep the user's games are read for one. */
export const MAX_PLIES = 40;
export const GAME_PLIES = 24;

const mover = (epd: string): Side => (epd.split(' ')[1] === 'w' ? 'white' : 'black');

interface Step {
  san: string;
  uci: string;
  epd: string;
  /** checkmate or a draw: there is no next move */
  over: boolean;
}
/** Positions are asked for again and again while the repertoire is edited, and reading a SAN move is slow. */
const steps = new Map<string, Step | null>();
const MAX_STEPS = 50_000;

/** The position after `san`, or null when it can't be played there. */
export function after(epd: string, san: string): Step | null {
  const key = `${epd}|${san}`;
  let s = steps.get(key);
  if (s === undefined) {
    try {
      const c = new Chess(`${epd} 0 1`);
      const m = c.move(san);
      s = { san: m.san, uci: m.from + m.to + (m.promotion ?? ''), epd: epdOf(c.fen()), over: c.isGameOver() };
    } catch {
      s = null;
    }
    if (steps.size >= MAX_STEPS) steps.clear();
    steps.set(key, s);
  }
  return s;
}

/** The position before each move of a line, then the one after the last; shorter when a move can't be played. */
export function epdsOf(sans: readonly string[]): string[] {
  const out = [START];
  for (const san of sans) {
    const s = after(out[out.length - 1], san);
    if (!s) break;
    out.push(s.epd);
  }
  return out;
}

// ----- editing

export interface LineChange {
  /** the line's moves for this side that the repertoire doesn't have, all of them */
  rows: RepertoireMove[];
  /** those of them that take the place of another move */
  replaced: RepertoireMove[];
}

/** What adding the line `sans` changes: every move of `side` on it is needed, or its last one is never reached. */
export function lineChange(side: Side, chosen: Chosen, sans: readonly string[], now: Date): LineChange {
  const out: LineChange = { rows: [], replaced: [] };
  epdsOf(sans).forEach((epd, i) => {
    if (i >= sans.length || mover(epd) !== side) return;
    const old = chosen.get(epd);
    if (old?.san === sans[i]) return;
    if (old) out.replaced.push(old);
    out.rows.push({
      id: repId(side, epd),
      side,
      epd,
      san: sans[i],
      path: sans.slice(0, i),
      updatedAt: now.toISOString(),
    });
  });
  return out;
}

/** The first move of a line that the repertoire plays another way. A position without a chosen move is no conflict. */
export function conflictOf(chosen: Chosen, side: Side, sans: readonly string[]): { ply: number; san: string } | null {
  const epds = epdsOf(sans);
  for (let i = 0; i < Math.min(sans.length, epds.length); i++) {
    const own = mover(epds[i]) === side ? chosen.get(epds[i]) : undefined;
    if (own && own.san !== sans[i]) return { ply: i, san: own.san };
  }
  return null;
}

export type BarState = {
  /** the position is the user's to move in, and what they chose there */
  turn: boolean;
  next?: string;
  /** what adding the line changes */
  change: (now: Date) => RepertoireMove[];
} & (
  | { kind: 'none' | 'add' }
  | { kind: 'conflict'; other: { ply: number; san: string } }
  | { kind: 'in'; last: { epd: string; san: string; ply: number } }
);

/** How the moves on a board stand to the repertoire, up to the last one of `side`. Null where it doesn't reach. */
export function barState(side: Side, chosen: Chosen, sans: readonly string[]): BarState | null {
  const epds = epdsOf(sans);
  if (sans.length > MAX_PLIES || epds.length <= sans.length) return null;
  const turn = mover(epds[sans.length]) === side;
  const own = turn ? sans.length - 2 : sans.length - 1;
  const line = sans.slice(0, Math.max(0, own + 1));
  const next = turn ? chosen.get(epds[sans.length])?.san : undefined;
  const base = { turn, next, change: (now: Date) => lineChange(side, chosen, line, now).rows };
  if (own < 0) return { ...base, kind: 'none' };
  const other = conflictOf(chosen, side, line);
  if (other) return { ...base, kind: 'conflict', other };
  if (lineChange(side, chosen, line, new Date(0)).rows.length) return { ...base, kind: 'add' };
  return { ...base, kind: 'in', last: { epd: epds[own], san: sans[own], ply: own } };
}

// ----- the user's games: their first moves as one string each ("e4 e5 Nf3 ")

/** Games standing at one position: `lines[i]` goes on at character `at[i]`. */
interface Games {
  lines: readonly string[];
  at: readonly number[];
}
const NO_GAMES: Games = { lines: [], at: [] };

function nextMoves(g: Games): Map<string, { lines: string[]; at: number[] }> {
  const out = new Map<string, { lines: string[]; at: number[] }>();
  g.lines.forEach((line, i) => {
    const end = line.indexOf(' ', g.at[i]);
    if (end < 0) return;
    const san = line.slice(g.at[i], end);
    let next = out.get(san);
    if (!next) out.set(san, (next = { lines: [], at: [] }));
    next.lines.push(line);
    next.at.push(end + 1);
  });
  return out;
}

export const openingMoves = (moves: readonly string[]) =>
  moves.length ? `${moves.slice(0, GAME_PLIES).join(' ')} ` : '';

// ----- walking it

interface Place {
  epd: string;
  path: string[];
  /** share of club players' games that get here when the user plays the repertoire (0 to 1; 0 where it isn't known) */
  reach: number;
  games: Games;
  /** the place it was first reached from */
  from?: Place;
  /** a line goes on from here */
  goesOn?: boolean;
  over: boolean;
}

/** One half-move further: places reached by several move orders are joined, the first one gives the path. */
class Level {
  readonly places = new Map<string, Place>();
  /** Returns false when the position was there already. */
  add(from: Place, step: Step, reach: number, games: Games): boolean {
    const old = this.places.get(step.epd);
    if (old) {
      old.reach += reach;
      old.games = { lines: [...old.games.lines, ...games.lines], at: [...old.games.at, ...games.at] };
      return false;
    }
    const path = [...from.path, step.san];
    this.places.set(step.epd, { epd: step.epd, path, reach, games, from, over: step.over });
    return true;
  }
  /** the likely ones first, so that the most usual move order gives the path */
  sorted = () => [...this.places.values()].sort((a, b) => b.reach - a.reach || b.games.at.length - a.games.at.length);
}

const start = (games: readonly string[]): Place => ({
  epd: START,
  path: [],
  reach: 1,
  games: { lines: games, at: games.map(() => 0) },
  over: false,
});

/** A reply is worth an answer when this many club games of the repertoire get to it. */
const MIN_REACH = 0.02;
/** ... or when the user has met it this often: three times, and in one of a hundred games. */
const MIN_MET = 3;
const MIN_MET_SHARE = 0.01;

/** Share of club games for every reply known at a position, the common mistakes too. */
function shares(data: OpeningData, epd: string): Map<string, number> {
  const out = sharesAt(data, epd);
  for (const p of pitfallsAt(data, epd)) if (!out.has(p.san)) out.set(p.san, p.share);
  return out;
}

export interface Gap {
  /** the moves up to the reply without an answer */
  path: string[];
  reach: number;
  /** how many of the user's games got here */
  met: number;
  /** the move club players choose most, if one is known that isn't a common mistake */
  suggest?: { san: string; share: number };
}

export interface Departure {
  path: string[];
  /** the repertoire's move */
  san: string;
  /** games that reached the position and went on */
  games: number;
  /** what was played instead, the most often first */
  others: { san: string; games: number }[];
}

export interface Report {
  /** moves of the repertoire that are reached */
  moves: number;
  /** every line, from the first move to the user's last one, the most common first: what is practised */
  lines: string[][];
  /** popular replies the repertoire answers; the others are the gaps */
  answered: number;
  /** the most frequent first */
  gaps: Gap[];
  departures: Departure[];
}

/** In %: below this a move is no more than what is left in the data. */
const MIN_SUGGEST = 5;
/** The move club players choose most at a position, common mistakes left out. */
function popular(data: OpeningData, epd: string): Gap['suggest'] {
  const bad = new Set(pitfallsAt(data, epd).map((p) => p.san));
  const [best] = [...sharesAt(data, epd)].filter(([san]) => !bad.has(san)).sort((a, b) => b[1] - a[1]);
  return best && best[1] >= MIN_SUGGEST ? { san: best[0], share: best[1] } : undefined;
}

/** Follows the repertoire from the first move. `games`: the user's games with this side (`openingMoves`). */
export function repertoireReport(side: Side, chosen: Chosen, data: OpeningData, games: readonly string[] = []): Report {
  const out: Report = { moves: 0, lines: [], answered: 0, gaps: [], departures: [] };
  const metOften = Math.max(MIN_MET, games.length * MIN_MET_SHARE);
  // a reply can be rare: the ones the user has prepared for are known by the paths of the moves
  const prepared = new Map<string, Set<string>>();
  for (const row of chosen.values()) {
    const epds = epdsOf(row.path);
    row.path.forEach((san, i) => {
      if (i >= epds.length - 1 || mover(epds[i]) === side) return;
      const list = prepared.get(epds[i]);
      if (list) list.add(san);
      else prepared.set(epds[i], new Set([san]));
    });
  }

  const seen = new Set<string>();
  /** places after a move of the user's: each ends a line, unless one goes on from it */
  const ends: Pick<Place, 'path' | 'reach' | 'goesOn'>[] = [];
  let level: Place[] = [start(games)];
  for (let ply = 0; ply < MAX_PLIES && level.length; ply++) {
    const next = new Level();
    for (const p of level) {
      if (seen.has(p.epd)) continue;
      seen.add(p.epd);
      if (p.over) continue;
      const played = nextMoves(p.games);
      if (mover(p.epd) === side) {
        const met = p.games.at.length;
        const often = p.path.length > 0 && (p.reach >= MIN_REACH || met >= metOften);
        const row = chosen.get(p.epd);
        const step = row && after(p.epd, row.san);
        if (!step) {
          if (often) out.gaps.push({ path: p.path, reach: p.reach, met, suggest: popular(data, p.epd) });
          continue;
        }
        if (p.from) p.from.goesOn = true;
        out.moves++;
        if (often) out.answered++;
        const others = [...played].filter(([san]) => san !== step.san).map(([san, g]) => ({ san, games: g.at.length }));
        if (others.length)
          out.departures.push({
            path: p.path,
            san: step.san,
            games: [...played.values()].reduce((n, g) => n + g.at.length, 0),
            others: others.sort((a, b) => b.games - a.games),
          });
        // two of the user's moves that lead to one position: the line of the second ends there, the first goes on
        if (!next.add(p, step, p.reach, played.get(step.san) ?? NO_GAMES) || seen.has(step.epd))
          ends.push({ path: [...p.path, step.san], reach: p.reach });
      } else {
        ends.push(p);
        const share = shares(data, p.epd);
        for (const san of new Set([...share.keys(), ...played.keys(), ...(prepared.get(p.epd) ?? [])])) {
          const reach = (p.reach * (share.get(san) ?? 0)) / 100;
          const g = played.get(san) ?? NO_GAMES;
          if (reach < MIN_REACH / 4 && !g.at.length && !prepared.get(p.epd)?.has(san)) continue;
          const step = after(p.epd, san);
          if (step) next.add(p, step, reach, g);
        }
      }
    }
    level = next.sorted();
  }
  out.lines = ends
    .filter((p) => !p.goesOn && p.path.length)
    .sort((a, b) => b.reach - a.reach)
    .map((p) => p.path);
  const total = Math.max(1, games.length);
  const weight = (g: Gap) => Math.max(g.reach, g.met / total);
  out.gaps.sort((a, b) => weight(b) - weight(a));
  out.departures.sort((a, b) => b.others[0].games - a.others[0].games || a.path.length - b.path.length);
  return out;
}

// ----- from the user's games

/** A move joins from the games when it was played this often, and a reply is followed when it was met this often ... */
const MIN_PLAYED = 3;
/** ... or, in a big library, in this share of the games. */
const MIN_PLAYED_SHARE = 0.002;

/**
 * The moves the user plays most, for the positions without one: at each position the most played move that isn't a common
 * mistake, then on from every reply met a few times. What was chosen before stays and is followed.
 */
export function movesFromGames(
  side: Side,
  chosen: Chosen,
  data: OpeningData,
  games: readonly string[],
  now: Date,
): RepertoireMove[] {
  const out: RepertoireMove[] = [];
  const often = Math.max(MIN_PLAYED, games.length * MIN_PLAYED_SHARE);
  const seen = new Set<string>();
  let level: Place[] = [start(games)];
  for (let ply = 0; ply < GAME_PLIES && level.length; ply++) {
    const next = new Level();
    for (const p of level) {
      if (seen.has(p.epd)) continue;
      seen.add(p.epd);
      const played = [...nextMoves(p.games)].sort((a, b) => b[1].at.length - a[1].at.length);
      if (mover(p.epd) !== side) {
        for (const [san, g] of played) {
          const step = g.at.length >= often ? after(p.epd, san) : null;
          if (step) next.add(p, step, 0, g);
        }
        continue;
      }
      const bad = new Set(pitfallsAt(data, p.epd).map((x) => x.san));
      const own = chosen.get(p.epd)?.san;
      const san = own ?? played.find(([s, g]) => g.at.length >= often && !bad.has(s))?.[0];
      const step = san === undefined ? null : after(p.epd, san);
      if (!step) continue;
      if (own === undefined)
        out.push({
          id: repId(side, p.epd),
          side,
          epd: p.epd,
          san: step.san,
          path: p.path,
          updatedAt: now.toISOString(),
        });
      const g = played.find(([s]) => s === step.san)?.[1];
      if (g) next.add(p, step, 0, g);
    }
    level = next.sorted();
  }
  return out;
}

// ----- practice

/** Which line to practise next: the one that has been due longest, then one that is new. `last` comes only when no other does. */
export function nextLine<T extends { sans: readonly string[]; due?: string }>(
  lines: readonly T[],
  now: Date,
  last?: string,
): T | undefined {
  const at = now.toISOString();
  const other = lines.filter((l) => l.sans.join(' ') !== last);
  const due = other.filter((l) => l.due !== undefined && l.due <= at).sort((a, b) => a.due!.localeCompare(b.due!));
  return due[0] ?? other.find((l) => l.due === undefined);
}
