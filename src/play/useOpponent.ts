import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { createEngine } from '../engine/createEngine';
import { sideToMove } from '../engine/parse';
import type { UciEngine } from '../engine/uci';
import { askTwice, usePageVisible } from '../review/useLiveEngine';
import type { Level, PlayState } from './play';

/** The engine answers no sooner than this, so that its move can be followed. */
const REPLY_MS = 500;
/** How long it thinks. A limited engine picks its move early, so more time would not make it stronger. */
const thinkMs = (level: Level) => (level === 0 ? 1200 : 600);
/** What a forced mate counts for in centipawns. */
const MATE_CP = 10_000;

/**
 * The engine on the other side of the board: one single-thread Lite worker, started for its first move and gone with
 * the page. While `on` it is its turn in `state`, and `onMove` gets its move; it rests while the tab is hidden.
 */
export function useOpponent(
  on: boolean,
  state: PlayState,
  level: Level,
  onMove: (state: PlayState, uci: string, cp?: number) => void,
) {
  const [error, setError] = useState('');
  const [again, setAgain] = useState(0);
  const visible = usePageVisible();
  const engine = useRef<Promise<UciEngine> | null>(null);
  const gone = useRef(false);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      void engine.current?.then(
        (e) => e.terminate(),
        () => undefined,
      );
      engine.current = null;
    };
  }, []);

  const moved = useEffectEvent(onMove);
  useEffect(() => {
    if (!on || !visible) return;
    let cancelled = false;
    let running: UciEngine | undefined;
    const from = Date.now();
    const open = () =>
      (engine.current ??= createEngine('lite', 16).then((r) => {
        // the page was left while it loaded
        if (gone.current) r.engine.terminate();
        return r.engine;
      }));
    const drop = (e: UciEngine) => {
      e.terminate();
      engine.current = null;
      return Promise.resolve(!cancelled);
    };
    const ask = async (e: UciEngine) => {
      if (cancelled) return undefined;
      // its first move: nothing learned in the game before counts
      if (state.moves.length < 2) await e.newGame();
      if (cancelled) return undefined;
      running = e;
      const r = await e.analyse(state.start, {
        moves: state.moves.map((m) => m.uci),
        movetimeMs: thinkMs(level),
        elo: level || undefined,
      });
      running = undefined;
      return r;
    };
    void askTwice(open, ask, drop).then(
      async (r) => {
        const wait = REPLY_MS - (Date.now() - from);
        if (wait > 0) await new Promise((done) => setTimeout(done, wait));
        if (cancelled || !r) return;
        if (!r.bestmove) {
          setError('The engine found no move.');
          return;
        }
        // it may have failed before, and answered now that the tab is back
        setError('');
        const top = r.lines.at(0);
        const white = top && (top.mate !== undefined ? Math.sign(top.mate) * MATE_CP : top.cp);
        const turn = sideToMove(state.moves.at(-1)?.fen ?? state.start);
        moved(state, r.bestmove, white === undefined ? undefined : turn === 'w' ? white : -white);
      },
      (e: Error) => {
        engine.current = null;
        if (!cancelled) setError(e.message || 'The engine failed to start.');
      },
    );
    return () => {
      cancelled = true;
      running?.stop();
    };
  }, [on, visible, state, level, again]);

  return {
    error,
    retry: () => {
      setError('');
      setAgain((n) => n + 1);
    },
  };
}
