import { describe, expect, it } from 'vitest';
import type { Game } from '../db/schema';
import { isStorageFull } from '../db/storageFull';
import { clockLine, formatTimeControl } from './clocks';
import { exploreLines, toGameLine } from './explorer';
import { gameInfo, gameTitle } from './gameInfo';
import { keyIsTaken } from './keys';
import { addLine, fromMoves, promote, promoteTarget } from './tree';

describe('clockLine', () => {
  it('says the time spent and the time left, as far as they are known', () => {
    expect(clockLine(2, 250)).toBe('Played in 2 s with 4:10 left.');
    expect(clockLine(0.4, 8.2)).toBe('Played in 0.4 s with 0:08.2 left.');
    expect(clockLine(125, 60)).toBe('Played in 2 min 5 s with 1:00 left.');
    expect(clockLine(120, undefined)).toBe('Played in 2 min.');
    expect(clockLine(undefined, 60)).toBe('Played with 1:00 left.');
    expect(clockLine(undefined, undefined)).toBeUndefined();
  });
});

describe('gameInfo', () => {
  const game = {
    white: 'Ann',
    black: 'Bob',
    platform: 'chesscom',
    timeClass: 'blitz',
    timeControl: '180+2',
    playedAt: '2026-03-12T12:00:00.000Z',
  } as Game;

  it('writes the time control in minutes', () => {
    expect(['600', '180+2', '30', '1/86400', '1/259200', '-'].map(formatTimeControl)).toEqual([
      '10+0',
      '3+2',
      '0.5+0',
      '1 day per move',
      '3 days per move',
      '',
    ]);
  });

  it('says what kind of game it was', () => {
    expect(gameInfo(game)).toMatch(/^Blitz 3\+2, .*2026.*, Chess\.com$/);
    expect(gameInfo({ ...game, timeClass: 'other', timeControl: '?', platform: 'other' })).toMatch(
      /^\D?.*2026.*, PGN$/,
    );
  });

  it('names both players when neither is you', () => {
    expect(gameTitle(game)).toBe('Ann vs Bob');
    expect(gameTitle({ ...game, myColor: 'black' })).toBe('vs Ann');
  });
});

describe('promoteTarget', () => {
  it('is the move that starts the variation, and nothing when it already comes first', () => {
    const base = fromMoves(['e4', 'e5']);
    const one = addLine(base, 'm1', ['c7c5', 'g1f3']);
    const two = addLine(one.tree, 'm1', ['e7e6', 'd2d4']);
    const t = two.tree;
    expect(promoteTarget(t, one.ids[1])).toBeUndefined();
    expect(promoteTarget(t, two.ids[1])).toBe(two.ids[0]);
    expect(promoteTarget(t, 'm2')).toBeUndefined();
    expect(promoteTarget(t, 'm0')).toBeUndefined();
    const up = promote(t, two.ids[0]);
    expect(up.nodes.m1.children).toEqual(['m2', two.ids[0], one.ids[0]]);
    expect(promoteTarget(up, two.ids[1])).toBeUndefined();
  });
});

describe('exploreLines', () => {
  const lines = (
    [
      ['e4 e5 Nf3', '1-0', 'white'],
      ['e4 e5 Bc4', '0-1', 'white'],
      ['e4 e5 Nf3 Nc6', '1/2-1/2', 'black'],
      ['e4 e5', '1-0', 'white'],
      ['e4 e6', '1-0', 'white'],
      ['', '1-0', 'white'],
    ] as const
  ).map(([moves, result, myColor]) => toGameLine({ moves: moves ? moves.split(' ') : [], result, myColor }));

  it('counts the games that began with the moves and what came next', () => {
    const r = exploreLines(lines, ['e4', 'e5']);
    expect(r).toMatchObject({ white: 2, draws: 1, black: 1 });
    expect(r.moves.map((m) => [m.san, m.white, m.draws, m.black])).toEqual([
      ['Nf3', 1, 1, 0],
      ['Bc4', 0, 0, 1],
    ]);
    expect(exploreLines(lines, [], 'white').moves.map((m) => m.san)).toEqual(['e4']);
    expect(exploreLines(lines, ['e4', 'e5', 'Nf3'], 'black').moves.map((m) => m.san)).toEqual(['Nc6']);
  });
});

describe('keyIsTaken', () => {
  const key = (k: string, button: boolean) =>
    ({
      key: k,
      target: {
        tagName: button ? 'BUTTON' : 'DIV',
        closest: () => null,
        matches: (q: string) => button && q !== ':disabled',
      },
    }) as unknown as KeyboardEvent;

  it('leaves Space to a focused control', () => {
    expect(keyIsTaken(key(' ', true))).toBe(true);
    expect(keyIsTaken(key(' ', false))).toBe(false);
    expect(keyIsTaken(key('ArrowRight', true))).toBe(false);
  });

  it("leaves the browser's shortcuts and an open dialog alone", () => {
    expect(keyIsTaken({ ...key('ArrowLeft', false), altKey: true })).toBe(true);
    const inDialog = key('ArrowLeft', false);
    Object.assign(inDialog.target!, { closest: (q: string) => (q.includes('[role=dialog]') ? {} : null) });
    expect(keyIsTaken(inDialog)).toBe(true);
  });

  it('does not play a move when the button Space was pressing turns itself off', () => {
    let off = false;
    const previous = key(' ', true);
    Object.assign(previous.target!, { matches: (q: string) => q !== ':disabled' || off });
    expect(keyIsTaken(previous)).toBe(true);
    off = true;
    expect(keyIsTaken(key(' ', false))).toBe(true);
    off = false;
    expect(keyIsTaken(key(' ', false))).toBe(false);
  });
});

describe('isStorageFull', () => {
  it('finds the browser error inside the ones Dexie wraps around it', () => {
    const full = new DOMException('no room', 'QuotaExceededError');
    expect(isStorageFull(full)).toBe(true);
    expect(isStorageFull(Object.assign(new Error('aborted'), { inner: full }))).toBe(true);
    expect(isStorageFull(Object.assign(new Error('bulk'), { failures: [new Error('x'), full] }))).toBe(true);
    expect(isStorageFull(new Error('Game not found'))).toBe(false);
    expect(isStorageFull(undefined)).toBe(false);
  });
});
