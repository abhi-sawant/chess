/** Time spent on a puzzle; it stands still while the tab is hidden. */
export class Stopwatch {
  private total = 0;
  private since: number | undefined;
  private readonly now: () => number;

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  /** Back to `ms`, not running. */
  reset(ms = 0) {
    this.total = ms;
    this.since = undefined;
  }
  start() {
    this.since ??= this.now();
  }
  pause() {
    this.total = this.ms;
    this.since = undefined;
  }
  get ms() {
    return this.total + (this.since === undefined ? 0 : this.now() - this.since);
  }
}

/** "8 s", "1:24" */
export function fmtTime(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
