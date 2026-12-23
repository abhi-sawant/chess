import { readFileSync } from 'node:fs';
import type { GameFact } from '../db/gameFacts';
import { timeClassFromControl } from '../import/normalizeGame';

/**
 * Test helper: the 2,423 games of demo-data.json as facts, oldest first. Read from the PGN tags instead of through the
 * importer, which replays every move and takes a minute; the opening family is a rough one from Chess.com's own name.
 */
export function demoFacts(): GameFact[] {
  const months = JSON.parse(readFileSync('demo-data.json', 'utf8')) as Record<string, { games: { pgn: string }[] }>;
  const out = new Map<string, GameFact>();
  for (const { games } of Object.values(months))
    for (const { pgn } of games) {
      const tag = (k: string) => new RegExp(`\\[${k} "([^"]*)"\\]`).exec(pgn)?.[1] ?? '';
      const white = tag('White') === 'testuser';
      const result = tag('Result');
      const elo = [Number(tag('WhiteElo')), Number(tag('BlackElo'))];
      const name = tag('ECOUrl').split('/').pop()!.replaceAll('-', ' ');
      const family = /^.*?(Game|Defense|Opening|Gambit|Attack|System)/.exec(name)?.[0] ?? name;
      const id = tag('Link');
      out.set(id, {
        id,
        platform: 'chesscom',
        playedAt: `${tag('UTCDate').replaceAll('.', '-')}T${tag('UTCTime')}Z`,
        timeClass: timeClassFromControl(tag('TimeControl')),
        termination: /on time/.test(tag('Termination')) ? 'timeout' : 'resignation',
        myColor: white ? 'white' : 'black',
        myResult: result === '1/2-1/2' ? 'draw' : (result === '1-0') === white ? 'win' : 'loss',
        myRating: elo[white ? 0 : 1],
        oppRating: elo[white ? 1 : 0],
        opponent: tag(white ? 'Black' : 'White'),
        opening: { eco: tag('ECO'), name, family },
        plies: pgn.match(/\[%clk/g)?.length ?? 0,
      });
    }
  return [...out.values()].sort((a, b) => (a.playedAt < b.playedAt ? -1 : a.playedAt > b.playedAt ? 1 : 0));
}
