import { describe, expect, it } from 'vitest';
import { parseBestmove, parseInfo, sideToMove } from './parse';

describe('parseInfo', () => {
  const line = 'info depth 14 seldepth 20 multipv 2 score cp 35 nodes 1000 nps 5000 time 20 pv e2e4 e7e5 g1f3';
  it('parses a white-to-move score as-is', () => {
    expect(parseInfo(line, true)).toEqual({
      multipv: 2,
      depth: 14,
      cp: 35,
      mate: undefined,
      pv: ['e2e4', 'e7e5', 'g1f3'],
      seldepth: 20,
      nodes: 1000,
      nps: 5000,
    });
  });
  it('flips sign to white perspective when black is to move', () => {
    expect(parseInfo(line, false)?.cp).toBe(-35);
  });
  it('parses mate scores and flips them', () => {
    const l = 'info depth 9 multipv 1 score mate -3 pv d8h4';
    expect(parseInfo(l, true)?.mate).toBe(-3);
    expect(parseInfo(l, false)?.mate).toBe(3);
  });
  it('ignores bound scores and lines without pv', () => {
    expect(parseInfo('info depth 5 score cp 10 lowerbound pv e2e4', true)).toBeNull();
    expect(parseInfo('info depth 5 currmove e2e4 currmovenumber 1', true)).toBeNull();
    expect(parseInfo('bestmove e2e4', true)).toBeNull();
  });
});

describe('parseBestmove / sideToMove', () => {
  it('parses bestmove', () => {
    expect(parseBestmove('bestmove e2e4 ponder e7e5')).toBe('e2e4');
    expect(parseBestmove('bestmove (none)')).toBeNull();
    expect(parseBestmove('info depth 1')).toBeUndefined();
  });
  it('reads side to move from FEN', () => {
    expect(sideToMove('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')).toBe('b');
    expect(sideToMove('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe('w');
  });
});
