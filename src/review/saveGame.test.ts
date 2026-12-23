import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, getUsernames } from '../db/schema';
import { emptyAnalysis, type SavedAnalysis } from './analysis';
import { readPaste } from './pgnImport';
import { formError, gamePgn, notAGame, saveGame, startForm, timeTag, type GameForm } from './saveGame';
import { addLine, addMove, ROOT, setComment } from './tree';

const TODAY = new Date(2026, 11, 3, 12);
const analysis = (...ucis: string[]): SavedAnalysis => {
  const { tree, ids } = addLine(emptyAnalysis().tree, ROOT, ucis);
  return { tree, nodeId: ids.at(-1) ?? ROOT, shapes: {} };
};
const pasted = (pgn: string): SavedAnalysis => {
  const { tree, shapes, tags } = readPaste(pgn);
  return { tree, nodeId: ROOT, shapes, tags };
};
const me = [
  { platform: 'chesscom' as const, name: 'online' },
  { platform: 'other' as const, name: 'Real Name' },
];

describe('the form', () => {
  it('starts with your name, today and a result the board shows', () => {
    expect(startForm(analysis('e2e4'), me, TODAY)).toEqual({
      me: 'white',
      white: 'Real Name',
      black: '',
      result: '',
      date: '2026-12-03',
      time: '',
    });
    expect(startForm(analysis('f2f3', 'e7e5', 'g2g4', 'd8h4'), [], TODAY)).toMatchObject({ white: '', result: '0-1' });
  });
  it('starts with the tags of a pasted game', () => {
    const a = pasted(
      '[White "Anna"]\n[Black "ONLINE"]\n[Date "2020.05.06"]\n[TimeControl "5400+30"]\n\n1. e4 e5 1/2-1/2',
    );
    expect(startForm({ ...a, tags: { ...a.tags, Result: '1/2-1/2' } }, me, TODAY)).toEqual({
      me: 'black',
      white: 'Anna',
      black: 'ONLINE',
      result: '1/2-1/2',
      date: '2020-05-06',
      time: '90+30',
    });
  });
  it('says what is missing', () => {
    const ok: GameForm = { me: 'white', white: 'Me', black: '', result: '1-0', date: '', time: '' };
    expect(formError(ok)).toBeUndefined();
    expect(formError({ ...ok, white: ' ' })).toMatch(/your name/);
    expect(formError({ ...ok, me: 'none', white: '' })).toBeUndefined();
    expect(formError({ ...ok, black: 'me' })).toMatch(/same name/);
    expect(formError({ ...ok, result: '' })).toMatch(/result/);
    expect(formError({ ...ok, time: 'long' })).toMatch(/minutes/);
    expect(['90+30', '15', ' 3 + 2 ', '0.5', '0', 'x'].map(timeTag)).toEqual([
      '5400+30',
      '900',
      '180+2',
      '30',
      undefined,
      undefined,
    ]);
  });
  it('needs moves from the normal start', () => {
    expect(notAGame(analysis('e2e4'))).toBeUndefined();
    expect(notAGame(emptyAnalysis())).toMatch(/moves/);
    expect(notAGame(emptyAnalysis('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'))).toMatch(/starting position/);
  });
  it('keeps the tags that were not changed', () => {
    const a = pasted(
      '[White "A"]\n[Black "B"]\n[UTCDate "2020.05.06"]\n[UTCTime "10:00:00"]\n[TimeControl "1/259200"]\n\n1. e4 *',
    );
    const start = startForm(a, [], TODAY);
    expect(gamePgn(a, { ...start, result: '1-0' }, start)).toMatch(/\[UTCTime "10:00:00"\][\s\S]*1\/259200/);
    const moved = gamePgn(a, { ...start, result: '1-0', date: '2021-01-02' }, start);
    expect(moved).toContain('[Date "2021.01.02"]');
    expect(moved).not.toContain('UTC');
  });
});

describe('saveGame', () => {
  beforeEach(() => Promise.all(db.tables.map((t) => t.clear())));

  it('adds the game as yours, with your name and its notes, once', async () => {
    const a = analysis('e2e4', 'e7e5', 'g1f3');
    a.tree = setComment(addMove(a.tree, ROOT, 'd2d4')!.tree, a.nodeId, 'a good move');
    const start = startForm(a, [], TODAY);
    const form: GameForm = { ...start, me: 'black', white: 'Anna', black: 'Me', result: '0-1', time: '90+30' };
    const { id, added } = await saveGame(a, form, start);
    expect(added).toBe(true);
    const game = (await db.games.get(id))!;
    expect(game).toMatchObject({
      platform: 'other',
      moves: ['e4', 'e5', 'Nf3'],
      myColor: 'black',
      myResult: 'win',
      opponent: 'Anna',
      timeControl: '5400+30',
      timeClass: 'classical',
    });
    expect(game.playedAt.slice(0, 10)).toBe('2026-12-03');
    expect(game.pgn).toContain('a good move');
    expect(game.pgn).toContain('1. d4');
    expect(await getUsernames()).toEqual([{ platform: 'other', name: 'Me' }]);
    expect(await saveGame(a, form, start)).toEqual({ id, added: false });
    expect(await db.games.count()).toBe(1);
  });

  it('takes a name with quotes in it', async () => {
    const a = analysis('e2e4');
    const start = startForm(a, [], TODAY);
    const form: GameForm = { ...start, white: 'Me "M" \\', black: 'Jo "Ace" Lee', result: '1-0' };
    const { id } = await saveGame(a, form, start);
    expect(await db.games.get(id)).toMatchObject({ white: "Me 'M'", black: "Jo 'Ace' Lee", myColor: 'white' });
  });

  it('leaves the usernames alone when it isn’t your game', async () => {
    const a = analysis('e2e4');
    const start = startForm(a, [], TODAY);
    const { id } = await saveGame(a, { ...start, me: 'none', result: '1-0' }, start);
    expect(await db.games.get(id)).toMatchObject({ white: 'White', black: 'Black', myColor: undefined });
    expect(await getUsernames()).toEqual([]);
  });
});
