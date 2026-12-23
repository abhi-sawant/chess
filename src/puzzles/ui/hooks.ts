import { Chess } from 'chess.js';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { uciToSan } from '../../review/buildReview';
import { soundForSan, useSounds } from '../../review/ui/useSounds';
import type { Verdict } from '../../review/retry';
import type { PuzzleMeta } from '../codec';
import { askEngine, needsEngine, type Probe } from '../judge';
import { playMove, playReply, startSolve, giveUp, retry, type MoveResult, type SolveState } from '../solve';
import { loadMeta } from '../source';
import type { Puzzle } from '../types';

const metaUsers = new Set<() => void>();
/** Looks for the puzzle data again, on everything that shows it. */
export const retryMeta = () => {
  for (const again of [...metaUsers]) again();
};

/** undefined while loading, null when there is no database (source.ts `metaProblem` says why). */
export function usePuzzleMeta(): PuzzleMeta | null | undefined {
  const [meta, setMeta] = useState<PuzzleMeta | null | undefined>(undefined);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    const again = () => {
      setMeta(undefined);
      setTries((n) => n + 1);
    };
    metaUsers.add(again);
    return () => {
      metaUsers.delete(again);
    };
  }, []);
  useEffect(() => {
    let live = true;
    void loadMeta().then((m) => {
      if (live) setMeta(m);
    });
    return () => {
      live = false;
    };
  }, [tries]);
  return meta;
}

const sanSound = (fen: string, uci: string) => {
  const san = uciToSan(fen, uci);
  return san ? soundForSan(san) : 'move';
};

export interface Solver {
  state?: SolveState;
  /** position shown before the setup move is played */
  fen: string;
  /** `probe` asks the engine about a move that only it can judge (judge.ts); the result then comes later */
  play: (uci: string, probe?: Probe) => void;
  /** the move the engine is being asked about */
  checking?: string;
  giveUp: () => void;
}

/**
 * Drives one puzzle: shows the start position, plays the setup move after `setupDelay`, checks the
 * solver's moves and plays the replies. `onResult` fires for every solver move. `resume` picks a puzzle up where it
 * was left instead of starting it.
 */
export function useSolver(
  puzzle: Puzzle | undefined,
  o: {
    sounds: boolean;
    setupDelay?: number;
    replyDelay?: number;
    onResult?: (r: MoveResult, s: SolveState, uci: string) => void;
    /** a wrong move is taken back at once, to try again */
    again?: boolean;
    resume?: SolveState;
  },
): Solver {
  const [state, setState] = useState<SolveState>();
  const soundFn = useSounds(o.sounds);
  const soundRef = useRef(soundFn);
  const sound = useCallback((k: Parameters<typeof soundFn>[0]) => soundRef.current(k), []);
  const onResult = useRef(o.onResult);
  /** a question to the engine counts only while the position is still the one it was asked in */
  const [check, setCheck] = useState<{ state: SolveState; uci: string }>();
  const checkRef = useRef(check);
  const stateRef = useRef(state);
  // Latest values for the stable callbacks and timers below.
  useLayoutEffect(() => {
    soundRef.current = soundFn;
    onResult.current = o.onResult;
  });
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);
  const timer = useRef<number>(undefined);
  const setupDelay = o.setupDelay ?? 500;
  const replyDelay = o.replyDelay ?? 350;
  const { resume, again } = o;

  useEffect(() => {
    setState(resume);
    window.clearTimeout(timer.current);
    if (!puzzle || resume) return;
    timer.current = window.setTimeout(() => {
      const s = startSolve(puzzle);
      setState(s);
      sound(sanSound(puzzle.fen, puzzle.moves[0]));
    }, setupDelay);
    return () => window.clearTimeout(timer.current);
  }, [puzzle, resume, setupDelay, sound]);

  const play = useCallback(
    (uci: string, probe?: Probe) => {
      const s = stateRef.current;
      if (!s || s.status !== 'play' || s.pending || checkRef.current?.state === s) return;
      const settle = (verdict?: Verdict) => {
        const { state: next, result } = playMove(s, uci, verdict);
        stateRef.current = again ? retry(next) : next;
        setState(stateRef.current);
        if (result === 'wrong') sound('wrong');
        else if (result === 'solved') {
          sound(sanSound(s.fen, uci));
          window.setTimeout(() => sound('correct'), 120);
        } else if (result === 'correct') sound(sanSound(s.fen, uci));
        onResult.current?.(result, next, uci);
        if (result === 'correct') {
          timer.current = window.setTimeout(() => {
            const cur = stateRef.current;
            if (!cur?.pending) return;
            sound(sanSound(cur.fen, cur.pending));
            const r = playReply(cur);
            stateRef.current = r;
            setState(r);
          }, replyDelay);
        }
      };
      if (probe && needsEngine(s, uci)) {
        const asked = { state: s, uci };
        checkRef.current = asked;
        setCheck(asked);
        void askEngine(s, uci, probe).then((verdict) => {
          if (checkRef.current !== asked) return;
          checkRef.current = undefined;
          setCheck(undefined);
          if (stateRef.current === s) settle(verdict);
        });
        return;
      }
      settle();
    },
    [sound, replyDelay, again],
  );

  return {
    state,
    fen: state?.fen ?? puzzle?.fen ?? new Chess().fen(),
    play,
    checking: check && check.state === state ? check.uci : undefined,
    giveUp: useCallback(() => {
      window.clearTimeout(timer.current);
      setState((s) => (s ? giveUp(s) : s));
    }, []),
  };
}

/** Wrong-move board marks: the attempted move in red, shown briefly. */
export function useFlash(ms = 700): [string | undefined, (uci: string) => void] {
  const [flash, setFlash] = useState<string>();
  const t = useRef<number>(undefined);
  const show = useCallback(
    (uci: string) => {
      setFlash(uci);
      window.clearTimeout(t.current);
      t.current = window.setTimeout(() => setFlash(undefined), ms);
    },
    [ms],
  );
  useEffect(() => () => window.clearTimeout(t.current), []);
  return [flash, show];
}
