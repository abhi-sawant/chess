import { describe, expect, it } from 'vitest';
import { readPrefs, restorePrefs } from './backupPrefs';
import { emptyAnalysis } from './review/analysis';

function store(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}
const board = (n: number) => {
  const a = emptyAnalysis();
  for (let i = 1; i < n; i++) a.tree.nodes[`n${i}`] = a.tree.nodes.m0;
  return JSON.stringify(a);
};

describe('preferences in the backup', () => {
  const full = {
    'chess-stats:review-ui': JSON.stringify({ sounds: false, arrows: false, lichessToken: 'lip_secret' }),
    'chess-stats:account': JSON.stringify({ token: 'secret' }),
    'chess-stats:review-speed': '{}',
    'chess-stats:theme': 'dark',
    'chess-stats:analysis': board(3),
  };

  it('hold neither the sign-in nor the Lichess token', () => {
    const saved = readPrefs(store(full));
    expect(Object.keys(saved).sort()).toEqual(['chess-stats:analysis', 'chess-stats:review-ui', 'chess-stats:theme']);
    expect(JSON.stringify(saved)).not.toContain('secret');
  });

  it('fill in what was never set, and change nothing that was', () => {
    const fresh = store();
    expect(restorePrefs(readPrefs(store(full)), fresh)).toBe(true);
    expect(fresh.getItem('chess-stats:theme')).toBe('dark');
    expect(fresh.getItem('chess-stats:analysis')).toBe(board(3));

    const used = store({
      'chess-stats:theme': 'light',
      'chess-stats:review-ui': JSON.stringify({ sounds: true, lichessToken: 'mine' }),
      'chess-stats:analysis': board(2),
    });
    restorePrefs(readPrefs(store(full)), used);
    expect(used.getItem('chess-stats:theme')).toBe('light');
    expect(JSON.parse(used.getItem('chess-stats:review-ui')!)).toEqual({
      sounds: true,
      arrows: false,
      lichessToken: 'mine',
    });
    expect(used.getItem('chess-stats:analysis')).toBe(board(2));
  });

  it('never replace a set-up position, a comment or a drawing, and save them too', () => {
    const [position, comment, drawing] = [
      emptyAnalysis('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'),
      emptyAnalysis(),
      emptyAnalysis(),
    ];
    comment.tree.nodes.m0.comment = 'Plan';
    drawing.shapes = { m0: [{ from: 'e2', to: 'e4' }] as never };
    for (const work of [position, comment, drawing].map((a) => JSON.stringify(a))) {
      const mine = store({ 'chess-stats:analysis': work });
      expect(readPrefs(mine)['chess-stats:analysis']).toBe(work);
      restorePrefs({ 'chess-stats:analysis': board(3) }, mine);
      expect(mine.getItem('chess-stats:analysis')).toBe(work);
    }
    expect(readPrefs(store({ 'chess-stats:analysis': board(1) }))).toEqual({});
  });

  it('put the endgame results of both together', () => {
    const r = (tries: number, done: boolean, at: string) => ({ tries, done, at });
    const saved = readPrefs(
      store({
        'chess-stats:play': JSON.stringify({ level: 1900, results: { a: r(1, true, '1'), b: r(2, false, '3') } }),
      }),
    );
    const here = store({
      'chess-stats:play': JSON.stringify({ level: 1500, results: { a: r(4, false, '2'), c: r(1, true, '4') } }),
    });
    const fresh = store();
    expect(restorePrefs(saved, fresh)).toBe(true);
    expect(fresh.getItem('chess-stats:play')).toBe(saved['chess-stats:play']);
    restorePrefs(saved, here);
    const joined = {
      level: 1500,
      results: { a: r(4, true, '2'), b: r(2, false, '3'), c: r(1, true, '4') },
    };
    expect(JSON.parse(here.getItem('chess-stats:play')!)).toEqual(joined);
    // a second time changes nothing
    expect(restorePrefs(saved, here)).toBe(false);
    restorePrefs({ 'chess-stats:play': '{"results":{"x":5,"y":null}}' }, here);
    expect(JSON.parse(here.getItem('chess-stats:play')!)).toEqual(joined);
  });

  it('ignore keys and values that are not preferences', () => {
    const s = store();
    const bad = { 'chess-stats:account': '{"token":"x"}', other: 'x', 'chess-stats:review-ui': '[', a: 5 };
    expect(restorePrefs(bad, s)).toBe(false);
    expect(restorePrefs(null, s)).toBe(false);
    expect(s.m.size).toBe(0);
  });
});
