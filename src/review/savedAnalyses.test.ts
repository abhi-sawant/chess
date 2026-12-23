import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChessDB } from '../db/schema';
import { emptyAnalysis, type SavedAnalysis } from './analysis';
import {
  adoptOldKept,
  deleteAnalysis,
  MAX_AUTO,
  meet,
  movesOf,
  nameFor,
  onBoard,
  saveAs,
  setAside,
  writeBoard,
} from './savedAnalyses';
import { addLine, ROOT } from './tree';

const store = new ChessDB('analyses-test');
afterEach(async () => {
  vi.unstubAllGlobals();
  await store.analyses.clear();
});
const analysis = (...ucis: string[]): SavedAnalysis => {
  const { tree, ids } = addLine(emptyAnalysis().tree, ROOT, ucis);
  return { tree, nodeId: ids.at(-1) ?? ROOT, shapes: {} };
};
const names = async () => (await store.analyses.orderBy('updatedAt').toArray()).map((r) => r.name);

describe('saved analyses', () => {
  it('names one after its players or its opening', () => {
    const a = analysis('e2e4', 'c7c5', 'a2a3', 'h7h6');
    expect(nameFor(a)).toMatch(/^Sicilian Defense/);
    expect(nameFor({ ...a, tags: { White: 'Anna', Black: 'Ben' } })).toBe('Anna vs Ben');
    expect(nameFor({ ...a, tags: { White: '?', Black: '?' } })).toMatch(/^Sicilian/);
    expect(nameFor(emptyAnalysis('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'))).toBe('Position');
    expect([movesOf(a), movesOf(analysis('e2e4')), movesOf(emptyAnalysis())]).toEqual([2, 1, 0]);
  });

  it('saves, writes what changes, and renames in place', async () => {
    const a = analysis('e2e4');
    const saved = await saveAs(a, 'Mine', store);
    const longer = { ...analysis('e2e4', 'e7e5'), saved };
    expect(await writeBoard(longer, store)).toBeTruthy();
    // the same content again, or only another place in it, is no change to sync
    expect(await writeBoard({ ...longer, nodeId: ROOT, shapes: { [ROOT]: [] } }, store)).toBeUndefined();
    expect(await saveAs(longer, 'Renamed', store)).toBe(saved);
    const rows = await store.analyses.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Renamed', tree: longer.tree });
    // a deleted one doesn't come back by itself
    const back = await deleteAnalysis(rows[0], store);
    expect(await writeBoard({ ...a, saved }, store)).toBeUndefined();
    expect(await names()).toEqual([]);
    await back();
    expect(await names()).toEqual(['Renamed']);
  });

  it('sets aside only what isn’t stored, the last few, and never drops a named one', async () => {
    const saved = await saveAs(analysis('e2e4'), 'Mine', store);
    expect(await setAside([{ ...analysis('e2e4'), saved }], store)).toEqual([]);
    const ids: string[] = [];
    for (let i = 0; i < MAX_AUTO + 2; i++) {
      ids.push(...(await setAside([analysis('d2d4')], store)));
      await new Promise((r) => setTimeout(r, 2));
    }
    const left = await store.analyses.toArray();
    expect(
      left
        .filter((r) => r.auto)
        .map((r) => r.id)
        .sort(),
    ).toEqual(ids.slice(-MAX_AUTO).sort());
    expect(left.some((r) => r.id === saved)).toBe(true);
    // a name makes it the user's own
    await saveAs({ ...analysis('d2d4'), saved: ids.at(-1) }, 'Kept', store);
    expect((await store.analyses.get(ids.at(-1)!))!.auto).toBeUndefined();
  });

  it('meets a change from elsewhere', async () => {
    const saved = await saveAs(analysis('e2e4', 'e7e5'), 'Mine', store);
    const row = (await store.analyses.get(saved))!;
    const same = onBoard(row);
    expect(meet(analysis('e2e4'), undefined, undefined)).toEqual({ do: 'nothing' });
    expect(meet(same, row, undefined)).toEqual({ do: 'nothing' });
    expect(meet(same, undefined, undefined)).toEqual({ do: 'detach' });
    const shorter = { ...analysis('e2e4'), saved };
    // this board's own last write: what is on the board is newer
    expect(meet(shorter, row, row.updatedAt)).toEqual({ do: 'nothing' });
    expect(meet(shorter, row, undefined)).toMatchObject({
      do: 'take',
      loses: false,
      state: { nodeId: shorter.nodeId },
    });
    expect(meet({ ...analysis('d2d4'), saved }, row, undefined)).toMatchObject({ do: 'take', loses: true });
  });

  it('takes in what an older version kept', async () => {
    const kept = new Map([['chess-stats:analysis-kept', JSON.stringify([analysis('d2d4'), analysis('e2e4')])]]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => kept.set(k, v),
      removeItem: (k: string) => kept.delete(k),
    });
    await adoptOldKept(store);
    await adoptOldKept(store);
    expect((await store.analyses.toArray()).map((r) => r.auto)).toEqual([true, true]);
    expect(kept.size).toBe(0);
  });
});
