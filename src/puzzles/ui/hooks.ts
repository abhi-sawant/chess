import { Chess } from 'chess.js';
import Dexie from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { db } from '../../db/schema';
import { uciToSan } from '../../review/buildReview';
import { soundForSan, useSounds } from '../../review/ui/useSounds';
import type { PuzzleMeta } from '../codec';
import { puzzlesFromGame } from '../fromGames';
import { playMove, playReply, startSolve, giveUp, retry, type MoveResult, type SolveState } from '../solve';
import { loadMeta } from '../source';
import type { Puzzle } from '../types';

/** undefined while loading, null when the database is not installed. */
export function usePuzzleMeta(): PuzzleMeta | null | undefined {
  const [meta, setMeta] = useState<PuzzleMeta | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void loadMeta().then((m) => {
      if (live) setMeta(m);
    });
    return () => {
      live = false;
    };
  }, []);
  return meta;
}

/** How many of the newest reviewed games feed the "from your games" puzzles. */
const MY_PUZZLE_GAMES = 300;

/** Puzzles built from the owner's reviewed games (newest games first). */
export function useMyPuzzles(): Puzzle[] | undefined {
  return useLiveQuery(async () => {
    // only the newest reviewed games: loading every review (tens of KB each) would not scale to a big library
    const ids = await db.gameFacts
      .where('[reviewed+playedAt]')
      .between([1, Dexie.minKey], [1, Dexie.maxKey])
      .reverse()
      .filter((f) => !!f.myColor)
      .limit(MY_PUZZLE_GAMES)
      .primaryKeys();
    const [reviews, games] = await Promise.all([db.reviews.bulkGet(ids), db.games.bulkGet(ids)]);
    const out: Puzzle[] = [];
    const pairs = ids.map((_, i) => ({ r: reviews[i], g: games[i] })).filter((x) => x.r && x.g);
    for (const { r, g } of pairs) {
      try {
        out.push(...puzzlesFromGame(g!, r!));
      } catch {
        /* skip broken review */
      }
    }
    return out;
  }, []);
}

const sanSound = (fen: string, uci: string) => {
  const san = uciToSan(fen, uci);
  return san ? soundForSan(san) : 'move';
};

export interface Solver {
  state?: SolveState;
  /** position shown before the setup move is played */
  fen: string;
  play: (uci: string) => MoveResult | undefined;
  retry: () => void;
  giveUp: () => void;
}

/**
 * Drives one puzzle: shows the start position, plays the setup move after `setupDelay`, checks the
 * solver's moves and plays the replies. `onResult` fires for every solver move.
 */
export function useSolver(
  puzzle: Puzzle | undefined,
  o: { sounds: boolean; setupDelay?: number; replyDelay?: number; onResult?: (r: MoveResult, s: SolveState) => void },
): Solver {
  const [state, setState] = useState<SolveState>();
  const soundFn = useSounds(o.sounds);
  const soundRef = useRef(soundFn);
  const sound = useCallback((k: Parameters<typeof soundFn>[0]) => soundRef.current(k), []);
  const onResult = useRef(o.onResult);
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

  useEffect(() => {
    setState(undefined);
    window.clearTimeout(timer.current);
    if (!puzzle) return;
    timer.current = window.setTimeout(() => {
      const s = startSolve(puzzle);
      setState(s);
      sound(sanSound(puzzle.fen, puzzle.moves[0]));
    }, setupDelay);
    return () => window.clearTimeout(timer.current);
  }, [puzzle, setupDelay, sound]);

  const play = useCallback(
    (uci: string) => {
      const s = stateRef.current;
      if (!s || s.status !== 'play' || s.pending) return undefined;
      const { state: next, result } = playMove(s, uci);
      stateRef.current = next;
      setState(next);
      if (result === 'wrong') sound('wrong');
      else if (result === 'solved') {
        sound(sanSound(s.fen, uci));
        window.setTimeout(() => sound('correct'), 120);
      } else sound(sanSound(s.fen, uci));
      onResult.current?.(result, next);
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
      return result;
    },
    [sound, replyDelay],
  );

  return {
    state,
    fen: state?.fen ?? puzzle?.fen ?? new Chess().fen(),
    play,
    retry: useCallback(() => setState((s) => (s ? retry(s) : s)), []),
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
