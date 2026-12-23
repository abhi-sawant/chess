import type { Shape } from '../db/schema';
import { ENGINES, type EngineId } from '../engine/engines';
import type { ClockData } from './clocks';
import { pvToSan } from './lines';
import { METHOD_INFO, type ReviewMethod } from './methods';
import { ROOT, type MoveTree, type TreeNode } from './tree';
import { CLS_LABEL, ERROR_CLS, type Cls, type GameReview, type Score, type StoredReview } from './types';

export const NAG: Partial<Record<Cls, string>> = {
  brilliant: '$3',
  great: '$1',
  inaccuracy: '$6',
  mistake: '$2',
  miss: '$2',
  blunder: '$4',
};
export const GLYPH: Partial<Record<Cls, string>> = {
  brilliant: '!!',
  great: '!',
  inaccuracy: '?!',
  mistake: '?',
  miss: '?',
  blunder: '??',
};

export function pgnEval(s: Score): string {
  if (s.mate !== undefined) return `#${s.mate}`;
  return ((s.cp ?? 0) / 100).toFixed(2);
}

function pgnClock(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0').replace(/\.0$/, '')}`;
}

const escape = (s: string) => s.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();

/** Header lines: a name and a quoted value, which may hold brackets and escaped quotes. */
const HEADER = /^\s*\[\w+\s+"(?:[^"\\]|\\.)*"\s*\]\s*$/gm;

const BRUSH = { green: 'G', red: 'R', blue: 'B', yellow: 'Y' } as const;

/** Drawings as lichess and ChessBase write them: circles as `[%csl Ge4]`, arrows as `[%cal Ge2e4]`. */
function pgnShapes(shapes: Shape[] | undefined): string[] {
  const of = (list: Shape[]) => list.map((s) => BRUSH[s.brush] + s.from + (s.to ?? '')).join(',');
  const circles = shapes?.filter((s) => !s.to) ?? [];
  const arrows = shapes?.filter((s) => s.to) ?? [];
  return [circles.length ? `[%csl ${of(circles)}]` : '', arrows.length ? `[%cal ${of(arrows)}]` : ''].filter(Boolean);
}

/** Who annotated the file: the app with the engine and the method that judged the moves. */
export const annotatorOf = (r: Pick<StoredReview, 'engine' | 'depth'>, method: ReviewMethod) =>
  `Chess Stats (${ENGINES[r.engine as EngineId]?.label ?? r.engine}, depth ${r.depth}, ${METHOD_INFO[method].label} method)`;

export interface ExportInput {
  pgn: string;
  tree: MoveTree;
  review: GameReview | null;
  clocks: ClockData | null;
  annotator?: string;
  /** the user's drawings, by tree node */
  shapes?: Record<string, Shape[]>;
}

/** PGN with NAGs, [%eval]/[%clk] comments, engine best lines for errors, and the user's variations and drawings. */
export function exportPgn({ pgn, tree, review, clocks, annotator, shapes }: ExportInput): string {
  const headers = (pgn.match(HEADER) ?? []).map((h) => h.trim()).filter((h) => !/^\[Annotator /.test(h));
  if (annotator) headers.push(`[Annotator "${annotator.replace(/"/g, '')}"]`);
  const result = /\[Result "([^"]+)"\]/.exec(pgn)?.[1] ?? '*';

  const num = (n: TreeNode, force: boolean) => {
    const white = n.ply % 2 === 1;
    const moveNo = Math.ceil(n.ply / 2);
    return white ? `${moveNo}. ` : force ? `${moveNo}... ` : '';
  };

  const moveText = (n: TreeNode, force: boolean): string => {
    const parts = [num(n, force) + n.san];
    const comment: string[] = [];
    if (n.game && review) {
      const m = review.moves[n.ply - 1];
      if (m) {
        if (NAG[m.cls]) parts.push(NAG[m.cls]!);
        // the mating move leaves nothing to evaluate
        if (!m.san.endsWith('#')) comment.push(`[%eval ${pgnEval(m.scoreAfter)}]`);
      }
    }
    if (n.game && clocks?.clocks[n.ply - 1] !== undefined)
      comment.push(`[%clk ${pgnClock(clocks.clocks[n.ply - 1]!)}]`);
    comment.push(...pgnShapes(shapes?.[n.id]));
    if (n.game && review) {
      const m = review.moves[n.ply - 1];
      if (m && ERROR_CLS.has(m.cls)) comment.push(`${CLS_LABEL[m.cls]}.${m.bestSan ? ` ${m.bestSan} was best.` : ''}`);
    }
    if (n.comment) comment.push(escape(n.comment));
    if (comment.length) parts.push(`{ ${comment.join(' ')} }`);
    return parts.join(' ');
  };

  const engineVariation = (n: TreeNode): string | null => {
    if (!n.game || !review) return null;
    const m = review.moves[n.ply - 1];
    if (!m || !ERROR_CLS.has(m.cls) || !m.bestPv.length) return null;
    // skip if the user already explored this exact move as a variation
    const siblings = tree.nodes[n.parent!].children.map((k) => tree.nodes[k].uci);
    if (siblings.includes(m.bestPv[0])) return null;
    const line = pvToSan(m.fenBefore, m.bestPv);
    if (!line.length) return null;
    const txt = line
      .map((x, i) => (x.color === 'w' ? `${x.moveNo}. ` : i === 0 ? `${x.moveNo}... ` : '') + x.san)
      .join(' ');
    return `(${txt} { [%eval ${pgnEval(m.bestScore ?? {})}] Engine line })`;
  };

  const line = (parentId: string, force: boolean): string[] => {
    const out: string[] = [];
    let p = tree.nodes[parentId];
    let f = force;
    while (p.children.length) {
      const [mainId, ...alts] = p.children;
      const main = tree.nodes[mainId];
      out.push(moveText(main, f));
      f = false;
      const vars: string[] = [];
      const eng = engineVariation(main);
      if (eng) vars.push(eng);
      for (const a of alts) vars.push(`(${[moveText(tree.nodes[a], true), ...line(a, false)].join(' ')})`);
      if (vars.length) {
        out.push(...vars);
        f = true;
      }
      p = main;
    }
    return out;
  };

  const first = [...pgnShapes(shapes?.[ROOT]), escape(tree.nodes[ROOT].comment ?? '')].filter(Boolean).join(' ');
  const body = [...(first ? [`{ ${first} }`] : []), ...line(ROOT, true), result].join(' ');
  return `${headers.join('\n')}\n\n${wrap(body)}\n`;
}

function wrap(s: string, width = 80): string {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (cur && cur.length + w.length + 1 > width) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines.join('\n');
}
