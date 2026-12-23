import { useEffect } from 'react';
import * as d3 from 'd3';
import { dateTicks, monthBarTicks, monthName } from './ticks';
import { bindTip, hideTip, showTip, useWidth } from './useWidth';
import type { MonthRow, RatingPoint, SplitRow } from '../stats';

const AXIS_LINE = 'color-mix(in srgb, var(--muted) 22%, transparent)';
const grid = (a: d3.Selection<SVGGElement, unknown, null, undefined>, color = AXIS_LINE) => {
  a.select('.domain').remove();
  a.selectAll('line').style('stroke', color).style('stroke-dasharray', '3 4');
};
const bottomAxis = (a: d3.Selection<SVGGElement, unknown, null, undefined>) => {
  a.select('.domain').style('stroke', 'var(--line)');
  a.selectAll('.tick line').remove();
};
let gradId = 0;

export interface RatingLine {
  key: string;
  label: string;
  data: RatingPoint[];
  /** Stroke colour; defaults to the chart's ink. */
  color?: string;
  /** SVG dash pattern, to tell apart two accounts on one site, which share its colour. */
  dash?: string;
}

/**
 * hero: drawn in white for the filled green rating card. Pass `lines` for one line per site; `data` is the
 * single-series shorthand. Several lines get end labels instead of an area fill, so sites stay tellable apart
 * without relying on colour alone.
 */
export function RatingChart({
  data,
  lines,
  label,
  hero,
  height = 260,
}: {
  data?: RatingPoint[];
  lines?: RatingLine[];
  label: string;
  hero?: boolean;
  height?: number;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  useEffect(() => {
    const el = ref.current;
    const ls = (lines ?? (data ? [{ key: 'one', label, data }] : [])).filter((l) => l.data.length);
    if (!el || !w || !ls.length) return;
    const multi = ls.length > 1;
    const parse = d3.utcParse('%Y-%m-%d');
    const all = ls.map((l) => ({ ...l, rows: l.data.map((r) => ({ d: parse(r.date)!, v: r.rating })) }));
    const flat = all.flatMap((l) => l.rows);
    const h = height;
    // room on the right for half of a last date label
    const m = { t: 12, r: 26, b: 28, l: 46 };
    const ink = hero ? 'var(--hero-fg)' : 'var(--accent)';
    d3.select(el).select('svg').remove();
    const svg = d3
      .select(el)
      .append('svg')
      .attr('width', w)
      .attr('height', h)
      .attr('role', 'img')
      .attr(
        'aria-label',
        all.map((l) => `${l.label} rating by day, from ${l.rows[0].v} to ${l.rows[l.rows.length - 1].v}`).join('. '),
      );
    const [d0, d1] = d3.extent(flat, (r) => r.d) as [Date, Date];
    const x = d3
      .scaleUtc()
      .domain([d0, d1])
      .range([m.l, w - m.r]);
    const ticks = dateTicks(d0, d1, w - m.l - m.r);
    const y = d3
      .scaleLinear()
      .domain([d3.min(flat, (r) => r.v)! - 30, d3.max(flat, (r) => r.v)! + 30])
      .nice()
      .range([h - m.b, m.t]);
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
      .call(
        hero
          ? (a) => {
              a.select('.domain').remove();
              a.selectAll('.tick line').remove();
            }
          : (bottomAxis as never),
      );
    svg
      .append('g')
      .attr('transform', `translate(${m.l},0)`)
      .call(
        d3
          .axisLeft(y)
          .ticks(4)
          .tickSize(-(w - m.l - m.r))
          .tickFormat(d3.format(',')),
      )
      .call((a) => grid(a, hero ? 'var(--hero-line)' : AXIS_LINE));
    const curve = d3.curveMonotoneX;
    if (!multi) {
      const gid = `rg${++gradId}`;
      const grad = svg
        .append('defs')
        .append('linearGradient')
        .attr('id', gid)
        .attr('x1', 0)
        .attr('x2', 0)
        .attr('y1', 0)
        .attr('y2', 1);
      grad
        .append('stop')
        .attr('offset', 0)
        .style('stop-color', ink)
        .style('stop-opacity', hero ? 0.22 : 0.18);
      grad.append('stop').attr('offset', 1).style('stop-color', ink).style('stop-opacity', 0);
      svg
        .append('path')
        .datum(all[0].rows)
        .attr('fill', `url(#${gid})`)
        .attr(
          'd',
          d3
            .area<{ d: Date; v: number }>()
            .curve(curve)
            .x((r) => x(r.d))
            .y0(h - m.b)
            .y1((r) => y(r.v)),
        );
    }
    const colour = (l: { color?: string }) => l.color ?? ink;
    all.forEach((l) => {
      svg
        .append('path')
        .datum(l.rows)
        .attr('fill', 'none')
        .attr('stroke', colour(l))
        .attr('stroke-width', 2.25)
        .attr('stroke-dasharray', l.dash ?? null)
        .attr('stroke-linejoin', 'round')
        .attr(
          'd',
          d3
            .line<{ d: Date; v: number }>()
            .curve(curve)
            .x((r) => x(r.d))
            .y((r) => y(r.v)),
        );
      const last = l.rows[l.rows.length - 1];
      svg.append('circle').attr('cx', x(last.d)).attr('cy', y(last.v)).attr('r', 4.5).style('fill', colour(l));
    });
    const dots = all.map((l) =>
      svg
        .append('circle')
        .attr('r', 5)
        .style('fill', hero ? 'var(--hero)' : 'var(--panel)')
        .style('stroke', colour(l))
        .attr('stroke-width', 2.5)
        .attr('display', 'none'),
    );
    const bis = d3.bisector((r: { d: Date }) => r.d);
    const fd = d3.utcFormat('%-d %b %Y');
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
        // each line reports its own nearest day, so the readout never blends two sites
        const hits = all.map((l) => l.rows[bis.center(l.rows, at)]);
        const nearest = hits.reduce((a, r) => (Math.abs(+r.d - +at) < Math.abs(+a.d - +at) ? r : a));
        hits.forEach((r, i) => dots[i].attr('display', null).attr('cx', x(r.d)).attr('cy', y(r.v)));
        showTip(
          el,
          x(nearest.d),
          y(nearest.v),
          multi
            ? [
                fd(nearest.d),
                ...all.map(
                  (l, i) => `${l.label} ${hits[i].v}${+hits[i].d === +nearest.d ? '' : ` · ${fd(hits[i].d)}`}`,
                ),
              ]
            : [fd(nearest.d), `${label} rating ${nearest.v}`],
        );
      },
      () => {
        dots.forEach((d) => d.attr('display', 'none'));
        hideTip(el);
      },
    );
  }, [data, lines, w, label, ref, hero, height]);
  return <div className="chart" ref={ref} />;
}

export function MonthChart({ data }: { data: MonthRow[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  useEffect(() => {
    const el = ref.current;
    if (!el || !w || !data.length) return;
    const h = 240;
    const m = { t: 10, r: 8, b: 28, l: 40 };
    d3.select(el).select('svg').remove();
    const svg = d3
      .select(el)
      .append('svg')
      .attr('width', w)
      .attr('height', h)
      .attr('role', 'img')
      .attr('aria-label', 'Stacked bar chart of wins, draws and losses per month');
    const x = d3
      .scaleBand()
      .domain(data.map((r) => r.month))
      .range([m.l, w - m.r])
      .padding(0.15);
    const y = d3
      .scaleLinear()
      .domain([0, d3.max(data, (r) => r.games)!])
      .nice()
      .range([h - m.b, m.t]);
    const labels = new Map(
      monthBarTicks(
        data.map((r) => r.month),
        x.step(),
      ).map((t) => [t.month, t.label]),
    );
    svg
      .append('g')
      .attr('transform', `translate(0,${h - m.b})`)
      .call(
        d3
          .axisBottom(x)
          .tickValues([...labels.keys()])
          .tickFormat((k) => labels.get(k) ?? '')
          .tickSizeOuter(0),
      )
      .call(bottomAxis as never);
    svg
      .append('g')
      .attr('transform', `translate(${m.l},0)`)
      .call(
        d3
          .axisLeft(y)
          .tickValues(y.ticks(4).filter(Number.isInteger))
          .tickFormat(d3.format(',d'))
          .tickSize(-(w - m.l - m.r)),
      )
      .call(grid as never);
    const parts = [
      ['wins', 'var(--ok)'],
      ['draws', 'var(--draw)'],
      ['losses', 'var(--bad)'],
    ] as const;
    const gr = svg
      .append('g')
      .selectAll('g')
      .data(data)
      .join('g')
      .attr('transform', (r) => `translate(${x(r.month)},0)`);
    parts.forEach(([k, c]) => {
      gr.append('rect')
        .attr('width', x.bandwidth())
        .attr('fill', c)
        .attr('y', (r) => {
          let b = 0;
          for (const p of parts) {
            if (p[0] === k) break;
            b += r[p[0]];
          }
          return y(b + r[k]);
        })
        .attr('height', (r) => Math.max(0, y(0) - y(r[k]) - (k === 'wins' ? 0 : 1)));
    });
    const bars = gr
      .append('rect')
      .attr('width', x.bandwidth())
      .attr('y', m.t)
      .attr('height', h - m.t - m.b)
      .attr('fill', 'transparent');
    return bindTip(
      el,
      bars,
      (ev, r) => {
        const [px, py] = d3.pointer(ev, el);
        showTip(el, px, py, [
          `${monthName(r.month)}: ${r.games} game${r.games === 1 ? '' : 's'}`,
          `${r.wins} won · ${r.draws} drawn · ${r.losses} lost`,
        ]);
      },
      () => hideTip(el),
    );
  }, [data, w, ref]);
  return <div className="chart" ref={ref} />;
}

export function SplitChart({ data }: { data: SplitRow[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  useEffect(() => {
    const el = ref.current;
    if (!el || !w || !data.length) return;
    const rh = 34;
    const h = data.length * rh + 8;
    d3.select(el).select('svg').remove();
    const svg = d3
      .select(el)
      .append('svg')
      .attr('width', w)
      .attr('height', h)
      .attr('role', 'img')
      .attr('aria-label', 'Bar chart of win rate by colour and opponent strength');
    const labs = svg
      .selectAll('text.l')
      .data(data)
      .join('text')
      .attr('class', 'l')
      .attr('y', (_, i) => i * rh + rh / 2 + 4)
      .text((r) => r.label);
    let lw = 0;
    labs.each(function () {
      lw = Math.max(lw, (this as SVGTextElement).getComputedTextLength());
    });
    const l = Math.ceil(lw) + 10;
    const x = d3
      .scaleLinear()
      .domain([0, 100])
      .range([l, Math.max(l + 20, w - 100)]);
    svg
      .selectAll('rect')
      .data(data)
      .join('rect')
      .attr('x', l)
      .attr('y', (_, i) => i * rh + 6)
      .attr('height', rh - 14)
      .attr('width', (r) => x(r.winPct) - l)
      .attr('rx', 4)
      .style('fill', (r) =>
        r.group === 'color' ? 'var(--accent)' : 'color-mix(in srgb, var(--accent) 45%, var(--sunken))',
      );
    svg
      .selectAll('text.v')
      .data(data)
      .join('text')
      .attr('class', 'v')
      .attr('x', (r) => x(r.winPct) + 6)
      .attr('y', (_, i) => i * rh + rh / 2 + 4)
      .text((r) => (r.games ? `${d3.format('.1f')(r.winPct)}% · ${d3.format(',')(r.games)}` : 'no games'));
    svg
      .append('line')
      .attr('x1', x(50))
      .attr('x2', x(50))
      .attr('y1', 0)
      .attr('y2', h)
      .attr('stroke', 'var(--muted)')
      .attr('stroke-dasharray', '3 3');
  }, [data, w, ref]);
  return <div className="chart" ref={ref} />;
}
