import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { FACTS_VERSION, type GameFact } from './gameFacts';
import { ChessDB } from './schema';
import { readFacts } from './useGameFacts';

it('names no account while the facts of an older version are being rewritten', async () => {
  const db = new ChessDB('read-facts');
  const fact = (id: string, playedAt: string, account?: string) =>
    ({ id, playedAt, account, platform: 'chesscom' }) as GameFact;
  // half-way: only one of the two games of the same account was rewritten
  await db.gameFacts.bulkPut([fact('b', '2026-02-01T10:00:00Z', 'me'), fact('a', '2026-01-01T10:00:00Z')]);
  await db.settings.put({ key: 'factsVersion', value: FACTS_VERSION - 1 });
  const during = await readFacts(db);
  expect(during.settled).toBe(false);
  expect(during.facts.map((f) => [f.id, f.account])).toEqual([
    ['a', undefined],
    ['b', undefined],
  ]);
  await db.settings.put({ key: 'factsVersion', value: FACTS_VERSION });
  const after = await readFacts(db);
  expect(after.settled).toBe(true);
  expect(after.facts[1].account).toBe('me');
  db.close();
});
