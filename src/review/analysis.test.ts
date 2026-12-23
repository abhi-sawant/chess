import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Analyser } from '../engine/uci';
import { addedSince, bookNodes, emptyAnalysis, hasWork, judgeTree, openPosition, PositionQueue } from './analysis';
import { analysisHref, linkedFen } from './analysisLink';
import { emptySetup } from './setup';
import { addLine, addMove, fromMoves, removeNode, ROOT, setComment, stepTo, type MoveTree } from './tree';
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

it('hasWork tells an analysis worth an undo from an untouched board', () => {
  const none = emptyAnalysis();
  expect(hasWork(none)).toBe(false);
  expect(hasWork({ ...none, tree: addMove(none.tree, ROOT, 'e2e4')!.tree })).toBe(true);
  expect(hasWork({ ...none, shapes: { [ROOT]: [] } })).toBe(false);
  expect(hasWork({ ...none, shapes: { [ROOT]: [{ from: 'e2', to: 'e4', color: 'green' }] as never } })).toBe(true);
  expect(hasWork(emptyAnalysis('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'))).toBe(true);
});

it('openPosition goes to the position where the analysis has it, and starts a new one otherwise', () => {
  const line = addLine(fromMoves([]), ROOT, ['e2e4', 'e7e5']);
  const a = { ...emptyAnalysis(), tree: line.tree };
  const there = openPosition(a, line.tree.nodes[line.ids[0]].fen);
  expect(there).toEqual({ found: true, state: { ...a, nodeId: line.ids[0] } });
  const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
  expect(openPosition(a, fen)).toEqual({ found: false, state: emptyAnalysis(fen) });
  expect(linkedFen(new URL(`http://x${analysisHref(fen, 'black')}`).searchParams.get('fen')!)).toBe(fen);
});

it('addedSince finds what an undo would throw away', () => {
  const line = addLine(fromMoves([]), ROOT, ['e2e4', 'e7e5']);
  const before = { ...emptyAnalysis(), tree: line.tree };
  const deleted = { ...before, tree: removeNode(line.tree, line.ids[1]) };
  expect(addedSince(before, emptyAnalysis())).toBe(false);
  expect(addedSince(before, deleted)).toBe(false);
  expect(addedSince(before, { ...deleted, tree: addMove(deleted.tree, line.ids[0], 'c7c5')!.tree })).toBe(true);
  // after New the ids start again, so another move can have the id of an old one
  expect(addedSince(before, { ...before, tree: addMove(fromMoves([]), ROOT, 'd2d4')!.tree })).toBe(true);
  expect(addedSince(before, { ...deleted, tree: setComment(deleted.tree, line.ids[0], 'sharp') })).toBe(true);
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

describe('the saved analysis in two tabs', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  /** Two loads of the module over one localStorage: what each tab has. */
  async function tabs() {
    const store = new Map<string, string>();
    const writes: string[] = [];
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        writes.push(k);
        store.set(k, v);
      },
      removeItem: (k: string) => store.delete(k),
    });
    const a = await import('./analysis');
    vi.resetModules();
    const b = await import('./analysis');
    return { a, b, writes };
  }
  const play = (s: { tree: MoveTree; nodeId: string }, uci: string) => {
    const r = addMove(s.tree, s.nodeId, uci)!;
    return { tree: r.tree, nodeId: r.id };
  };

  it('keeps the position being set up over a reload', async () => {
    const { a, b } = await tabs();
    expect(b.loadSetup()).toBeNull();
    // it may be unfinished
    const s = { ...emptySetup(), pieces: { a1: 'K' }, turn: 'b' as const };
    a.saveSetup(s);
    expect(b.loadSetup()).toEqual(s);
    a.saveSetup(null);
    expect(b.loadSetup()).toBeNull();
  });

  it('keeps the analysis a link replaced until it is taken back', async () => {
    const { a, b } = await tabs();
    expect(b.loadKept()).toEqual([]);
    const mine = { ...emptyAnalysis(), ...play(emptyAnalysis(), 'e2e4') };
    const next = { ...emptyAnalysis(), ...play(emptyAnalysis(), 'd2d4') };
    // a second link must not take the place of the first analysis
    a.saveKept([next, mine]);
    expect(b.loadKept()).toEqual([next, mine]);
    a.saveKept([]);
    expect(b.loadKept()).toEqual([]);
  });

  it('keeps the newest analyses when there are too many or the storage is full', async () => {
    const { a, b } = await tabs();
    const list = ['e2e4', 'd2d4', 'c2c4', 'g1f3', 'b2b3', 'g2g3', 'f2f4'].map((uci) => ({
      ...emptyAnalysis(),
      ...play(emptyAnalysis(), uci),
    }));
    expect(a.saveKept(list)).toEqual(list.slice(0, 5));
    const setItem = localStorage.setItem.bind(localStorage);
    const room = JSON.stringify(list.slice(0, 2)).length;
    localStorage.setItem = (k: string, v: string) => {
      if (v.length > room) throw new Error('QuotaExceededError');
      setItem(k, v);
    };
    expect(a.saveKept(list)).toEqual(list.slice(0, 2));
    expect(b.loadKept()).toEqual(list.slice(0, 2));
  });

  it('stepping in an old tab does not write over newer moves', async () => {
    const { a, b, writes } = await tabs();
    let mine = { ...a.loadAnalysis(), nodeId: ROOT };
    a.saveAnalysis((mine = { ...mine, ...play(mine, 'e2e4') }));
    const old = b.loadAnalysis();
    a.saveAnalysis({ ...mine, ...play(mine, 'e7e5') });
    writes.length = 0;
    b.saveAnalysis({ ...old, nodeId: ROOT });
    expect(writes).toEqual(['chess-stats:analysis-at']);
    expect(Object.keys(a.loadAnalysis().tree.nodes)).toHaveLength(3);
    // the position is remembered all the same
    expect(a.loadAnalysis().nodeId).toBe(ROOT);
  });

  it('a tab takes over what another one saved, at its own position', async () => {
    const { a, b } = await tabs();
    let mine = a.loadAnalysis();
    a.saveAnalysis((mine = { ...mine, ...play(mine, 'e2e4') }));
    const other = b.loadAnalysis();
    expect(b.changedElsewhere(other.nodeId)).toBeUndefined();
    a.saveAnalysis({ ...mine, ...play(mine, 'e7e5') });
    const taken = b.changedElsewhere(other.nodeId)!;
    expect(Object.keys(taken.tree.nodes)).toHaveLength(3);
    expect(taken.nodeId).toBe(other.nodeId);
    expect(b.changedElsewhere(other.nodeId)).toBeUndefined();
    // the first tab's own save is no news to it
    expect(a.changedElsewhere(ROOT)).toBeUndefined();
  });
});
