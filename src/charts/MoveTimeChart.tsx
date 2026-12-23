import * as d3 from 'd3';
import { useEffect, useEffectEvent } from 'react';
import { formatSpent } from '../review/clocks';
import { CLS_STYLE } from '../review/clsStyle';
import type { MoveReview } from '../review/types';
import { thinkTotals, timeMark } from './moveTimes';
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

const mark = (sec: number) => (sec < 60 ? `${sec} s` : sec < 3600 ? `${sec / 60} min` : `${sec / 3600} h`);

/** One side's average and longest think; the longest is a button that goes to the move. */
function Totals({ side, spent, onSelect }: Pick<Props, 'spent' | 'onSelect'> & { side: 'w' | 'b' }) {
  const t = thinkTotals(spent, side);
  if (!t) return null;
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <i
        className="size-2.5 shrink-0 rounded-xs border border-draw"
        style={{ background: side === 'w' ? '#c9c7c0' : '#5b5a56' }}
      />
      <span>
        {side === 'w' ? 'White' : 'Black'}: average {formatSpent(t.average)}, longest{' '}
        <button
          className="cursor-pointer border-0 bg-transparent p-0 text-xs text-primary hover:underline"
          onClick={() => onSelect(t.ply)}
        >
          {formatSpent(t.longest)} on move {Math.ceil(t.ply / 2)}
        </button>
      </span>
    </p>
  );
}

/** Lichess-style move times: white's bars up, black's down; bar colour follows the move's classification. */
export default function MoveTimeChart({ spent, sans, moves, current, onSelect }: Props) {
  const [ref, w] = useWidth<HTMLDivElement>();
  // the page passes a new function on every step, which is no reason to draw again
  const pick = useEffectEvent(onSelect);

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

    const svg = d3
      .select(el)
      .append('svg')
      .attr('width', w)
      .attr('height', H)
      .attr('role', 'img')
      .attr(
        'aria-label',
        'Time spent on each move, White above and Black below. The move card says it for the move shown.',
      );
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

    // how long a bar is, at one round time for both sides
    const at = timeMark(max);
    if (at !== undefined) {
      for (const dir of [-1, 1]) {
        g.append('line')
          .attr('x1', 0)
          .attr('x2', iw)
          .attr('y1', ih / 2 + dir * y(at))
          .attr('y2', ih / 2 + dir * y(at))
          .attr('stroke', 'var(--line)')
          .attr('stroke-dasharray', '3 3');
      }
    }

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
        .attr('data-ply', i + 1)
        .attr('stroke-width', 2);
    });

    // placed by the effect below
    g.append('line')
      .attr('class', 'cursor')
      .attr('y1', 0)
      .attr('y2', ih)
      .attr('stroke', 'var(--accent)')
      .attr('opacity', 0.5);

    if (at !== undefined) {
      g.append('text')
        .attr('x', iw - 4)
        .attr('y', ih / 2 - y(at) - 3)
        .attr('text-anchor', 'end')
        .text(mark(at))
        .style('fill', 'var(--muted)')
        .style('font-size', '10px')
        // readable over the bars
        .style('paint-order', 'stroke')
        .style('stroke', 'var(--panel)')
        .style('stroke-width', '3px');
    }

    const plyAt = (mx: number) => Math.max(1, Math.min(n, Math.floor(x.invert(mx)) + 1));
    g.append('rect')
      .attr('width', iw)
      .attr('height', ih)
      .attr('fill', 'transparent')
      .style('cursor', 'pointer')
      .on('click', (ev: MouseEvent) => pick(plyAt(d3.pointer(ev)[0])))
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
  }, [ref, w, spent, sans, moves]);

  // stepping through the moves only moves the cursor; the bars are not drawn again
  useEffect(() => {
    const svg = d3.select(ref.current).select('svg');
    svg.selectAll('[data-ply]').attr('stroke', 'none');
    svg.select(`[data-ply="${current}"]`).attr('stroke', 'var(--accent)');
    const cx = ((current - 0.5) / Math.max(1, spent.length)) * (w - M.l - M.r);
    svg
      .select('.cursor')
      .attr('x1', cx)
      .attr('x2', cx)
      .attr('stroke-width', current > 0 ? 1 : 0);
  }, [ref, w, spent, sans, moves, current]);

  return (
    <div className="grid gap-1">
      <Totals side="w" spent={spent} onSelect={onSelect} />
      <div ref={ref} className="chart" style={{ minHeight: H }} />
      <Totals side="b" spent={spent} onSelect={onSelect} />
    </div>
  );
}
