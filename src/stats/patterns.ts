import type { GameFact } from '../db/gameFacts';
import type { ReviewFact, SideFacts } from '../review/reviewFacts';
import { COUNTED_REASONS, REASON, ROLES, unpackWhy, type CountedReason, type Role } from '../review/reasonKinds';
import type { ReviewMethod } from '../review/types';
import type { MyReview } from './reviewInsights';

/** What kind of mistakes you make, from the reasons of your reviewed errors (`SideFacts.why`). */

export interface PatternRow {
  kind: CountedReason;
  role: Role;
  /** your mistakes, misses and blunders with this reason, and the games they were made in */
  errors: number;
  games: number;
  /** the newest one */
  last: { gameId: string; ply: number };
}

export interface Patterns {
  /** reviews with their reasons worked out: facts of an older version have none yet */
  games: number;
  /** your mistakes, misses and blunders in them, and how many have no named reason */
  errors: number;
  unnamed: number;
  /** most frequent first; a mistake can be in both */
  missed: PatternRow[];
  allowed: PatternRow[];
}

const errorsOf = (s: SideFacts) => s.mistakes + s.misses + s.blunders;
/** Facts written by an older version are read until they are replaced. */
const ready = (r: MyReview) => (r.me.why as number[] | undefined) !== undefined;

export function mistakePatterns(rs: MyReview[]): Patterns {
  const rows = new Map<string, PatternRow & { date: string }>();
  const out: Patterns = { games: 0, errors: 0, unnamed: 0, missed: [], allowed: [] };
  for (const { me, game } of rs.filter(ready)) {
    out.games++;
    out.errors += errorsOf(me);
    const whys = me.why.map(unpackWhy);
    out.unnamed += errorsOf(me) - new Set(whys.map((w) => w.ply)).size;
    const here = new Set<string>();
    for (const { kind, role, ply } of whys) {
      const key = `${role}-${kind}`;
      let row = rows.get(key);
      const last = { gameId: game.id, ply };
      if (!row) rows.set(key, (row = { kind, role, errors: 0, games: 0, last, date: game.playedAt }));
      row.errors++;
      if (!here.has(key)) row.games++;
      here.add(key);
      if (game.playedAt > row.date) Object.assign(row, { last, date: game.playedAt });
    }
  }
  const list = [...rows.values()].map(({ date: _d, ...row }) => row).sort((a, b) => b.errors - a.errors);
  return { ...out, missed: list.filter((r) => r.role === 'missed'), allowed: list.filter((r) => r.role === 'allowed') };
}

export interface Punishing {
  /** your opponents' blunders that you could answer, and those you punished */
  gifts: number;
  punished: number;
  pct?: number;
}
/** How often you punished your opponents' blunders, and they yours. */
export function punishing(rs: MyReview[]): { me: Punishing; opp: Punishing } {
  const of = (side: 'me' | 'opp'): Punishing => {
    const all = rs.filter(ready).map((r) => r[side]);
    const gifts = all.reduce((n, s) => n + s.gifts, 0);
    const punished = all.reduce((n, s) => n + s.punished, 0);
    return { gifts, punished, pct: gifts ? Math.round((punished / gifts) * 100) : undefined };
  };
  return { me: of('me'), opp: of('opp') };
}

/* ---------------- as a filter of the Games page ---------------- */

const METHODS = ['lichess', 'chesscom', 'custom'] as const satisfies ReviewMethod[];

/** `missed-fork.lichess`: a mistake with that reason, by that review method. `unpunished.lichess`: a blunder let go. */
export const patternFilter = (p: Pick<PatternRow, 'role' | 'kind'> | 'unpunished', method: ReviewMethod) =>
  `${p === 'unpunished' ? p : `${p.role}-${p.kind}`}.${method}`;

interface Pattern {
  method: ReviewMethod;
  label: string;
  test: (me: SideFacts) => boolean;
}
export function readPattern(text: string): Pattern | undefined {
  const [what, name] = text.split('.');
  const method = METHODS.find((m) => m === name);
  if (!method) return undefined;
  if (what === 'unpunished') return { method, label: 'Blunder not punished', test: (s) => s.punished < s.gifts };
  const role = ROLES.find((r) => what.startsWith(`${r}-`));
  const kind = role && COUNTED_REASONS.find((k) => what === `${role}-${k}`);
  if (!kind) return undefined;
  return {
    method,
    label: `${role === 'missed' ? 'You missed' : 'You allowed'}: ${REASON[kind].label.toLowerCase()}`,
    test: (s) => s.why?.some((n) => unpackWhy(n).kind === kind && unpackWhy(n).role === role) ?? false,
  };
}

export function hasPattern({ method, test }: Pattern, game: GameFact, fact: ReviewFact | undefined): boolean {
  const side = game.myColor && fact?.m?.[method]?.[game.myColor === 'white' ? 'w' : 'b'];
  return !!side && test(side);
}
