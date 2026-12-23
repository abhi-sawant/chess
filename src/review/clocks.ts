export interface ClockData {
  /** remaining seconds after each ply (index = ply - 1) */
  clocks: (number | undefined)[];
  /** seconds spent on each ply, increment included (index = ply - 1) */
  spent: (number | undefined)[];
  base?: number;
  increment: number;
}

/** "600", "180+2", "1/86400" (daily) → base and increment in seconds */
export function parseTimeControl(tc: string): { base?: number; increment: number } {
  const m = /^(\d+)(?:\+(\d+))?$/.exec(tc.trim());
  if (!m) return { increment: 0 };
  return { base: Number(m[1]), increment: m[2] ? Number(m[2]) : 0 };
}

/** Clock comments in move order. Returns null when the PGN has none. */
export function parseClocks(pgn: string, timeControl: string, plies: number): ClockData | null {
  const body = pgn.replace(/^\s*\[[^\]]*\]\s*$/gm, '');
  const re = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/g;
  const found: number[] = [];
  for (let m = re.exec(body); m; m = re.exec(body)) {
    found.push(Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));
  }
  if (found.length === 0) return null;
  const { base, increment } = parseTimeControl(timeControl);
  const clocks = Array.from({ length: plies }, (_, i) => found[i]);
  const spent = clocks.map((c, i) => {
    if (c === undefined) return undefined;
    const prev = i >= 2 ? clocks[i - 2] : base;
    if (prev === undefined) return undefined;
    return Math.max(0, prev - c + increment);
  });
  return { clocks, spent, base, increment };
}

/** 9:57, 1:02:03, 0:04.2 (tenths under 10 s) */
export function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const ss = s < 10 ? r.toFixed(1).padStart(4, '0') : String(Math.floor(r)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** "Played in 2 s with 4:10 left." Undefined when the game has no clock for the move. */
export function clockLine(spent: number | undefined, left: number | undefined): string | undefined {
  const parts: string[] = [];
  if (spent !== undefined) {
    const s = Math.round(spent);
    const took =
      spent < 1
        ? `${spent.toFixed(1)} s`
        : s < 60
          ? `${s} s`
          : s < 3600
            ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`
            : formatClock(s);
    parts.push(`in ${took}`);
  }
  if (left !== undefined) parts.push(`with ${formatClock(left)} left`);
  return parts.length ? `Played ${parts.join(' ')}.` : undefined;
}

/** "3+2", "10+0", "0.5+0"; daily games as "1 day" per move. The control as written when it is something else. */
export function formatTimeControl(tc: string): string {
  const { base, increment } = parseTimeControl(tc);
  if (base !== undefined) return `${Number((base / 60).toFixed(2))}+${increment}`;
  const days = /^1\/(\d+)$/.exec(tc.trim());
  if (!days) return tc === '-' || tc === '?' ? '' : tc;
  const n = Math.round((Number(days[1]) / 86400) * 10) / 10;
  return `${n} day${n === 1 ? '' : 's'} per move`;
}

export function formatSpent(sec: number): string {
  return sec < 10 ? `${sec.toFixed(1)}s` : sec < 60 ? `${Math.round(sec)}s` : formatClock(sec);
}
