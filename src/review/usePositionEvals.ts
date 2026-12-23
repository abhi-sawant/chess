import { useEffect, useRef, useState } from 'react';
import type { ReviewPrefs } from '../engine/prefs';
import { createReviewEngine, reviewLimits } from '../engine/reviewEngine';
import { PositionQueue } from './analysis';
import { REVIEW_MULTIPV, type PlyAnalysis } from './types';

type Evals = ReadonlyMap<string, PlyAnalysis>;

/** Kept while the app is open, so coming back to the board doesn't evaluate everything again. */
let kept: { key: string; evals: Evals } = { key: '', evals: new Map() };

/**
 * Evaluates each of `fens` once, in that order, at the review depth: the same numbers a game review would give. One
 * engine of its own, next to the live engine. `prefs` (engine and depth) are read once.
 */
export function usePositionEvals(fens: string[], prefs: ReviewPrefs): { evals: Evals; error: string } {
  const [{ engine, depth }] = useState(prefs);
  const key = `${engine}|${depth}`;
  const [evals, setEvals] = useState<Evals>(() => (kept.key === key ? kept.evals : new Map()));
  const [error, setError] = useState('');
  const queueRef = useRef<PositionQueue | null>(null);

  useEffect(() => {
    if (kept.key !== key) kept = { key, evals: new Map() };
    const queue = new PositionQueue({
      open: async () => (await createReviewEngine(engine, true)).engine,
      opts: { depth, multipv: REVIEW_MULTIPV, ...reviewLimits(engine, depth) },
      has: (fen) => kept.evals.has(fen),
      onResult: (ply) => {
        kept = { key, evals: new Map(kept.evals).set(ply.fen, ply) };
        setEvals(kept.evals);
        setError('');
      },
      onError: (e) => setError(e.message || 'The engine could not start.'),
    });
    queueRef.current = queue;
    return () => {
      queue.dispose();
      queueRef.current = null;
    };
  }, [key, engine, depth]);

  useEffect(() => queueRef.current?.want(fens), [fens]);

  return { evals, error };
}
