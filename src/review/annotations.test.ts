import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Annotation } from '../db/schema';
import { hasNotes, noteChange, type NoteChange, type Notes, NotesSaver, sameNotes, SAVE_DELAY_MS } from './annotations';
import { addMove, fromMoves, removeNode, setComment } from './tree';

const bare = (): Notes => ({ tree: fromMoves(['e4', 'e5']), shapes: {} });
const commented = (text = 'mine'): Notes => ({ tree: setComment(bare().tree, 'm1', text), shapes: {} });
const AT = '2026-01-02T00:00:00.000Z';

describe('is there anything to save?', () => {
  it('nothing for a game just opened, with or without notes', () => {
    expect(noteChange('g', bare(), bare(), AT)).toBeNull();
    // a fresh copy, as the database gives it
    expect(noteChange('g', commented(), structuredClone(commented()), AT)).toBeNull();
  });

  it('an empty list of drawings, the same comment again, or a move added and removed is no edit', () => {
    expect(noteChange('g', bare(), { ...bare(), shapes: { m1: [] } }, AT)).toBeNull();
    const saved = commented();
    expect(noteChange('g', saved, { ...saved, tree: setComment(saved.tree, 'm1', 'mine') }, AT)).toBeNull();
    const added = addMove(saved.tree, 'm1', 'c7c5')!;
    expect(noteChange('g', saved, { ...saved, tree: removeNode(added.tree, added.id) }, AT)).toBeNull();
  });

  it('writes a comment, a variation or a drawing, and deletes only notes that were there', () => {
    const now = commented();
    expect(noteChange('g', bare(), now, AT)).toEqual({ type: 'put', row: { gameId: 'g', ...now, updatedAt: AT } });
    const variation = { ...bare(), tree: addMove(bare().tree, 'm1', 'c7c5')!.tree };
    expect(noteChange('g', bare(), variation, AT)?.type).toBe('put');
    const drawn: Notes = { ...bare(), shapes: { m0: [{ from: 'e2', to: 'e4', brush: 'green' }] } };
    expect(noteChange('g', bare(), drawn, AT)?.type).toBe('put');
    expect(noteChange('g', drawn, bare(), AT)).toEqual({ type: 'delete' });
    expect([hasNotes(bare()), hasNotes(drawn)]).toEqual([false, true]);
    expect(sameNotes(now, commented('other'))).toBe(false);
  });
});

it('a game whose PGN has notes keeps an empty row once they are all removed, so they don’t come back', () => {
  // nothing until there is an edit
  expect(noteChange('g', commented(), commented(), AT, true)).toBeNull();
  expect(noteChange('g', commented(), bare(), AT, true)).toEqual({
    type: 'put',
    row: { gameId: 'g', ...bare(), updatedAt: AT },
  });
});

describe('NotesSaver', () => {
  let written: NoteChange[];
  const saver = (saved: Notes, stamp = '') => new NotesSaver('g', saved, stamp, (c) => written.push(c));
  beforeEach(() => {
    written = [];
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('never writes without an edit, not even when the page is left', () => {
    const s = saver(commented(), AT);
    s.update(structuredClone(commented()));
    vi.advanceTimersByTime(SAVE_DELAY_MS * 2);
    s.flush();
    expect(written).toEqual([]);
  });

  it('saves a burst of edits once, after a pause', () => {
    const s = saver(bare());
    s.update(commented('a'));
    vi.advanceTimersByTime(SAVE_DELAY_MS - 1);
    s.update(commented('ab'));
    vi.advanceTimersByTime(SAVE_DELAY_MS - 1);
    expect(written).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(written).toHaveLength(1);
    s.flush();
    expect(written).toHaveLength(1);
  });

  it('leaving writes the waiting edit at once, and only once', () => {
    const s = saver(bare());
    s.update(commented());
    s.flush();
    expect(written.map((c) => c.type)).toEqual(['put']);
    vi.advanceTimersByTime(SAVE_DELAY_MS * 2);
    expect(written).toHaveLength(1);
  });

  it('takes over newer notes from another device, but not over an unsaved edit or from an older copy', () => {
    const row = (text: string, updatedAt: string): Annotation => ({ gameId: 'g', ...commented(text), updatedAt });
    const s = saver(commented('old'), AT);
    expect(s.adopt(row('older', '2026-01-01T00:00:00.000Z'))).toBeNull();
    expect(s.adopt(row('new', '2026-01-03T00:00:00.000Z'))?.tree.nodes.m1.comment).toBe('new');
    s.flush();
    expect(written).toEqual([]);
    s.update(commented('edited'));
    expect(s.adopt(row('newer', '2999-01-01T00:00:00.000Z'))).toBeNull();
    s.flush();
    expect(written).toHaveLength(1);
  });
});
