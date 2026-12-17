import { describe, expect, it, vi } from 'vitest';
import type { Analyser } from '../engine/uci';
import { bookNodes, judgeTree, PositionQueue } from './analysis';
import { addLine, addMove, fromMoves, removeNode, ROOT, stepTo } from './tree';
import type { PlyAnalysis } from './types';

const ply = (fen: string, score: { cp?: number; mate?: number }, uci: string): PlyAnalysis => ({
  fen,
  lines: [{ multipv: 1, depth: 16, ...score, pv: [uci] }],
});

it('judgeTree judges main-line and variation moves once both positions are evaluated', () => {
  const a = addLine(fromMoves([]), ROOT, ['g2g4', 'e7e5', 'f2f3']);
  const b = addMove(a.tree, a.ids[1], 'f1g2')!;
  const evals = new Map<string, PlyAnalysis>();
  const put = (id: string, score: { cp?: number; mate?: number }, uci: string) => {
    const { fen } = b.tree.nodes[id];
    evals.set(fen, ply(fen, score, uci));
  };
  put(a.ids[1], { cp: -100 }, 'f1g2');
  expect(judgeTree(b.tree, evals).size).toBe(0);

  put(a.ids[2], { mate: -1 }, 'd8h4');
  put(b.id, { cp: -100 }, 'd7d5');
  const got = judgeTree(b.tree, evals);
  expect(got.get(a.ids[2])).toMatchObject({ cls: 'blunder', color: 'w', bestUci: 'f1g2' });
  expect(got.get(b.id)?.loss).toBe(0);
  // nothing changed: the same object, not judged again
  expect(judgeTree(b.tree, evals).get(b.id)).toBe(got.get(b.id));
});

it('bookNodes marks the moves on the way to a named position', () => {
  const r = addLine(fromMoves([]), ROOT, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'h7h5', 'h2h4', 'h8h6']);
  const book = bookNodes(r.tree);
  expect(book.has(r.ids[4])).toBe(true);
  expect(book.has(r.ids[7])).toBe(false);
  expect(book.has(ROOT)).toBe(false);
});

it('stepTo follows the line and switches between alternatives', () => {
  const a = addLine(fromMoves([]), ROOT, ['e2e4', 'e7e5']);
  const b = addMove(a.tree, ROOT, 'd2d4')!;
  expect(stepTo(b.tree, ROOT, 'End')).toBe(a.ids[1]);
  expect(stepTo(b.tree, a.ids[0], 'ArrowDown')).toBe(b.id);
  expect(stepTo(b.tree, b.id, 'ArrowDown')).toBe(a.ids[0]);
  expect(stepTo(b.tree, b.id, 'ArrowRight')).toBeUndefined();
  expect(removeNode(b.tree, a.ids[0]).nodes[ROOT].children).toEqual([b.id]);
});

describe('PositionQueue', () => {
  const [p0, p1, p2] = Object.values(addLine(fromMoves([]), ROOT, ['e2e4', 'e7e5']).tree.nodes).map((n) => n.fen);
  const answer = () => Promise.resolve({ lines: [], bestmove: null });

  function setup(analyse: Analyser['analyse']) {
    const done = new Map<string, PlyAnalysis>();
    const engine = { analyse: vi.fn(analyse), stop: vi.fn(), terminate: vi.fn() };
    const open = vi.fn(() => Promise.resolve<Analyser>(engine));
    const onError = vi.fn();
    const queue = new PositionQueue({
      open,
      opts: { depth: 10, multipv: 3 },
      has: (f) => done.has(f),
      onResult: (p) => done.set(p.fen, p),
      onError,
    });
    return { done, engine, open, onError, queue };
  }

  it('follows the newest order and evaluates each position once', async () => {
    const s = setup(answer);
    s.queue.want([p0, p1]);
    s.queue.want([p2, p0]);
    await vi.waitFor(() => expect(s.done.size).toBe(2));
    s.queue.want([p2, p0]);
    expect(s.engine.analyse.mock.calls.map((c) => c[0])).toEqual([p2, p0]);
    expect(s.open).toHaveBeenCalledTimes(1);
  });

  it('reports a failure and starts a new engine with the next request', async () => {
    let fail = true;
    const s = setup(() => (fail ? Promise.reject(new Error('crash')) : answer()));
    s.queue.want([p0]);
    await vi.waitFor(() => expect(s.onError).toHaveBeenCalled());
    fail = false;
    s.queue.want([p0]);
    await vi.waitFor(() => expect(s.done.size).toBe(1));
    expect(s.open).toHaveBeenCalledTimes(2);
  });

  it('delivers nothing after dispose', async () => {
    const s = setup(answer);
    s.queue.want([p0]);
    s.queue.dispose();
    await vi.waitFor(() => expect(s.engine.terminate).toHaveBeenCalled());
    expect(s.done.size).toBe(0);
  });
});
