import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Game } from '../db/schema';
import { extract } from './detect';
import { parseHeaders, quickId, repaired, timeClassFromControl } from './gameTags';
import { normalizeGame } from './normalizeGame';
import { termFromHeader } from './termination';

describe('time classes', () => {
  it("uses each site's own limits", () => {
    expect(timeClassFromControl('600')).toBe('rapid');
    expect(timeClassFromControl('300+5')).toBe('rapid');
    expect(timeClassFromControl('300+5', 'chesscom')).toBe('blitz');
    expect(timeClassFromControl('3600', 'chesscom')).toBe('rapid');
    expect(timeClassFromControl('3600', 'lichess')).toBe('classical');
  });
  it('takes only one move per so many seconds for daily, and adds up stages', () => {
    expect(timeClassFromControl('1/259200')).toBe('daily');
    expect(timeClassFromControl('40/7200:3600')).toBe('classical');
    expect(timeClassFromControl('40/5400+30:1800+30')).toBe('classical');
    expect(timeClassFromControl('20/300:300')).toBe('rapid');
    expect(timeClassFromControl('*180')).toBe('other');
  });
});

describe('endings', () => {
  it('reads only what follows the name', () => {
    expect(termFromHeader('time_to_checkmate won by resignation')).toBe('resignation');
    expect(termFromHeader('timid won - game abandoned')).toBe('abandoned');
    expect(termFromHeader('Time forfeit')).toBe('timeout');
    expect(termFromHeader('Time forfeit', true)).toBe('insufficient');
    expect(termFromHeader('Game drawn by timeout vs insufficient material')).toBe('insufficient');
    expect(termFromHeader('Game drawn by 50-move rule')).toBe('fifty');
    expect(termFromHeader('Normal')).toBeUndefined();
  });
});

describe('quickId', () => {
  it('is the id of the replayed game, for nearly every real game', () => {
    const items = extract(readFileSync('demo-data.json', 'utf8')).items.filter((_, i) => i % 20 === 0);
    let found = 0;
    for (const { pgn, api } of items) {
      const quick = quickId(pgn, parseHeaders(pgn), api);
      if (quick === undefined) continue;
      expect(quick).toBe(normalizeGame(pgn, api).id);
      found++;
    }
    expect(found).toBe(items.length);
  });
  it('leaves variations and other notations to the replay', () => {
    expect(quickId('1. e4 (1. d4) e5 1-0', {})).toBeUndefined();
    expect(quickId('1. e2-e4 e7-e5 1-0', {})).toBeUndefined();
    expect(quickId('1. e4! $1 {x} 1... e5 1-0', {})).toBe(quickId('1.e4 e5', {}));
  });
});

describe('repaired', () => {
  const base = {
    playedAt: '2024-01-01T10:00:00Z',
    platform: 'chesscom',
    timeControl: '300+5',
    timeClass: 'rapid',
    termination: 'agreement',
    result: '1/2-1/2',
    pgn: '[Termination "Game drawn by 50-move rule"]\n\n1. e4 1/2-1/2',
  } as Game;
  it('puts right what older versions read wrongly, once', () => {
    const g = repaired(base);
    expect(g).toMatchObject({ timeClass: 'blitz', termination: 'fifty' });
    expect(repaired(g)).toBe(g);
    expect(repaired({ ...base, platform: 'other', timeControl: '40/7200:3600', timeClass: 'daily' }).timeClass).toBe(
      'classical',
    );
  });
  it("changes no game that came with the site's own class and ending", () => {
    for (const { pgn, api } of extract(readFileSync('demo-data.json', 'utf8')).items) {
      const h = parseHeaders(pgn);
      if (api?.time_class) expect(timeClassFromControl(h.TimeControl, 'chesscom')).toBe(api.time_class);
    }
    const some = extract(readFileSync('demo-data.json', 'utf8')).items.filter((_, i) => i % 40 === 0);
    for (const { pgn, api } of some) {
      const g = normalizeGame(pgn, api);
      expect(repaired(g)).toBe(g);
    }
  });
});
