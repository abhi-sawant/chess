import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from '@/lib/utils';
import type { HourCell } from '../stats/insights';
import { fmtPct, games_ } from './format';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hour = (h: number) => `${String(h).padStart(2, '0')}:00`;

/**
 * Games per weekday and hour, in the browser's time zone. The shade is how many games were played (where you play). The
 * square under the mouse, touched last or reached with the arrow keys is described below the grid: one square rarely
 * holds enough games for its score to mean much on its own.
 */
export function WeekHeatmap({ grid }: { grid: HourCell[][] }) {
  const [at, setAt] = useState<{ d: number; h: number }>();
  const max = Math.max(1, ...grid.flat().map((c) => c.games));
  const cell = at && grid[at.d][at.h];

  const point = (e: PointerEvent) => {
    // a finger keeps its first element as the target while it moves, so look up what is under it
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-cell]');
    if (el) setAt({ d: Math.floor(Number(el.dataset.cell) / 24), h: Number(el.dataset.cell) % 24 });
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!step) return;
    e.preventDefault();
    const { d, h } = at ?? { d: 0, h: -step[1] };
    setAt({ d: (d + (at ? step[0] : 0) + 7) % 7, h: (h + step[1] + 24) % 24 });
  };
  return (
    <div>
      <div
        className="grid touch-pan-y grid-cols-[2.25rem_repeat(24,minmax(0,1fr))] rounded-md text-xs text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25"
        role="group"
        aria-label="Games played by weekday and hour. Use the arrow keys to read a square."
        tabIndex={0}
        onKeyDown={key}
        onPointerDown={point}
        onPointerMove={point}
      >
        {grid.map((row, d) => (
          <div key={d} className="contents">
            <span className="self-center">{DAYS[d]}</span>
            {row.map((c, h) => (
              // the gap belongs to the square, so there is nothing between two of them to miss
              <span key={h} data-cell={d * 24 + h} className="p-px">
                <span
                  className={cn(
                    'block h-5 rounded-xs bg-muted',
                    at?.d === d && at.h === h && 'outline-2 outline-foreground',
                  )}
                  style={
                    c.games
                      ? {
                          background: `color-mix(in srgb, var(--accent) ${Math.round(15 + (c.games / max) * 85)}%, var(--sunken))`,
                        }
                      : undefined
                  }
                />
              </span>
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
      <p className="mt-2 text-sm tabular-nums" aria-live="polite">
        {at && cell ? (
          <>
            <b>
              {DAYS[at.d]} {hour(at.h)}
            </b>{' '}
            <span className="text-muted-foreground">
              {cell.games
                ? `${games_(cell.games)} · score ${fmtPct(cell.pct)} · ${cell.wins} won, ${cell.draws} drawn, ${cell.losses} lost`
                : 'no games'}
            </span>
          </>
        ) : (
          <span className="text-muted-foreground">Point at or tap a square for its score.</span>
        )}
      </p>
    </div>
  );
}
