import { ChartTable } from '../../charts/ChartTable';
import { useWidth } from '../../charts/useWidth';

const M = { t: 14, r: 16, b: 26, l: 46 };

/** The puzzle rating after every rated puzzle, while there is only one day to show. `ratings[0]` is the start. */
export default function RatingSteps({ ratings, height = 220 }: { ratings: number[]; height?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const lo = Math.min(...ratings) - 20;
  const hi = Math.max(...ratings) + 20;
  const x = (i: number) => M.l + (i / Math.max(1, ratings.length - 1)) * (w - M.l - M.r);
  const y = (r: number) => M.t + ((hi - r) / (hi - lo)) * (height - M.t - M.b);
  const last = ratings.length - 1;
  return (
    <>
      <div className="chart" ref={ref}>
        {w > 0 && (
          <svg width={w} height={height} aria-hidden="true" className="text-xs">
            {[lo + 20, hi - 20].map((r) => (
              <g key={r}>
                <line x1={M.l} x2={w - M.r} y1={y(r)} y2={y(r)} className="stroke-border" />
                <text x={M.l - 8} y={y(r)} dy="0.32em" textAnchor="end" className="fill-muted-foreground">
                  {r.toLocaleString()}
                </text>
              </g>
            ))}
            <polyline
              points={ratings.map((r, i) => `${x(i)},${y(r)}`).join(' ')}
              className="fill-none stroke-primary"
              strokeWidth={2.25}
              strokeLinejoin="round"
            />
            {ratings.map((r, i) => (
              <circle
                key={i}
                cx={x(i)}
                cy={y(r)}
                r={ratings.length > 40 && i !== last ? 0 : 4}
                className="fill-primary"
              >
                <title>{i ? `Puzzle ${i}: ${r}` : `Start: ${r}`}</title>
              </circle>
            ))}
            <text x={M.l} y={height - 6} className="fill-muted-foreground">
              Start
            </text>
            <text x={w - M.r} y={height - 6} textAnchor="end" className="fill-muted-foreground">
              Puzzle {last}
            </text>
          </svg>
        )}
      </div>
      <ChartTable
        caption="Puzzle rating after each puzzle"
        head={['Puzzle', 'Rating']}
        rows={ratings.map((r, i) => [i ? String(i) : 'Start', r])}
      />
    </>
  );
}
