// Timed / survival runs: Storm, Streak and Rush. Pure reducer; the view feeds it `now` (ms).
import type { IconName } from '../ui/Icon';
import type { Puzzle, PuzzleRun, RunMode, RunPuzzle } from './types';

export interface RunConfig {
  label: string;
  /** clock in ms, or 0 for untimed */
  timeMs: number;
  /** mistakes allowed before the run ends (Infinity = none) */
  lives: number;
  /** ms taken off the clock per mistake */
  penaltyMs: number;
  /** combo time bonuses (Storm) */
  combo: boolean;
  skips: number;
  /** rating of puzzle i (0-based) */
  target: (i: number) => number;
  /** prefer short puzzles */
  maxMoves?: number;
}

export const RUNS: Record<RunMode, RunConfig> = {
  storm: {
    label: 'Puzzle Storm',
    timeMs: 180_000,
    lives: Infinity,
    penaltyMs: 10_000,
    combo: true,
    skips: 0,
    target: (i) => Math.min(2800, 900 + i * 40),
    maxMoves: 6,
  },
  streak: {
    label: 'Puzzle Streak',
    timeMs: 0,
    lives: 1,
    penaltyMs: 0,
    combo: false,
    skips: 1,
    target: (i) => Math.min(3000, 900 + i * 30),
  },
  rush3: {
    label: 'Puzzle Rush · 3 min',
    timeMs: 180_000,
    lives: 3,
    penaltyMs: 0,
    combo: false,
    skips: 0,
    target: (i) => Math.min(2900, 700 + i * 45),
    maxMoves: 8,
  },
  rush5: {
    label: 'Puzzle Rush · 5 min',
    timeMs: 300_000,
    lives: 3,
    penaltyMs: 0,
    combo: false,
    skips: 0,
    target: (i) => Math.min(2900, 700 + i * 35),
    maxMoves: 8,
  },
  survival: {
    label: 'Puzzle Rush · Survival',
    timeMs: 0,
    lives: 3,
    penaltyMs: 0,
    combo: false,
    skips: 0,
    target: (i) => Math.min(3000, 700 + i * 30),
  },
};

export const RUN_ICON: Record<RunMode, IconName> = {
  storm: 'bolt',
  streak: 'flame',
  rush3: 'clock',
  rush5: 'clock',
  survival: 'clock',
};

export interface RunState {
  mode: RunMode;
  /** clock starts on the first move */
  startedAt?: number;
  /** timed runs: when the clock hits zero */
  deadline?: number;
  endedAt?: number;
  /** waiting for the next puzzle to load since then: the clock stands still */
  waitingSince?: number;
  over: boolean;
  score: number;
  moves: number;
  errors: number;
  combo: number;
  bestCombo: number;
  highest: number;
  skipsLeft: number;
  /** last combo bonus in ms, for a flash in the UI */
  bonus?: { ms: number; at: number };
  puzzles: RunPuzzle[];
}

export type RunEvent =
  | { type: 'move'; now: number } // a correct move
  | { type: 'solved'; now: number; id: string; rating: number }
  | { type: 'wrong'; now: number; id: string; rating: number; miss?: RunPuzzle['miss'] }
  | { type: 'skip'; now: number; id: string; rating: number }
  | { type: 'tick'; now: number }
  | { type: 'wait'; now: number } // the next puzzle is needed but not here yet
  | { type: 'go'; now: number } // it is on the board
  | { type: 'end'; now: number };

export function newRun(mode: RunMode): RunState {
  return {
    mode,
    over: false,
    score: 0,
    moves: 0,
    errors: 0,
    combo: 0,
    bestCombo: 0,
    highest: 0,
    skipsLeft: RUNS[mode].skips,
    puzzles: [],
  };
}

/** Storm: +3/+5/+7/+10 s at combos 5/12/20/30, then +10 s every 10. */
export function comboBonus(combo: number): number {
  const steps: [number, number][] = [
    [5, 3000],
    [12, 5000],
    [20, 7000],
    [30, 10_000],
  ];
  for (const [at, ms] of steps) if (combo === at) return ms;
  return combo > 30 && combo % 10 === 0 ? 10_000 : 0;
}

/** Next combo threshold (for the combo bar). */
export function nextComboAt(combo: number): number {
  for (const at of [5, 12, 20, 30]) if (combo < at) return at;
  return Math.floor(combo / 10) * 10 + 10;
}

export function remainingMs(s: RunState, now: number): number {
  const cfg = RUNS[s.mode];
  if (!cfg.timeMs) return Infinity;
  if (s.endedAt !== undefined && s.deadline !== undefined) return Math.max(0, s.deadline - s.endedAt);
  if (s.deadline === undefined) return cfg.timeMs;
  return Math.max(0, s.deadline - (s.waitingSince ?? now));
}

const finish = (s: RunState, now: number): RunState => ({ ...s, over: true, endedAt: now });

export function runReducer(s: RunState, e: RunEvent): RunState {
  if (s.over) return s;
  const cfg = RUNS[s.mode];
  if (e.type === 'wait') {
    return s.startedAt === undefined || s.waitingSince !== undefined ? s : { ...s, waitingSince: e.now };
  }
  if (e.type === 'go') {
    if (s.waitingSince === undefined) return s;
    const waited = e.now - s.waitingSince;
    return {
      ...s,
      waitingSince: undefined,
      startedAt: s.startedAt! + waited,
      deadline: s.deadline !== undefined ? s.deadline + waited : undefined,
    };
  }
  const now = s.waitingSince ?? e.now;
  // the clock starts on the first event
  if (s.startedAt === undefined && e.type !== 'tick') {
    s = { ...s, startedAt: e.now, deadline: cfg.timeMs ? e.now + cfg.timeMs : undefined };
  }
  if (s.deadline !== undefined && now >= s.deadline) return finish({ ...s, endedAt: s.deadline }, s.deadline);

  switch (e.type) {
    case 'tick':
      return s;
    case 'end':
      return finish(s, now);
    case 'move': {
      const combo = s.combo + 1;
      const bonus = cfg.combo ? comboBonus(combo) : 0;
      return {
        ...s,
        moves: s.moves + 1,
        combo,
        bestCombo: Math.max(s.bestCombo, combo),
        deadline: s.deadline !== undefined ? s.deadline + bonus : undefined,
        bonus: bonus ? { ms: bonus, at: e.now } : s.bonus,
      };
    }
    case 'solved':
      return {
        ...s,
        score: s.score + 1,
        highest: Math.max(s.highest, e.rating),
        puzzles: [...s.puzzles, { id: e.id, rating: e.rating, solved: true }],
      };
    case 'wrong': {
      const errors = s.errors + 1;
      const deadline = s.deadline !== undefined ? s.deadline - cfg.penaltyMs : undefined;
      const next: RunState = {
        ...s,
        errors,
        combo: 0,
        deadline,
        puzzles: [...s.puzzles, { id: e.id, rating: e.rating, solved: false, ...(e.miss && { miss: e.miss }) }],
      };
      if (errors >= cfg.lives) return finish(next, e.now);
      if (deadline !== undefined && e.now >= deadline) return finish({ ...next, endedAt: deadline }, deadline);
      return next;
    }
    case 'skip':
      if (s.skipsLeft <= 0) return s;
      return {
        ...s,
        skipsLeft: s.skipsLeft - 1,
        puzzles: [...s.puzzles, { id: e.id, rating: e.rating, solved: false, skipped: true }],
      };
  }
}

/** The run as it is stored, after every puzzle. A timed run is complete as it stands; an untimed one stays open. */
export function toRun(s: RunState, at: string, now: number, current?: Puzzle): PuzzleRun {
  const open = !s.over && !RUNS[s.mode].timeMs;
  return {
    mode: s.mode,
    at,
    score: s.score,
    moves: s.moves,
    errors: s.errors,
    bestCombo: s.bestCombo,
    highest: s.highest,
    ms: s.startedAt === undefined ? 0 : Math.round((s.endedAt ?? s.waitingSince ?? now) - s.startedAt),
    puzzles: s.puzzles,
    ...(open && { open, ...(current && { current }) }),
  };
}

/**
 * A saved run's own page. `mode` and `at` identify a run on every device (the row's id doesn't), so the address uses
 * them.
 */
export const runPath = (r: Pick<PuzzleRun, 'mode' | 'at'>) => `/puzzles/runs/${r.mode}-${Date.parse(r.at)}`;

export function parseRunId(id: string): Pick<PuzzleRun, 'mode' | 'at'> | undefined {
  const [, mode, ms] = /^(\w+)-(\d{1,14})$/.exec(id) ?? [];
  if (!mode || !(mode in RUNS)) return undefined;
  return { mode: mode as RunMode, at: new Date(Number(ms)).toISOString() };
}

/** The page a mode is played on. */
export const runHome = (mode: RunMode) =>
  mode === 'storm' || mode === 'streak' ? `/puzzles/${mode}` : '/puzzles/rush';

/** The puzzles answered wrong; one that was skipped isn't. */
export const missedIn = (r: Pick<PuzzleRun, 'puzzles'>) => r.puzzles.filter((p) => !p.solved && !p.skipped);

/** Picks a stored open run up where it was left. */
export function resumeRun(r: PuzzleRun, now: number): RunState {
  // a skipped puzzle is the only kind that is neither solved nor a mistake (runs before 3.0 don't mark it)
  const skipped = r.puzzles.filter((p) => !p.solved).length - r.errors;
  return {
    ...newRun(r.mode),
    startedAt: now - r.ms,
    score: r.score,
    moves: r.moves,
    errors: r.errors,
    bestCombo: r.bestCombo,
    highest: r.highest,
    skipsLeft: Math.max(0, RUNS[r.mode].skips - skipped),
    puzzles: r.puzzles,
  };
}

export const fmtClock = (ms: number) => {
  const t = Math.ceil(ms / 1000);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
