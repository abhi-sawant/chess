import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Chip } from '@/components/ui/chip';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tile } from '@/components/ui/tile';
import { Chess, type Square } from 'chess.js';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { EmptyState } from '@/components/page-header';
import { cn } from '@/lib/utils';
import type { Shape } from '../../db/schema';
import { loadPrefs } from '../../engine/prefs';
import { dayLabel } from '../../import/dates';
import { dueLabel, isDue } from '../../openings/drill';
import { useNow } from '../../openings/useDue';
import { analysisHref } from '../../review/analysisLink';
import { ARROW, engineArrows, MARK } from '../../review/arrows';
import Board, { type BoardArrow } from '../../review/Board';
import ShortcutHelp from '../../review/ui/ShortcutHelp';
import StepControls, { STEP } from '../../review/ui/StepControls';
import TypedMove from '../../review/ui/TypedMove';
import { uciToSan } from '../../review/buildReview';
import { formatLine, pvToSan } from '../../review/lines';
import { endedWhiteWin } from '../../review/moves';
import { useLiveEngine } from '../../review/useLiveEngine';
import { formatScore } from '../../review/winProbability';
import { soundForSan, useSounds } from '../../review/ui/useSounds';
import { count_ } from '../../ui/format';
import Icon from '../../ui/Icon';
import { requestById, requestOwn, requestPuzzle } from '../client';
import { provisional } from '../glicko';
import { behind, pickedMove } from '../behind';
import { APART, MY_PUZZLE_GAMES, fitsMine, pickMine, type MineFilter } from '../mine';
import { retryMyPuzzles, useMyPuzzles } from '../myPuzzles';
import { DIFFICULTIES, difficultyOffset, usePuzzlePrefs, type Difficulty } from '../prefs';
import { loadOpenPuzzle, saveOpenPuzzle, type OpenPuzzle } from '../openPuzzle';
import { canPickStart, startAt, suggestedStart } from '../rating';
import { expectedMove, finishedState, playReply, solutionFens, type MoveResult, type SolveState } from '../solve';
import { fmtTime, Stopwatch } from '../stopwatch';
import {
  puzzleStore,
  recordSolve,
  stopRepeating,
  useGameRating,
  usePuzzleCard,
  usePuzzleProfile,
  useSavedPuzzle,
  useTriedMine,
} from '../store';
import { angleLabel, angleWeight, puzzleOpening, themeInfo } from '../themes';
import type { Angle, Puzzle, PuzzleAttempt, PuzzleMode, SetResult } from '../types';
import { useFlash, usePuzzleMeta, useSolver } from './hooks';
import { NotInstalled, SideKing } from './common';
import { PUZZLE_KEYS } from './keys';
import { PUZZLE_BOARD, PUZZLE_GRID, PUZZLE_GRID_TITLED, PUZZLE_PANEL } from './layout';
import { LoadingBoard, RetryButton, SolveSkeleton } from './Loading';
import { loadProblem } from './loadProblem';

const EMPTY_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';
/** A puzzle fetched ahead is still used if the target rating moved less than this since. */
const AHEAD_TOLERANCE = 100;
const MINE_FAILED = "Couldn't read the puzzles from your games.";
/** A finger-sized target around the small box. */
const CHECK_HIT = 'relative after:absolute after:-inset-3';
const LATER = 'Applies from the next puzzle';
const AUTOPLAY_MS = 1000;

/** A puzzle of this session, with where it was left, so Previous and Next puzzle can return to it. */
interface Visit {
  puzzle: Puzzle;
  state?: SolveState;
  last?: MoveResult;
  hinted: boolean;
  view: number | null;
  done?: PuzzleAttempt;
  recorded: boolean;
  /** time spent on it, up to its end */
  ms: number;
  /** fixed when it appears, so a hard one can't be made casual */
  rated: boolean;
  /** the difficulty and colour it was picked with */
  picked: string;
  /** opened as solved or missed, from a try before this page view */
  earlier?: boolean;
}
/** The puzzle is copied, so serving the same one again still starts it over. */
const firstVisit = (p: Puzzle, { rated = false, picked = '' } = {}): Visit => ({
  puzzle: { ...p },
  hinted: false,
  view: null,
  recorded: false,
  ms: 0,
  rated,
  picked,
});
/** A puzzle left in the middle, by a reload or for another page. */
const openVisit = ({ puzzle, state, rated, picked, hinted, ms }: OpenPuzzle): Visit => ({
  ...firstVisit(puzzle, { rated, picked }),
  state: state && { ...state, puzzle },
  hinted,
  ms,
});
/** A puzzle that was tried before, opened with its result. */
const earlierVisit = (p: Puzzle, a: PuzzleAttempt): Visit => ({
  ...firstVisit(p),
  state: finishedState(p, !a.solved),
  hinted: a.hinted,
  done: a,
  recorded: true,
  ms: a.ms,
  earlier: true,
});

interface Props {
  angle: Angle;
  /** a single fixed puzzle (replay, daily, deep link) */
  fixed?: Puzzle;
  fixedMode?: PuzzleMode;
  /** the daily puzzle's first try today: it opens with that result, and playing it again doesn't count */
  tried?: PuzzleAttempt;
  /** the daily puzzle's day: it may be finished after midnight */
  day?: string;
  /** play these in order, then go back to `back` (the missed puzzles of a run). Must be stable. */
  queue?: {
    items: { id: string; rating: number; puzzle?: Puzzle }[];
    back: { to: string; label: string };
    /** this one can't be found any more */
    onGone?: (id: string) => void;
    /** puzzles before these ones, played earlier */
    from?: number;
    /** a puzzle counts as solved or missed, and once it is over how long it took */
    onScore?: (id: string, r: SetResult) => void;
    onTime?: (id: string, ms: number) => void;
  };
  /** the page has a line of text above the board */
  titled?: boolean;
}

const isOwn = (id: string) => id.startsWith('g-');

export default function Trainer({ angle, fixed, fixedMode, tried, day, queue, titled }: Props) {
  const isMine = angle === 'mine';
  const meta = usePuzzleMeta();
  const training = !fixed && !queue && !isMine;
  /** the puzzles come with the queue or from your own games, so the puzzle files aren't needed */
  const here = queue?.items.every((q) => q.puzzle ?? isOwn(q.id)) ?? false;
  const { puzzles: allMine, failed: mineFailed, error: mineError } = useMyPuzzles(isMine && !fixed);
  const triedMine = useTriedMine();
  const profile = usePuzzleProfile();
  const [prefs, setPrefs] = usePuzzlePrefs();
  const navigate = useNavigate();
  const { mineKind, minePhase } = prefs;
  const mine = useMemo(
    () => allMine?.filter((p) => fitsMine(p, { kind: mineKind, phase: minePhase })),
    [allMine, mineKind, minePhase],
  );

  const [visit, setVisit] = useState<Visit | undefined>(
    () => fixed && (tried ? earlierVisit(fixed, tried) : firstVisit(fixed)),
  );
  const puzzle = visit?.puzzle;
  const [past, setPast] = useState<Visit[]>([]);
  /** puzzles to return to with Next, after going back */
  const [future, setFuture] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Problem>();
  const [done, setDone] = useState<PuzzleAttempt>();
  const [last, setLast] = useState<MoveResult>();
  const [hint, setHint] = useState(0);
  /** a hint or the solution was used on this puzzle, so it does not count as solved */
  const [hinted, setHinted] = useState(false);
  /** the move of the line being looked at; null follows the puzzle */
  const [view, setView] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [flipped, setFlipped] = useState(false);
  /** after the puzzle: moves played off the solution line. `base` is the line index they branch from. */
  const [explore, setExplore] = useState<{ base: number; moves: LineMove[] }>();
  const [engineOn, setEngineOn] = useState(false);
  /** drawn by the user, per position; gone with the puzzle */
  const [shapes, setShapes] = useState<Record<string, Shape[]>>({});
  /** how long the finished puzzle took */
  const [took, setTook] = useState<number>();
  const [help, setHelp] = useState(false);
  const playSound = useSounds(prefs.sounds);
  const [flash, showFlash] = useFlash();
  /** picked on a board that is behind the puzzle: the square to move from, a promotion to settle, or no such move */
  const [pick, setPick] = useState<{ from?: string; promote?: string; note?: string }>({});

  const seen = useRef<Set<string> | null>(null);
  const recorded = useRef<string | null>(null);
  const [watch] = useState(() => new Stopwatch());
  /** all puzzles here were played: those missed before come again, unrated */
  const [repeating, setRepeating] = useState(false);
  /** numbers the requests for a puzzle, so only the latest one is shown */
  const request = useRef(0);
  /** the current puzzle as it stands, for when it is left */
  const snapshot = useRef<() => Visit | undefined>(() => undefined);
  /** the next puzzle, fetched while this one is being solved */
  const ahead = useRef<{ key: string; target: number; puzzle: Promise<Puzzle | undefined> } | null>(null);

  /** looking back is harder than the puzzle's rating says, so it is not rated */
  const asRated = prefs.rated && !prefs.behind;
  const mode: PuzzleMode = fixedMode ?? (isMine ? 'mine' : (visit?.rated ?? asRated) ? 'rated' : 'casual');
  const weight = angleWeight(angle);
  const target = Math.round((profile?.rating ?? 1500) + difficultyOffset(prefs.difficulty));

  // ---- choosing the next puzzle
  const color = prefs.color === 'any' ? undefined : prefs.color;
  const picked = `${prefs.difficulty}|${prefs.color}`;
  const pickKey = `${angle}|${picked}|${prefs.rated}|${repeating}`;
  const fits = useCallback(
    (a: { key: string; target: number }) => a.key === pickKey && Math.abs(a.target - target) <= AHEAD_TOLERANCE,
    [pickKey, target],
  );
  /** the place in the queue of the next puzzle: after the one on the board, past those that no longer exist */
  const gone = useRef(new Set<string>());
  const shown = new Set([...past, ...future, ...(visit ? [visit] : [])].map((v) => v.puzzle.id));
  const queueLeft = () => queue?.items.filter((q) => !shown.has(q.id) && !gone.current.has(q.id)) ?? [];
  /**
   * `swap`: the puzzle on the board is dropped instead of kept for Previous. `around` and `repeat` are for values the
   * state doesn't have yet.
   */
  const next = async ({ swap = false, around = target, repeat = repeating } = {}) => {
    if (fixed) {
      void navigate('/puzzles/train');
      return;
    }
    const leaveFor = (v: Visit) => {
      const left = snapshot.current();
      if (left && !swap) setPast((list) => [...list, left]);
      setVisit(v);
    };
    if (future.length) {
      leaveFor(future[0]);
      setFuture(future.slice(1));
      return;
    }
    if (isMine ? !mine : !meta && !here) return;
    if (queue && !queueLeft().length && visit) {
      void navigate(queue.back.to);
      return;
    }
    const n = ++request.current;
    setError(undefined);
    setLoading(true);
    try {
      const exclude = (seen.current ??= await puzzleStore.seenIds());
      let p: Puzzle | undefined;
      if (queue) {
        let failure: Error | undefined;
        for (const q of queueLeft()) {
          try {
            p =
              q.puzzle ??
              (await (isOwn(q.id)
                ? requestOwn(q.id, loadPrefs().method)
                : requestById(q.id, { ratingHint: q.rating })));
          } catch (e) {
            failure ??= e as Error; // offline: the ones that are here come first
            continue;
          }
          if (n !== request.current) return;
          if (p) break;
          gone.current.add(q.id);
          queue.onGone?.(q.id);
        }
        if (!p && failure) throw failure;
      } else if (mine) {
        const recent = [...past, ...(visit ? [visit] : [])].slice(-APART).map((v) => v.puzzle.gameId);
        p = pickMine(mine, { tried: exclude, recent, last: visit?.puzzle.id });
      } else {
        const a = ahead.current;
        ahead.current = null;
        if (a && fits(a) && around === target && repeat === repeating) p = await a.puzzle.catch(() => undefined);
        if (!p || exclude.has(p.id))
          p = await requestPuzzle({ angle, target: around, exclude, color, settled: prefs.rated });
      }
      if (n !== request.current) return;
      if (p) leaveFor(firstVisit(p, { rated: training && asRated && !repeat, picked }));
      else if (queue) {
        if (visit) void navigate(queue.back.to);
        else setError({ text: "These puzzles can't be found any more." });
      } else {
        if (swap) setVisit(undefined);
        setError(
          isMine
            ? { text: 'No puzzles match these filters.' }
            : repeat
              ? { text: 'You have solved all of these.' }
              : {
                  text: color
                    ? `You have played every puzzle here as ${color === 'w' ? 'White' : 'Black'}.`
                    : 'You have played every puzzle here.',
                  repeat: true,
                },
        );
      }
    } catch (e) {
      if (n === request.current)
        setError({ text: loadProblem(e, "Couldn't load a puzzle. Check your connection, then try again."), failed: e });
    } finally {
      if (n === request.current) setLoading(false);
    }
  };

  /** The puzzles here that were never solved cleanly, once more. */
  const repeatMissed = async () => {
    seen.current = await puzzleStore.solvedIds();
    setRepeating(true);
    void next({ repeat: true });
  };

  const previous = () => {
    const left = snapshot.current();
    const back = past[past.length - 1];
    if (!left || !back) return;
    request.current++; // drop a puzzle still on its way
    setLoading(false);
    setError(undefined);
    setPast(past.slice(0, -1));
    setFuture([left, ...future]);
    setVisit(back);
  };

  // Fetch the next puzzle while this one is solved, and again if the result moves the rating far from it.
  // Failures are ignored: `next` then asks again.
  const fetchAhead = useEffectEvent(() => {
    if (!puzzle || !seen.current || (ahead.current && fits(ahead.current))) return;
    const p = requestPuzzle({
      angle,
      target,
      exclude: new Set(seen.current).add(puzzle.id),
      color,
      settled: prefs.rated,
    });
    p.catch(() => undefined);
    ahead.current = { key: pickKey, target, puzzle: p };
  });
  useEffect(() => {
    if (!fixed && !isMine && !queue) fetchAhead();
  }, [puzzle, pickKey, target, fixed, isMine, queue]);

  // first puzzle once the inputs are ready; a new one when the angle changes
  const readyKey = fixed
    ? fixed.id
    : `${angle}|${isMine ? allMine !== undefined : here || Boolean(meta)}|${profile !== undefined}`;
  const resume = async (open: OpenPuzzle) => {
    const n = ++request.current;
    seen.current ??= await puzzleStore.seenIds();
    if (n !== request.current) return;
    const started = open.hinted || (open.state && (open.state.ply > 1 || open.state.failed));
    // played meanwhile in another tab or on another device, or picked with other settings and not started
    if (seen.current.has(open.puzzle.id) || (!started && open.picked !== picked)) void next();
    else setVisit(openVisit(open));
  };
  // An effect event, so a new rating or preference does not swap the puzzle being solved.
  const loadFirst = useEffectEvent(() => {
    if (fixed) {
      setVisit(tried ? earlierVisit(fixed, tried) : firstVisit(fixed));
      return;
    }
    setVisit(undefined);
    if (!(isMine ? mine : here || meta) || !profile) return;
    const open = training && loadOpenPuzzle(angle);
    if (open) void resume(open);
    else void next();
  });
  useEffect(() => {
    loadFirst();
  }, [readyKey]);

  // reset per puzzle, or pick up where it was left
  useEffect(() => {
    recorded.current = visit?.recorded ? visit.puzzle.id : null;
    watch.reset(visit?.ms);
    setTook(visit?.state?.status === 'solved' ? visit.ms : undefined);
    setShapes({});
    setDone(visit?.done);
    setLast(visit?.last);
    setHint(0);
    setHinted(visit?.hinted ?? false);
    setView(visit?.view ?? null);
    setPlaying(false);
    setFlipped(false);
    setExplore(visit?.state?.other && branchAt(visit.state.puzzle, visit.state.other));
    setEngineOn(false);
    setPick({});
  }, [visit, watch]);

  const record = useCallback(
    async (p: Puzzle, solved: boolean, usedHint: boolean) => {
      if (recorded.current === p.id) return;
      recorded.current = p.id;
      seen.current?.add(p.id);
      const a = await recordSolve(p, {
        mode,
        solved,
        hinted: usedHint,
        ms: watch.ms,
        weight,
        day,
      });
      queue?.onScore?.(p.id, { ok: a.solved && !a.hinted, ms: a.ms });
      if (recorded.current === p.id) setDone(a);
    },
    [mode, watch, weight, day, queue],
  );
  /** the line is complete, or was given up */
  const stopTime = useCallback(
    (id: string) => {
      watch.pause();
      setTook(watch.ms);
      queue?.onTime?.(id, watch.ms);
    },
    [watch, queue],
  );

  const onResult = useCallback(
    (r: MoveResult, s: SolveState, uci: string) => {
      setLast(r);
      setHint(0);
      if (r === 'wrong') {
        showFlash(uci);
        void record(s.puzzle, false, hinted);
      }
      if (r === 'solved') {
        if (s.other) setExplore(branchAt(s.puzzle, s.other));
        void record(s.puzzle, !s.failed, hinted);
        stopTime(s.puzzle.id);
      }
    },
    [record, hinted, stopTime, showFlash],
  );

  const solver = useSolver(puzzle, {
    sounds: prefs.sounds,
    onResult,
    again: true,
    resume: visit?.state,
  });
  const st = solver.state;
  const finished = st?.status === 'solved';
  const onBoard = Boolean(st) && !finished;
  useEffect(() => {
    if (!onBoard) return;
    // the time in another tab, or with the phone in the pocket, doesn't count
    const run = () => (document.hidden ? watch.pause() : watch.start());
    run();
    document.addEventListener('visibilitychange', run);
    return () => {
      document.removeEventListener('visibilitychange', run);
      watch.pause();
    };
  }, [onBoard, visit, watch]);
  const clean = finished && !st.failed && !hinted;
  /** solved on the board, perhaps after a mistake or with a hint, rather than by viewing the solution */
  const played = finished && last === 'solved';
  const linePuzzle = st?.puzzle;
  const solution = useMemo(() => (linePuzzle ? solutionFens(linePuzzle) : []), [linePuzzle]);
  // the solution line, or once finished the line up to a branch the user explores plus that branch
  const line = useMemo(
    () => (explore ? [...solution.slice(0, explore.base + 1), ...explore.moves] : solution),
    [solution, explore],
  );
  // stepping reaches the moves played so far; the whole line once finished
  /** the board stays some moves behind while this puzzle is solved */
  const late = useMemo(
    () => (prefs.behind && linePuzzle && !finished && !fixed && !queue ? behind(linePuzzle, st.ply) : undefined),
    [prefs.behind, linePuzzle, finished, fixed, queue, st],
  );
  const lastIdx = st && !late ? (finished ? line.length : st.ply) - 1 : 0;
  const at = view === null ? lastIdx : Math.min(view, lastIdx);

  // New filters, difficulty or colour: a puzzle that no longer fits makes room for one that does, unless it was started.
  const untouched = !future.length && !finished && !done && !hinted && !(st && (st.ply > 1 || st.failed));
  const lastPicked = useRef(picked);
  const onFilter = useEffectEvent(() => {
    const changed = lastPicked.current !== picked;
    lastPicked.current = picked;
    if (training ? changed && (puzzle ? untouched : loading || error) : false) void next({ swap: true });
    if (isMine && !fixed && mine && (puzzle ? untouched && !mine.some((p) => p.id === puzzle.id) : error))
      void next({ swap: true });
  });
  useEffect(() => {
    onFilter();
  }, [mineKind, minePhase, picked]);
  const kept = training && visit && !finished ? visit.picked.split('|') : undefined;
  const later = {
    difficulty: kept && kept[0] !== prefs.difficulty,
    color: kept && kept[1] !== prefs.color,
    rated: kept && !repeating && visit!.rated !== asRated,
  };

  useLayoutEffect(() => {
    snapshot.current = () =>
      puzzle && {
        puzzle,
        state: st && playReply(st),
        last,
        hinted,
        view,
        done,
        recorded: recorded.current === puzzle.id,
        ms: watch.ms,
        rated: visit?.rated ?? false,
        picked: visit?.picked ?? '',
      };
  });

  // Keep the puzzle for a reload or a look at another page, until it counts.
  const keepOpen = useEffectEvent(() => {
    const v = snapshot.current();
    if (!training || repeating || !v || (st && st.puzzle.id !== v.puzzle.id)) return;
    const { puzzle: p, hinted, ms, rated, picked, state } = v;
    if (!v.recorded) saveOpenPuzzle(angle, { puzzle: p, hinted, ms, rated, picked, state });
    else if (loadOpenPuzzle(angle)?.puzzle.id === v.puzzle.id) saveOpenPuzzle(angle, undefined);
  });
  useEffect(() => {
    keepOpen();
  }, [visit, st, hinted, done]);
  useEffect(() => {
    const leave = () => keepOpen();
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, []);

  // ---- stepping
  const go = useCallback((i: number) => setView(i >= lastIdx || lastIdx === 0 ? null : Math.max(0, i)), [lastIdx]);
  const step = (i: number) => {
    setPlaying(false);
    go(i);
  };
  const toggleAutoplay = () => {
    if (lastIdx < 1) return;
    if (!playing && at >= lastIdx) go(0);
    setPlaying(!playing);
  };
  useEffect(() => {
    if (!playing) return;
    if (at >= lastIdx) {
      setPlaying(false);
      return;
    }
    const h = window.setTimeout(() => go(at + 1), AUTOPLAY_MS);
    return () => window.clearTimeout(h);
  }, [playing, at, lastIdx, go]);

  /** the first wrong move, on the board with the engine's answer to it */
  const exploreWrong = () => {
    if (!st?.wrong) return;
    setPlaying(false);
    setExplore(branchAt(st.puzzle, st.wrong));
    setView(null);
    setEngineOn(true);
  };
  /** Move on the board once the puzzle is over: from the position shown, off the line if it differs. */
  const doExplore = (uci: string) => {
    if (!finished) return;
    const from = line[at]?.fen;
    if (!from) return;
    const c = new Chess(from);
    let m;
    try {
      m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined });
    } catch {
      return;
    }
    playSound(soundForSan(m.san));
    setPlaying(false);
    if (line[at + 1]?.uci === uci) {
      setView(at + 1 >= lastIdx ? null : at + 1);
      return;
    }
    const kept = [...line.slice(0, at + 1), { fen: c.fen(), uci, san: m.san }];
    const base = Math.min(explore?.base ?? at, at);
    setExplore({ base, moves: kept.slice(base + 1) });
    setView(null);
  };
  const doHint = () => {
    setPlaying(false);
    setView(null); // the hint is about the position to play
    setHinted(true);
    setHint((h) => Math.min(2, h + 1));
  };
  /** the daily puzzle again, without counting it */
  const replay = () => puzzle && setVisit({ ...firstVisit(puzzle), done, recorded: true });
  const doSolution = () => {
    setHinted(true);
    if (puzzle) void record(puzzle, false, true);
    // stay at the position to solve (after a reply still on its way): the arrow shows the move
    if (st) setView(st.pending ? st.ply : st.ply - 1);
    setPlaying(false);
    if (puzzle) stopTime(puzzle.id);
    solver.giveUp();
  };

  // ---- board
  const viewing = !late && (view !== null || explore) ? line[at] : undefined;
  const boardFen = viewing ? viewing.fen : solver.fen;
  const lastUci = viewing ? viewing.uci : st?.last;
  const canPlay = st?.status === 'play' && !st.pending && !viewing && !solver.checking;
  /** the puzzle is over: any legal move can be tried */
  const canExplore = finished && Boolean(boardFen) && boardFen !== EMPTY_FEN;
  const live = useLiveEngine(engineOn && finished, engineOn && finished ? boardFen : null, 2, loadPrefs().engine);
  const doPlay = (uci: string) => {
    setPick({});
    solver.play(uci, live.probe);
  };
  /** The two squares of a move, one after the other, on the older board; checked against the position to solve. */
  const pickSquare = (sq: string) => {
    if (!st) return;
    const { from } = pick;
    if (!from || from === sq) return setPick(from ? {} : { from: sq });
    const m = pickedMove(st.fen, from, sq);
    if (m?.promotes) setPick({ promote: m.uci });
    else if (m) doPlay(m.uci);
    else if (ownPiece(st.fen, sq)) setPick({ from: sq });
    else setPick({ note: `No move goes from ${from} to ${sq} now.` });
  };
  const arrows: BoardArrow[] = [];
  const marks: { square: string; color: string }[] = [];
  const exp = st ? expectedMove(st) : undefined;
  if (canPlay && exp && hint >= 1) marks.push({ square: exp.slice(0, 2), color: MARK.right });
  if (canPlay && exp && hint >= 2) arrows.push({ from: exp.slice(0, 2), to: exp.slice(2, 4), color: ARROW.best });
  if (solver.checking && !viewing)
    marks.push(
      { square: solver.checking.slice(0, 2), color: ARROW.alternative },
      { square: solver.checking.slice(2, 4), color: ARROW.alternative },
    );
  if (late && pick.from) marks.push({ square: pick.from, color: ARROW.alternative });
  if (flash && !viewing)
    marks.push({ square: flash.slice(0, 2), color: MARK.wrong }, { square: flash.slice(2, 4), color: MARK.wrong });
  const top = live.fen === boardFen ? live.lines[0] : undefined;
  const upcoming = finished && !(explore && at > explore.base) ? line[at + 1]?.uci : undefined;
  if (engineOn && top) arrows.push(...engineArrows(boardFen, live.lines, { max: 1 }));
  else if (upcoming) arrows.push({ from: upcoming.slice(0, 2), to: upcoming.slice(2, 4), color: ARROW.best });

  // keyboard: the same keys as in the review
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!st || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const goOn = finished && !loading && !e.repeat ? () => void next() : undefined;
    // Enter in the empty typed-move field moves on too: the hands are on the keyboard then
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.form && !e.target.value) return goOn?.();
    if ((e.target as HTMLElement).closest?.('input, select, textarea, [role=combobox], [role=listbox], [role=dialog]'))
      return;
    const act = {
      ArrowLeft: () => step(at - 1),
      ArrowRight: () => step(at + 1),
      Home: () => step(0),
      End: () => step(lastIdx),
      a: toggleAutoplay,
      f: () => setFlipped((v) => !v),
      h: !finished && (hint < 2 || viewing) ? doHint : undefined,
      '?': () => setHelp(true),
      n: goOn,
      // Enter on a button or link presses that instead
      Enter: (e.target as HTMLElement).closest?.('button, a') ? undefined : goOn,
    }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!act) return;
    e.preventDefault();
    act();
  });
  useEffect(() => {
    const fn = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, []);

  if (!isMine && !here && meta === null && !fixed) return <NotInstalled />;
  if (isMine && allMine && !allMine.length) {
    return (
      <Card className="p-0 max-sm:p-0">
        <EmptyState
          title="No puzzles from your games yet"
          className="max-sm:p-4"
          actions={
            <Button asChild>
              <Link to="/games">Go to games</Link>
            </Button>
          }
        >
          Review some games first. Every mistake, miss and blunder you make becomes a puzzle here.
        </EmptyState>
      </Card>
    );
  }

  const solverSide = st?.color ?? (puzzle ? (puzzle.fen.split(' ')[1] === 'w' ? 'b' : 'w') : 'w');
  const side = solverSide === 'w' ? 'White' : 'Black';
  const failed: Problem | undefined =
    isMine && mineFailed && !allMine ? { text: loadProblem(mineError, MINE_FAILED), failed: mineError ?? true } : error;
  const tryAgain = () => (isMine && !allMine ? retryMyPuzzles() : void next());
  const delta =
    done?.ratingAfter !== undefined && done.ratingBefore !== undefined
      ? done.ratingAfter - done.ratingBefore
      : undefined;
  const missed = !finished && last === 'wrong';
  const boardProps = {
    fen: puzzle ? boardFen : EMPTY_FEN,
    lastMove: lastUci ? { from: lastUci.slice(0, 2), to: lastUci.slice(2, 4) } : undefined,
    onMove: canPlay ? doPlay : canExplore ? doExplore : undefined,
    movable: canExplore ? ('both' as const) : solverSide,
  };
  const shownFen = boardProps.fen;
  const lastOfQueue = queue && !future.length && queue.items.every((q) => shown.has(q.id));
  const nextLabel = fixed
    ? 'More puzzles'
    : error?.failed
      ? 'Try again'
      : lastOfQueue
        ? queue.back.label
        : 'Next puzzle';
  const repeatButton = error?.repeat && (
    <Button variant="outline" onClick={() => void repeatMissed()} disabled={loading}>
      <Icon name="retry" />
      Repeat the ones you missed
    </Button>
  );
  const previousButton = !fixed && (
    <Button variant="outline" onClick={previous} disabled={!past.length}>
      <Icon name="prev" />
      Previous puzzle
    </Button>
  );

  return (
    <div className={titled ? PUZZLE_GRID_TITLED : PUZZLE_GRID}>
      <Card className={PUZZLE_BOARD}>
        <LoadingBoard
          busy={loading || (!puzzle && !failed)}
          hasPuzzle={Boolean(puzzle)}
          label={
            isMine
              ? 'Collecting puzzles from your games…'
              : profile
                ? `Finding a puzzle near ${target}…`
                : 'Finding a puzzle…'
          }
          slowLabel={isMine ? 'Still going through your games…' : undefined}
        >
          <Board
            {...boardProps}
            {...(late && {
              fen: late.fen,
              lastMove: late.last ? { from: late.last.slice(0, 2), to: late.last.slice(2, 4) } : undefined,
              onMove: undefined,
              onSquare: canPlay ? pickSquare : undefined,
            })}
            orientation={(solverSide === 'w') !== flipped ? 'white' : 'black'}
            marks={marks.filter((m, i) => !marks.slice(i + 1).some((later) => later.square === m.square))}
            arrows={arrows}
            shapes={shapes[shownFen] ?? []}
            onShapes={(s) => setShapes((all) => ({ ...all, [shownFen]: s }))}
          />
        </LoadingBoard>
        {/* outside the loader, so the field keeps the focus from one puzzle to the next */}
        <TypedMove {...boardProps} san={line.find((m) => m.uci === lastUci && m.fen === boardFen)?.san} />
        <div className="mt-2 flex justify-center">
          <StepControls
            locked={!st}
            atStart={at <= 0}
            atEnd={at >= lastIdx}
            onFirst={() => step(0)}
            onPrev={() => step(at - 1)}
            onNext={() => step(at + 1)}
            onLast={() => step(lastIdx)}
            autoplay={playing}
            autoplayDisabled={lastIdx < 1}
            onAutoplay={toggleAutoplay}
            onFlip={() => setFlipped((v) => !v)}
          >
            <Button
              className={cn(STEP, 'max-sm:hidden')}
              variant="outline"
              onClick={() => setHelp(true)}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
            >
              <Icon name="keyboard" />
            </Button>
          </StepControls>
        </div>
      </Card>

      <div className={PUZZLE_PANEL}>
        <Card
          className={cn(finished ? (clean ? 'border-ok' : 'border-destructive/60') : missed && 'border-destructive/60')}
        >
          {!puzzle ? (
            failed ? (
              <div role="alert">
                <p className="text-sm text-muted-foreground">{failed.text}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2.5 empty:hidden">
                  {Boolean(failed.failed) && <RetryButton error={failed.failed} onRetry={tryAgain} />}
                  {repeatButton}
                </div>
              </div>
            ) : (
              <SolveSkeleton />
            )
          ) : finished ? (
            <>
              <div className="flex items-center gap-3 [&_b]:block [&_b]:font-semibold [&_small]:block [&_small]:text-xs [&_small]:text-muted-foreground">
                <Tile tone={clean ? 'ok' : 'soft'}>
                  <Icon name={clean ? 'check' : 'eye'} />
                </Tile>
                <div>
                  <b>
                    {visit?.earlier
                      ? clean
                        ? 'Solved today'
                        : done?.solved
                          ? 'Solved today with a hint'
                          : 'Missed today'
                      : clean
                        ? 'Solved'
                        : played
                          ? 'Not a clean solve'
                          : 'Solution'}
                  </b>
                  <small>
                    {visit?.earlier
                      ? 'Your first try is the one that counts. A new puzzle comes tomorrow.'
                      : clean
                        ? st.other?.good
                          ? `Good, but ${solution[st.other.ply]?.san} was stronger.`
                          : `You found every move${took ? ` in ${fmtTime(took)}` : ''}.`
                        : played
                          ? `Solved ${done?.solved ? 'with a hint' : 'after a miss'}${took ? ` in ${fmtTime(took)}` : ''}.${
                              st.other?.good ? ` ${solution[st.other.ply]?.san} was stronger.` : ''
                            }`
                          : 'The arrow shows the next move. Step through the line to see the idea.'}
                  </small>
                </div>
                {delta !== undefined && (
                  <Badge variant={delta >= 0 ? 'win' : 'loss'} className="ml-auto text-sm">
                    {delta >= 0 ? '+' : ''}
                    {delta}
                  </Badge>
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                {error?.failed ? (
                  <RetryButton error={error.failed} onRetry={() => void next()} />
                ) : (
                  <Button onClick={() => void next()} disabled={loading} title={`${nextLabel} (N or Enter)`}>
                    {nextLabel}
                    {loading ? <Spinner /> : <Icon name="next" />}
                  </Button>
                )}
                {repeatButton}
                {st.wrong && (
                  <Button variant="outline" onClick={exploreWrong}>
                    <Icon name="analysis" />
                    Explore my move
                  </Button>
                )}
                {mode === 'daily' && (
                  <Button variant="outline" onClick={replay}>
                    <Icon name="retry" />
                    Replay
                  </Button>
                )}
                <Button
                  variant="outline"
                  className={engineOn ? 'border-primary bg-accent text-primary' : undefined}
                  onClick={() => setEngineOn((v) => !v)}
                >
                  <Icon name="cpu" />
                  {engineOn ? 'Hide engine' : 'Engine'}
                </Button>
                {previousButton}
              </div>
              {error && (
                <p className="mt-2 text-sm text-muted-foreground" role="alert">
                  {error.text}
                </p>
              )}
              {engineOn && (
                <p className="mt-2 text-sm text-muted-foreground">
                  {live.status === 'error' ? (
                    live.error
                  ) : top ? (
                    <>
                      Stockfish <b className="evalnow">{formatScore({ cp: top.cp, mate: top.mate })}</b> · depth{' '}
                      {top.depth}
                      {explore && at > explore.base && <> · {formatLine(pvToSan(boardFen, top.pv, 4))}</>}
                    </>
                  ) : endedWhiteWin(boardFen) !== undefined ? (
                    'The game is over here.'
                  ) : (
                    'Starting engine…'
                  )}
                </p>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 [&_b]:block [&_b]:font-semibold [&_small]:block [&_small]:text-xs [&_small]:text-muted-foreground">
                {missed ? (
                  <Tile tone="danger">
                    <Icon name="x" />
                  </Tile>
                ) : (
                  <SideKing side={solverSide} />
                )}
                <div role="status">
                  <b>
                    {!st
                      ? 'Get ready…'
                      : solver.checking
                        ? `Checking ${uciToSan(st.fen, solver.checking)}…`
                        : last === 'unknown'
                          ? "Couldn't check that move"
                          : missed
                            ? "That's not the move"
                            : last === 'correct'
                              ? 'Best move! Keep going…'
                              : 'Your turn'}
                  </b>
                  <small>
                    {viewing
                      ? 'Looking back. Step to the last move to play on.'
                      : solver.checking
                        ? 'It is not in the stored analysis, so the engine takes a look.'
                        : last === 'unknown'
                          ? 'The engine gave no answer, so it does not count. Try another move.'
                          : missed
                            ? `${done && mode === 'rated' ? 'Puzzle failed. ' : ''}Try another move for ${side}.`
                            : `Find the best move for ${side}.`}
                  </small>
                </div>
              </div>
              {puzzle.from && <FromGame from={puzzle.from} className="mt-2.5" />}
              {late && (
                <div className="mt-3 rounded-xl bg-muted px-3 py-2.5">
                  <p className="text-xs text-muted-foreground">Played since the position on the board</p>
                  <p className="font-semibold">{formatLine(late.moves)}</p>
                  <p className="mt-1 text-xs text-muted-foreground" role="status">
                    {pick.note ??
                      (pick.from
                        ? `From ${pick.from} to…`
                        : 'Pick the square your piece is on now, then where it goes.')}
                    {!pick.from && <span className="max-sm:hidden"> Or press M and type the move.</span>}
                  </p>
                  {pick.promote && (
                    <div className="mt-2 flex flex-wrap items-center gap-2.5">
                      {PROMOTIONS.map(([k, label]) => (
                        <Button key={k} size="sm" variant="outline" onClick={() => doPlay(pick.promote! + k)}>
                          {label}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <Button variant="outline" onClick={doHint} disabled={!st || (hint >= 2 && !viewing)} title="Hint (H)">
                  <Icon name="bulb" />
                  {hint ? 'More help' : 'Hint'}
                  {mode === 'rated' && !done && !hinted && (
                    <span className="text-xs font-normal text-muted-foreground">counts as a miss</span>
                  )}
                </Button>
                <Button variant="outline" onClick={doSolution} disabled={!st}>
                  <Icon name="eye" />
                  View solution
                </Button>
                {previousButton}
              </div>
            </>
          )}
          {finished && line.length > 0 && puzzle && (
            <div className="mt-3 border-t border-border pt-2.5 text-sm">
              <MoveRow
                fen={puzzle.fen}
                moves={solution}
                from={0}
                at={explore && at > explore.base ? -1 : at}
                onPick={step}
              />
              {explore && (
                <div className="mt-2 flex items-start gap-2 border-t border-border pt-2">
                  <span className="shrink-0 pt-px text-xs text-muted-foreground">Your line</span>
                  <MoveRow fen={puzzle.fen} moves={explore.moves} from={explore.base + 1} at={at} onPick={step} />
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto shrink-0"
                    onClick={() => {
                      const back = explore.base;
                      setExplore(undefined);
                      setView(back >= solution.length - 1 ? null : back);
                    }}
                  >
                    Reset
                  </Button>
                </div>
              )}
              {!explore && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Pick a move, then play on the board to explore from there.
                </p>
              )}
            </div>
          )}
          {finished && puzzle && <OnRepeat id={puzzle.id} />}
        </Card>

        {finished && puzzle && (
          <PuzzleInfo
            puzzle={puzzle}
            canSave={Boolean(done)}
            analysis={
              canExplore ? analysisHref(boardFen, (solverSide === 'w') !== flipped ? 'white' : 'black') : undefined
            }
          />
        )}

        {queue && (
          <Card className="flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-sm">
              Puzzle {(queue.from ?? 0) + Math.min(past.length + 1, queue.items.length)} of{' '}
              {(queue.from ?? 0) + queue.items.length}
            </span>
            <Button asChild variant="outline">
              <Link to={queue.back.to}>{queue.back.label}</Link>
            </Button>
          </Card>
        )}

        {training && mode === 'rated' && profile && canPickStart(profile) && !done && (
          <StartLevel
            current={profile.rating}
            onPick={(rating) => {
              void puzzleStore.saveProfile(startAt(rating)).then(() => {
                if (rating !== profile.rating && untouched)
                  void next({ swap: true, around: Math.round(rating + difficultyOffset(prefs.difficulty)) });
              });
            }}
          />
        )}

        {!fixed && !queue && (
          <Card>
            <CardHeader>
              <div>
                <h2>{titled ? 'Settings' : angleLabel(angle)}</h2>
                <p>
                  {mode === 'mine'
                    ? 'Unrated'
                    : repeating
                      ? 'Puzzles you missed, unrated'
                      : mode === 'casual'
                        ? 'Unrated'
                        : weight
                          ? 'Rated, for half the points: the theme is a hint'
                          : 'Rated'}
                </p>
              </div>
              <Button asChild variant="outline">
                <Link to="/puzzles/themes">Themes</Link>
              </Button>
            </CardHeader>
            {isMine && allMine && mine && (
              <MineSettings
                all={allMine}
                shown={mine}
                tried={triedMine}
                filter={{ kind: mineKind, phase: minePhase }}
                onKind={(mineKind) => setPrefs({ mineKind })}
                onPhase={(minePhase) => setPrefs({ minePhase })}
              />
            )}
            {!isMine && (
              <>
                <div className="setting">
                  <div>
                    <b>Your puzzle rating</b>
                    <small>{profile ? `After ${count_(profile.games, 'rated puzzle')}` : ''}</small>
                  </div>
                  <span className="big text-xl leading-[1.1]">
                    {profile ? Math.round(profile.rating) : '–'}
                    {profile && provisional(profile) ? '?' : ''}
                  </span>
                </div>
                <div className="setting">
                  <div>
                    <b>Difficulty</b>
                    <small>{later.difficulty ? LATER : `Around ${target}`}</small>
                  </div>
                  <Select value={prefs.difficulty} onValueChange={(v) => setPrefs({ difficulty: v as Difficulty })}>
                    <SelectTrigger aria-label="Difficulty">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DIFFICULTIES.map((d) => (
                        <SelectItem key={d.k} value={d.k}>
                          {d.label}
                          {d.offset ? ` (${d.offset > 0 ? '+' : ''}${d.offset})` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="setting">
                  <div>
                    <b>Play as</b>
                    {later.color && <small>{LATER}</small>}
                  </div>
                  <ButtonGroup aria-label="Play as" className="shrink-0 flex-nowrap">
                    {(['any', 'w', 'b'] as const).map((c) => (
                      <ButtonGroupItem key={c} active={prefs.color === c} onClick={() => setPrefs({ color: c })}>
                        {c === 'any' ? 'Either' : c === 'w' ? 'White' : 'Black'}
                      </ButtonGroupItem>
                    ))}
                  </ButtonGroup>
                </div>
                <div className="setting">
                  <div>
                    <b>Rated</b>
                    <small>
                      {later.rated
                        ? LATER
                        : prefs.behind
                          ? 'Off while an earlier position is shown'
                          : 'Solving or missing a puzzle moves your rating'}
                    </small>
                  </div>
                  <Checkbox
                    checked={asRated}
                    disabled={prefs.behind}
                    onCheckedChange={(v) => setPrefs({ rated: v === true })}
                    className={CHECK_HIT}
                    aria-label="Rated"
                  />
                </div>
              </>
            )}
            <div className="setting">
              <div>
                <b>Show an earlier position</b>
                <small>The board stays up to two moves behind: play the moves since in your head</small>
              </div>
              <Checkbox
                checked={prefs.behind}
                onCheckedChange={(v) => setPrefs({ behind: v === true })}
                className={CHECK_HIT}
                aria-label="Show an earlier position"
              />
            </div>
            <div className="setting">
              <div>
                <b>Sounds</b>
              </div>
              <Checkbox
                checked={prefs.sounds}
                onCheckedChange={(v) => setPrefs({ sounds: v === true })}
                className={CHECK_HIT}
                aria-label="Sounds"
              />
            </div>
          </Card>
        )}
      </div>
      {help && <ShortcutHelp keys={PUZZLE_KEYS} onClose={() => setHelp(false)} />}
    </div>
  );
}

const PROMOTIONS = [
  ['q', 'Queen'],
  ['r', 'Rook'],
  ['b', 'Bishop'],
  ['n', 'Knight'],
];
const ownPiece = (fen: string, sq: string) => {
  const c = new Chess(fen);
  return c.get(sq as Square)?.color === c.turn();
};

interface Problem {
  text: string;
  /** what went wrong while loading: it can be tried again */
  failed?: unknown;
  /** nothing is left, but the missed ones can come again */
  repeat?: boolean;
}

const SITE: Record<string, string> = { chesscom: 'Chess.com', lichess: 'Lichess' };

/** Before the first rated puzzle: start near your level instead of at 1500. */
function StartLevel({ current, onPick }: { current: number; onPick: (rating: number) => void }) {
  const game = useGameRating(true);
  if (!game) return null;
  const fits = suggestedStart(game);
  if (fits === current) return null;
  return (
    <Card>
      <h2>Where do you want to start?</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        About {fits} fits your {SITE[game.platform]} {game.timeClass} rating of {game.rating}. Your puzzle rating finds
        its level after a few puzzles either way.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <Button onClick={() => onPick(fits)}>Start at {fits}</Button>
        <Button variant="outline" onClick={() => onPick(current)}>
          Keep {current}
        </Button>
      </div>
    </Card>
  );
}

const KINDS: [MineFilter['kind'], string][] = [
  ['all', 'All mistakes'],
  ['blunder', 'Blunders'],
  ['mistake', 'Mistakes'],
  ['miss', 'Missed chances'],
];
const PHASES: [MineFilter['phase'], string][] = [
  ['all', 'Whole game'],
  ['opening', 'Opening'],
  ['middlegame', 'Middlegame'],
  ['endgame', 'Endgame'],
];

/** Progress and filters of the puzzles from your own games. */
function MineSettings({
  all,
  shown,
  tried,
  filter,
  onKind,
  onPhase,
}: {
  all: Puzzle[];
  shown: Puzzle[];
  tried?: Set<string>;
  filter: MineFilter;
  onKind: (k: MineFilter['kind']) => void;
  onPhase: (p: MineFilter['phase']) => void;
}) {
  const done = tried && shown.filter((p) => tried.has(p.id)).length;
  // the review method decides which kinds there are ("miss" is not one of lichess's)
  const kinds = KINDS.filter(([k]) => k === 'all' || k === filter.kind || all.some((p) => p.themes.includes(k)));
  return (
    <>
      <div className="setting">
        <div>
          <b>Progress</b>
          <small>From your newest {MY_PUZZLE_GAMES} reviewed games</small>
        </div>
        <span className="text-sm">
          {done === undefined ? '' : `${done.toLocaleString()} of ${shown.length.toLocaleString()} tried`}
        </span>
      </div>
      <div className="setting">
        <b>Kind</b>
        <Select value={filter.kind} onValueChange={(v) => onKind(v as MineFilter['kind'])}>
          <SelectTrigger aria-label="Kind of mistake">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {kinds.map(([k, label]) => (
              <SelectItem key={k} value={k}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="setting">
        <b>Phase</b>
        <Select value={filter.phase} onValueChange={(v) => onPhase(v as MineFilter['phase'])}>
          <SelectTrigger aria-label="Game phase">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PHASES.map(([k, label]) => (
              <SelectItem key={k} value={k}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </>
  );
}

/** Where an own-game puzzle comes from: "vs Name, 3 Mar 2026 · you played Qxb7". */
function FromGame({ from, className }: { from: NonNullable<Puzzle['from']>; className?: string }) {
  const known = from.partialDate !== 'none' && !Number.isNaN(Date.parse(from.playedAt));
  const game = [from.opponent && `vs ${from.opponent}`, known && dayLabel(from)].filter(Boolean).join(', ');
  return (
    <span className={cn('block text-sm text-muted-foreground', className)}>
      {game && `${game} · `}
      you played <b className="font-semibold text-foreground">{from.played}</b>
    </span>
  );
}

/** When a missed puzzle comes back, and a way to stop that. */
export function OnRepeat({ id }: { id: string }) {
  const card = usePuzzleCard(id);
  const now = useNow();
  if (!card || card.off === 'stopped') return null;
  return (
    <div className="mt-3 flex min-h-8 flex-wrap items-center gap-x-2.5 border-t border-border pt-2.5 text-sm text-muted-foreground">
      <Icon name="retry" size="sm" />
      {card.off
        ? 'You know this one now. It no longer comes back.'
        : isDue(card, now)
          ? 'Due for review again.'
          : `Comes back ${dueLabel(card, now)}.`}
      {!card.off && (
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => void stopRepeating(id)}>
          Don&apos;t repeat
        </Button>
      )}
    </div>
  );
}

type LineMove = { fen: string; uci: string; san: string };

/** A move off the line of the puzzle, as a branch to look at. */
function branchAt(p: Puzzle, m: { ply: number; uci: string }): { base: number; moves: LineMove[] } | undefined {
  const base = m.ply - 1;
  const fen = solutionFens(p)[base]?.fen;
  const [move] = fen ? pvToSan(fen, [m.uci]) : [];
  return move && { base, moves: [move] };
}

/** A run of line moves; `from` is the index in the whole line of the first one. */
function MoveRow({
  fen,
  moves,
  from,
  at,
  onPick,
}: {
  fen: string;
  moves: LineMove[];
  from: number;
  at: number;
  onPick: (i: number) => void;
}) {
  return (
    <div className="flex flex-wrap gap-0.5">
      {moves.map((m, j) => {
        const i = from + j;
        return (
          <button
            key={i}
            className={cn(
              'inline cursor-pointer rounded-sm border border-transparent bg-transparent px-1 py-0 font-medium hover:border-primary hover:bg-card',
              i === at && 'border-primary bg-card',
              i === 0 && 'text-muted-foreground',
            )}
            onClick={() => onPick(i)}
          >
            {moveNumber(fen, i, j === 0)}
            {m.san}
          </button>
        );
      })}
    </div>
  );
}

/** "1. " / "1... " prefix for the i-th move of the line, or "" mid-move-pair. */
function moveNumber(fen: string, i: number, first = false): string {
  const [, turn, , , , full] = fen.split(' ');
  const startPly = (Number(full) - 1) * 2 + (turn === 'b' ? 1 : 0);
  const ply = startPly + i;
  const n = Math.floor(ply / 2) + 1;
  if (ply % 2 === 0) return `${n}. `;
  return i === 0 || first ? `${n}… ` : '';
}

function PuzzleInfo({
  puzzle,
  canSave,
  analysis,
}: {
  puzzle: Puzzle;
  canSave: boolean;
  /** where the position on the board opens in the analysis board */
  analysis?: string;
}) {
  const saved = useSavedPuzzle(puzzle.id);
  const opening = puzzle.source === 'lichess' ? puzzleOpening(puzzle.openings) : undefined;
  const themes = puzzle.themes.filter((t) => t !== 'mine');
  return (
    <Card>
      <CardHeader>
        <div>
          <h2>{puzzle.source === 'mine' ? 'From your game' : `Puzzle ${puzzle.id}`}</h2>
          <p>
            {puzzle.source === 'mine' ? (
              puzzle.from && <FromGame from={puzzle.from} />
            ) : (
              <>
                Rating <b>{puzzle.rating}</b>
                {puzzle.plays > 0 && ` · played ${puzzle.plays.toLocaleString()} times`}
              </>
            )}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className={cn(saved && 'border-primary bg-accent text-primary')}
          onClick={() => void puzzleStore.setSaved(puzzle.id, !saved)}
          disabled={!canSave || saved === undefined}
          aria-pressed={Boolean(saved)}
          title={saved ? 'Take it off your saved puzzles' : 'Find it again in History, under Saved'}
        >
          <Icon name="bookmark" />
          {saved ? 'Saved' : 'Save puzzle'}
        </Button>
      </CardHeader>
      {themes.length > 0 && (
        <div className="mb-2.5 flex flex-wrap items-center gap-2">
          {themes.map((t) =>
            puzzle.source === 'lichess' ? (
              <Chip key={t} asChild>
                <Link to={`/puzzles/train/${t}`} title={themeInfo(t).desc}>
                  {themeInfo(t).name}
                </Link>
              </Chip>
            ) : (
              <Badge key={t} variant="tag">
                {themeInfo(t).name}
              </Badge>
            ),
          )}
        </div>
      )}
      {opening && (
        <p className="text-sm text-muted-foreground">
          Opening: <Link to={`/puzzles/train/opening:${opening.tag}`}>{opening.family}</Link>
          {opening.variation && `, ${opening.variation}`}
        </p>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
        {analysis && (
          <Button asChild variant="outline">
            <Link to={analysis}>
              <Icon name="analysis" />
              Open in analysis board
            </Link>
          </Button>
        )}
        {puzzle.gameUrl && (
          <Button asChild variant="outline">
            <a href={puzzle.gameUrl} target="_blank" rel="noreferrer noopener">
              <Icon name="ext" />
              Source game on lichess
            </a>
          </Button>
        )}
        {puzzle.gameId && (
          <Button asChild variant="outline">
            <Link to={`/game/${puzzle.gameId}/review?ply=${(puzzle.ply ?? 1) - 1}`}>
              <Icon name="review" />
              Open in review
            </Link>
          </Button>
        )}
      </div>
    </Card>
  );
}
