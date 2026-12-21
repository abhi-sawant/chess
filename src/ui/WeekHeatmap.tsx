import { fmtPct, games_ } from './format';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Games per weekday and hour, in the browser's time zone. The shade is how many games were played (where you play),
 * the tooltip gives the score: one cell rarely holds enough games for its score to mean much on its own.
 */
export function WeekHeatmap({ grid }: { grid: { games: number; pct: number }[][] }) {
  const max = Math.max(1, ...grid.flat().map((c) => c.games));
  return (
    <div
      className="grid grid-cols-[2.25rem_repeat(24,minmax(0,1fr))] gap-0.5 text-xs text-muted-foreground"
      role="img"
      aria-label="Heatmap of games played by weekday and hour"
    >
      {grid.map((row, d) => (
        <div key={d} className="contents">
          <span className="self-center">{DAYS[d]}</span>
          {row.map((c, h) => (
            <span
              key={h}
              className="h-5 rounded-xs bg-muted max-sm:h-3.5"
              style={
                c.games
                  ? {
                      background: `color-mix(in srgb, var(--accent) ${Math.round(15 + (c.games / max) * 85)}%, var(--sunken))`,
                    }
                  : undefined
              }
              title={`${DAYS[d]} ${String(h).padStart(2, '0')}:00 · ${games_(c.games)}${c.games ? ` · score ${fmtPct(c.pct)}` : ''}`}
            />
          ))}
        </div>
      ))}
      <span />
      {Array.from({ length: 24 }, (_, h) => (
        <span key={h} className="text-center">
          {h % 6 === 0 ? h : ''}
        </span>
      ))}
    </div>
  );
}
