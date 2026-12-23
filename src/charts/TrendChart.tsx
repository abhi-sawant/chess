import { useEffect } from 'react';
import * as d3 from 'd3';
import { ChartTable } from './ChartTable';
import { dataMonthTicks, monthName } from './ticks';
import { bindTip, hideTip, showTip, useWidth } from './useWidth';

export interface TrendLine {
  key: string;
  label: string;
  /** dates as YYYY-MM-DD */
  data: { date: string; value: number }[];
  color: string;
  /** a thinner, dashed line (a reference, such as your opponents) */
  dashed?: boolean;
}

const AXIS_LINE = 'color-mix(in srgb, var(--muted) 22%, transparent)';

/**
 * A few lines of monthly values on one axis (accuracy by month, ...), each month as its first day. `format` writes a
 * value in the tooltip. Lines and the tooltip only; the legend is the caller's.
 */
export function TrendChart({
  lines,
  label,
  height = 220,
  format = (v) => String(v),
}: {
  lines: TrendLine[];
  /** what is plotted, for screen readers */
  label: string;
  height?: number;
  format?: (v: number) => string;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  useEffect(() => {
    const el = ref.current;
    const ls = lines.filter((l) => l.data.length);
    d3.select(el).select('svg').remove();
    if (!el || !w || !ls.length) return;
    const parse = d3.utcParse('%Y-%m-%d');
    const all = ls.map((l) => ({ ...l, rows: l.data.map((r) => ({ d: parse(r.date)!, v: r.value })) }));
    const flat = all.flatMap((l) => l.rows);
    const h = height;
    const m = { t: 12, r: 28, b: 28, l: 40 };
    const svg = d3.select(el).append('svg').attr('width', w).attr('height', h).attr('aria-hidden', 'true');
    const [d0, d1] = d3.extent(flat, (r) => r.d) as [Date, Date];
    const x = d3
      .scaleUtc()
      .domain(+d0 === +d1 ? [d3.utcMonth.offset(d0, -1), d3.utcMonth.offset(d1, 1)] : [d0, d1])
      .range([m.l, w - m.r]);
    const [v0, v1] = d3.extent(flat, (r) => r.v) as [number, number];
    const pad = Math.max(2, (v1 - v0) * 0.15);
    const y = d3
      .scaleLinear()
      .domain([v0 - pad, v1 + pad])
      .nice()
      .range([h - m.b, m.t]);
    const ticks = dataMonthTicks(
      [...new Set(flat.map((r) => +r.d))].map((t) => new Date(t)),
      x,
    );
    svg
      .append('g')
      .attr('transform', `translate(0,${h - m.b})`)
      .call(
        d3
          .axisBottom(x)
          .tickValues(ticks.values)
          .tickFormat(ticks.format as never)
          .tickSizeOuter(0),
      )
      .call((a) => {
        a.select('.domain').style('stroke', 'var(--line)');
        a.selectAll('.tick line').remove();
      });
    svg
      .append('g')
      .attr('transform', `translate(${m.l},0)`)
      .call(
        d3
          .axisLeft(y)
          .ticks(4)
          .tickSize(-(w - m.l - m.r)),
      )
      .call((a) => {
        a.select('.domain').remove();
        a.selectAll('line').style('stroke', AXIS_LINE).style('stroke-dasharray', '3 4');
      });
    for (const l of all) {
      svg
        .append('path')
        .datum(l.rows)
        .attr('fill', 'none')
        .attr('stroke', l.color)
        .attr('stroke-width', l.dashed ? 1.75 : 2.25)
        .attr('stroke-dasharray', l.dashed ? '5 4' : null)
        .attr('stroke-linejoin', 'round')
        .attr(
          'd',
          d3
            .line<{ d: Date; v: number }>()
            .curve(d3.curveMonotoneX)
            .x((r) => x(r.d))
            .y((r) => y(r.v)),
        );
      if (l.rows.length < 12)
        svg
          .selectAll(null)
          .data(l.rows)
          .join('circle')
          .attr('cx', (r) => x(r.d))
          .attr('cy', (r) => y(r.v))
          .attr('r', 2.5)
          .style('fill', l.color);
    }
    const dots = all.map((l) =>
      svg
        .append('circle')
        .attr('r', 4.5)
        .style('fill', 'var(--panel)')
        .style('stroke', l.color)
        .attr('stroke-width', 2.25)
        .attr('display', 'none'),
    );
    const bis = d3.bisector((r: { d: Date }) => r.d);
    const target = svg
      .append('rect')
      .attr('x', m.l)
      .attr('y', m.t)
      .attr('width', w - m.l - m.r)
      .attr('height', h - m.t - m.b)
      .attr('fill', 'transparent');
    return bindTip(
      el,
      target,
      (ev) => {
        const [px] = d3.pointer(ev);
        const at = x.invert(px);
        const hits = all.map((l) => l.rows[bis.center(l.rows, at)]);
        const nearest = hits.reduce((a, r) => (Math.abs(+r.d - +at) < Math.abs(+a.d - +at) ? r : a));
        hits.forEach((r, i) =>
          dots[i]
            .attr('display', +r.d === +nearest.d ? null : 'none')
            .attr('cx', x(r.d))
            .attr('cy', y(r.v)),
        );
        showTip(el, x(nearest.d), y(nearest.v), [
          ticks.format(nearest.d),
          ...all.flatMap((l, i) => (+hits[i].d === +nearest.d ? [`${l.label} ${format(hits[i].v)}`] : [])),
        ]);
      },
      () => {
        dots.forEach((d) => d.attr('display', 'none'));
        hideTip(el);
      },
    );
  }, [lines, w, ref, height, format]);
  const months = [...new Set(lines.flatMap((l) => l.data.map((r) => r.date)))].sort();
  return (
    <>
      <div className="chart" ref={ref} />
      <ChartTable
        caption={label}
        head={['Month', ...lines.map((l) => l.label)]}
        rows={months.map((m) => [
          monthName(m.slice(0, 7)),
          ...lines.map((l) => {
            const v = l.data.find((r) => r.date === m)?.value;
            return v === undefined ? 'no games' : format(v);
          }),
        ])}
      />
    </>
  );
}

/** The key under a TrendChart. */
export function TrendKey({ lines }: { lines: Pick<TrendLine, 'key' | 'label' | 'color' | 'dashed'>[] }) {
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {lines.map((l) => (
        <span key={l.key} className="inline-flex items-center gap-1.5">
          <i
            className="h-0.5 w-4"
            style={{
              background: l.dashed
                ? `repeating-linear-gradient(90deg, ${l.color} 0 4px, transparent 4px 7px)`
                : l.color,
            }}
          />
          {l.label}
        </span>
      ))}
    </p>
  );
}
