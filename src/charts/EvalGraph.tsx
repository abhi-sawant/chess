import * as d3 from 'd3';
import { useEffect, useEffectEvent } from 'react';
import { phaseLabels } from './phaseLabels';
import { CLS_STYLE } from '../review/clsStyle';
import type { MoveReview } from '../review/types';
import { hideTip, showTip, useWidth } from './useWidth';

interface Props {
  whiteWin: number[]; // per ply, index 0 = start
  moves: MoveReview[];
  current: number;
  onSelect: (ply: number) => void;
  /** first ply of middlegame / endgame, drawn as separators */
  phases?: { middlegame: number | null; endgame: number | null };
}

const H = 110;
const M = { t: 6, r: 6, b: 6, l: 6 };
/** the strip above the graph with the names of the phases */
const STRIP = 14;
const MARKED = new Set(['brilliant', 'great', 'mistake', 'miss', 'blunder']);

export default function EvalGraph({ whiteWin, moves, current, onSelect, phases }: Props) {
  const [ref, w] = useWidth<HTMLDivElement>();
  // the page passes a new function on every step, which is no reason to draw again
  const pick = useEffectEvent(onSelect);

  useEffect(() => {
    const el = ref.current;
    if (!el || w === 0 || whiteWin.length < 2) return;
    d3.select(el).select('svg').remove();
    const started = (p: number | null | undefined) => (p === null || p === undefined ? undefined : p);
    const middle = started(phases?.middlegame);
    const end = started(phases?.endgame);
    const strip = middle === undefined && end === undefined ? 0 : STRIP;
    const iw = w - M.l - M.r;
    const ih = H - M.t - M.b;
    const x = d3.scaleLinear([0, whiteWin.length - 1], [0, iw]);
    const y = d3.scaleLinear([0, 100], [ih, 0]);

    const svg = d3
      .select(el)
      .append('svg')
      .attr('width', w)
      .attr('height', H + strip)
      .attr('role', 'img')
      .attr('aria-label', 'Winning chances through the game. The move list has the score of each move.');
    const g = svg.append('g').attr('transform', `translate(${M.l},${M.t + strip})`);

    g.append('rect').attr('width', iw).attr('height', ih).attr('fill', '#2b2b2b').attr('rx', 4);
    g.append('path')
      .datum(whiteWin)
      .attr('fill', '#f4f4f4')
      .attr(
        'd',
        d3
          .area<number>()
          .x((_, i) => x(i))
          .y0(ih)
          .y1((d) => y(d))
          .curve(d3.curveMonotoneX),
      );
    g.append('line')
      .attr('x1', 0)
      .attr('x2', iw)
      .attr('y1', y(50))
      .attr('y2', y(50))
      .attr('stroke', '#888')
      .attr('stroke-dasharray', '3 3');

    for (const p of [middle, end]) {
      if (p === undefined) continue;
      g.append('line')
        .attr('x1', x(p))
        .attr('x2', x(p))
        .attr('y1', -strip)
        .attr('y2', ih)
        .attr('stroke', '#d49a2a')
        .attr('stroke-dasharray', '2 3')
        .attr('stroke-width', 1.5);
    }
    const at = (p: number | undefined) => (p === undefined ? undefined : x(p));
    for (const l of phaseLabels(at(middle), at(end), iw)) {
      g.append('text')
        .attr('x', l.x)
        .attr('text-anchor', l.anchor)
        .attr('y', -5)
        .text(l.text)
        .style('fill', 'var(--warn-text)')
        .style('font-size', '10px');
    }

    for (const m of moves) {
      if (!MARKED.has(m.cls)) continue;
      g.append('circle')
        .attr('cx', x(m.ply))
        .attr('cy', y(whiteWin[m.ply]))
        .attr('r', 3.5)
        .attr('fill', CLS_STYLE[m.cls].color)
        .attr('stroke', '#fff')
        .attr('stroke-width', 1)
        .style('cursor', 'pointer')
        .on('click', () => pick(m.ply));
    }

    // placed by the effect below
    g.append('line')
      .attr('class', 'cursor')
      .attr('y1', 0)
      .attr('y2', ih)
      .attr('stroke', 'var(--accent)')
      .attr('stroke-width', 2);

    g.append('rect')
      .attr('width', iw)
      .attr('height', ih)
      .attr('fill', 'transparent')
      .style('cursor', 'pointer')
      .on('click', (ev: MouseEvent) => {
        const [mx] = d3.pointer(ev);
        pick(Math.max(0, Math.min(whiteWin.length - 1, Math.round(x.invert(mx)))));
      })
      .on('mousemove', (ev: MouseEvent) => {
        const [mx, my] = d3.pointer(ev);
        const p = Math.max(0, Math.min(whiteWin.length - 1, Math.round(x.invert(mx))));
        const mv = moves[p - 1];
        showTip(el, mx + M.l, my + M.t + strip, [
          p === 0 ? 'Start position' : `${Math.ceil(p / 2)}${p % 2 ? '.' : '...'} ${mv?.san ?? ''}`,
          `White win chance ${whiteWin[p].toFixed(0)}%`,
        ]);
      })
      .on('mouseleave', () => hideTip(el));
  }, [ref, w, whiteWin, moves, phases]);

  // stepping through the moves only moves the cursor; the rest of the graph is not drawn again
  useEffect(() => {
    const cx = (current / Math.max(1, whiteWin.length - 1)) * (w - M.l - M.r);
    d3.select(ref.current).select('svg .cursor').attr('x1', cx).attr('x2', cx);
  }, [ref, w, whiteWin, moves, current, phases]);

  return <div ref={ref} className="chart" style={{ minHeight: H }} />;
}
