import * as d3 from 'd3';
import { useEffect } from 'react';
import { formatSpent } from '../review/clocks';
import { CLS_STYLE } from '../review/clsStyle';
import type { MoveReview } from '../review/types';
import { hideTip, showTip, useWidth } from './useWidth';

interface Props {
  /** seconds spent per ply (index = ply - 1) */
  spent: (number | undefined)[];
  sans: string[];
  moves?: MoveReview[];
  current: number;
  onSelect: (ply: number) => void;
}

const H = 120;
const M = { t: 6, r: 6, b: 6, l: 6 };

/** Lichess-style move times: white's bars up, black's down; bar colour follows the move's classification. */
export default function MoveTimeChart({ spent, sans, moves, current, onSelect }: Props) {
  const [ref, w] = useWidth<HTMLDivElement>();

  useEffect(() => {
    const el = ref.current;
    if (!el || w === 0 || spent.length === 0) return;
    d3.select(el).select('svg').remove();
    const iw = w - M.l - M.r;
    const ih = H - M.t - M.b;
    const n = spent.length;
    const x = d3.scaleLinear([0, n], [0, iw]);
    const max = Math.max(1, d3.max(spent, (d) => d ?? 0) ?? 1);
    // sqrt so a few long thinks don't flatten everything else
    const y = d3.scaleSqrt([0, max], [0, ih / 2 - 2]);
    const bw = Math.max(1, iw / n - 1);

    const svg = d3.select(el).append('svg').attr('width', w).attr('height', H);
    const g = svg.append('g').attr('transform', `translate(${M.l},${M.t})`);
    g.append('rect')
      .attr('width', iw)
      .attr('height', ih)
      .attr('fill', 'transparent')
      .attr('stroke', 'var(--line)')
      .attr('rx', 4);
    g.append('line')
      .attr('x1', 0)
      .attr('x2', iw)
      .attr('y1', ih / 2)
      .attr('y2', ih / 2)
      .attr('stroke', '#888');

    spent.forEach((s, i) => {
      if (s === undefined) return;
      const whiteMove = i % 2 === 0;
      const h = y(s);
      const cls = moves?.[i]?.cls;
      const color =
        cls && ['inaccuracy', 'mistake', 'miss', 'blunder', 'brilliant', 'great'].includes(cls)
          ? CLS_STYLE[cls].color
          : whiteMove
            ? '#c9c7c0'
            : '#5b5a56';
      g.append('rect')
        .attr('x', x(i))
        .attr('width', bw)
        .attr('y', whiteMove ? ih / 2 - h : ih / 2)
        .attr('height', Math.max(1, h))
        .attr('fill', color)
        .attr('stroke', i + 1 === current ? 'var(--accent)' : 'none')
        .attr('stroke-width', 2);
    });

    g.append('line')
      .attr('x1', x(current - 0.5))
      .attr('x2', x(current - 0.5))
      .attr('y1', 0)
      .attr('y2', ih)
      .attr('stroke', 'var(--accent)')
      .attr('stroke-width', current > 0 ? 1 : 0)
      .attr('opacity', 0.5);

    const plyAt = (mx: number) => Math.max(1, Math.min(n, Math.floor(x.invert(mx)) + 1));
    g.append('rect')
      .attr('width', iw)
      .attr('height', ih)
      .attr('fill', 'transparent')
      .style('cursor', 'pointer')
      .on('click', (ev: MouseEvent) => onSelect(plyAt(d3.pointer(ev)[0])))
      .on('mousemove', (ev: MouseEvent) => {
        const [mx, my] = d3.pointer(ev);
        const p = plyAt(mx);
        const s = spent[p - 1];
        showTip(el, mx + M.l, my + M.t, [
          `${Math.ceil(p / 2)}${p % 2 ? '.' : '...'} ${sans[p - 1] ?? ''}`,
          s === undefined ? 'No clock data' : `Time spent ${formatSpent(s)}`,
        ]);
      })
      .on('mouseleave', () => hideTip(el));
  }, [ref, w, spent, sans, moves, current, onSelect]);

  return <div ref={ref} className="chart" style={{ minHeight: H }} />;
}
