import { useEffect, useEffectEvent } from 'react';
import * as d3 from 'd3';
import { dateTicks, monthBarTicks, monthName } from './ticks';
import { bindTip, hideTip, showTip, useWidth } from './useWidth';
import type { MonthRow, RatingPoint } from '../stats';
import { ChartTable } from './ChartTable';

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
  /** The same days smoothed: drawn over the ratings, which then step back. */
  smooth?: RatingPoint[];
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
    const svg = d3.select(el).append('svg').attr('width', w).attr('height', h).attr('aria-hidden', 'true');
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
    const path = d3
      .line<{ d: Date; v: number }>()
      .curve(curve)
      .x((r) => x(r.d))
      .y((r) => y(r.v));
    all.forEach((l) => {
      svg
        .append('path')
        .datum(l.rows)
        .attr('fill', 'none')
        .attr('stroke', colour(l))
        .attr('stroke-width', l.smooth ? 1.25 : 2.25)
        .attr('stroke-opacity', l.smooth ? 0.5 : null)
        .attr('stroke-dasharray', l.dash ?? null)
        .attr('stroke-linejoin', 'round')
        .attr('d', path);
      if (l.smooth)
        svg
          .append('path')
          .datum(l.smooth.map((r) => ({ d: parse(r.date)!, v: r.rating })))
          .attr('fill', 'none')
          .attr('stroke', colour(l))
          .attr('stroke-width', 2.5)
          .attr('stroke-dasharray', l.dash ?? null)
          .attr('stroke-linejoin', 'round')
          .attr('d', path);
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
            : [
                fd(nearest.d),
                `${label} rating ${nearest.v}`,
                ...(all[0].smooth ? [`Smoothed ${all[0].smooth[all[0].rows.indexOf(nearest)].rating}`] : []),
              ],
        );
      },
      () => {
        dots.forEach((d) => d.attr('display', 'none'));
        hideTip(el);
      },
    );
  }, [data, lines, w, label, ref, hero, height]);
  return (
    <>
      <div className="chart" ref={ref} />
      {(lines ?? (data ? [{ key: 'one', label, data }] : [])).map((l) => (
        <ChartTable
          key={l.key}
          caption={`${l.label} rating at the end of each month`}
          head={['Month', 'Rating']}
          rows={[...new Map(l.data.map((r) => [r.date.slice(0, 7), r.rating]))].map(([m, r]) => [monthName(m), r])}
        />
      ))}
    </>
  );
}

/** Games per month. `onPick` opens a month's games: a click, a second tap once a finger has shown its numbers, or Enter. */
export function MonthChart({ data, onPick }: { data: MonthRow[]; onPick?: (month: string) => void }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const pick = useEffectEvent((month: string) => onPick?.(month));
  const canPick = !!onPick;
  useEffect(() => {
    const el = ref.current;
    if (!el || !w || !data.length) return;
    const h = 240;
    const m = { t: 10, r: 8, b: 28, l: 40 };
    d3.select(el).select('svg').remove();
    const svg = d3.select(el).append('svg').attr('width', w).attr('height', h).attr('aria-hidden', 'true');
    // a few months only: bars of at most 64px, not one block across the card
    const room = w - m.l - m.r;
    const x = d3
      .scaleBand()
      .domain(data.map((r) => r.month))
      .range([m.l, w - m.r])
      .padding(Math.max(0.15, (room - 64 * data.length) / (room + 64)));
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
    // the month a finger or the arrow keys have shown the numbers of
    let shown = '';
    if (canPick) {
      bars
        .style('cursor', (r) => (r.games ? 'pointer' : null))
        .on('click', (ev: PointerEvent, r) => {
          const again = shown === r.month;
          shown = r.month;
          if (r.games && (ev.pointerType === 'mouse' || again)) pick(r.month);
        });
    }
    const tip = (r: MonthRow, px: number, py: number) =>
      showTip(el, px, py, [
        `${monthName(r.month)}: ${r.games} game${r.games === 1 ? '' : 's'}`,
        `${r.wins} won · ${r.draws} drawn · ${r.losses} lost`,
      ]);
    const hide = () => {
      shown = '';
      hideTip(el);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const i = data.findIndex((r) => r.month === shown);
      const last = data.length - 1;
      const to = {
        ArrowLeft: i < 0 ? last : Math.max(0, i - 1),
        ArrowRight: Math.min(last, i + 1),
        Home: 0,
        End: last,
      }[ev.key];
      if (to !== undefined) {
        const r = data[to];
        shown = r.month;
        el.setAttribute('aria-valuenow', String(to));
        el.setAttribute('aria-valuetext', `${monthName(r.month)}, ${r.games} game${r.games === 1 ? '' : 's'}`);
        tip(r, x(r.month)! + x.bandwidth() / 2, y(r.games));
      } else if (ev.key === 'Enter' && data[i]?.games) pick(shown);
      else return;
      ev.preventDefault();
    };
    if (canPick) {
      el.addEventListener('keydown', onKey);
      el.addEventListener('blur', hide);
    }
    const unbind = bindTip(
      el,
      bars,
      (ev, r) => {
        const [px, py] = d3.pointer(ev, el);
        tip(r, px, py);
      },
      hide,
    );
    return () => {
      unbind();
      el.removeEventListener('keydown', onKey);
      el.removeEventListener('blur', hide);
    };
  }, [data, w, ref, canPick]);
  return (
    <>
      <div
        className="chart rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        ref={ref}
        {...(canPick && {
          tabIndex: 0,
          role: 'slider',
          'aria-label': 'Month: arrow keys to choose, Enter to see its games',
          'aria-valuemin': 0,
          'aria-valuemax': data.length - 1,
          'aria-valuenow': data.length - 1,
        })}
      />
      <ChartTable
        caption="Games per month"
        head={['Month', 'Won', 'Drawn', 'Lost']}
        rows={data.filter((r) => r.games).map((r) => [monthName(r.month), r.wins, r.draws, r.losses])}
      />
    </>
  );
}
