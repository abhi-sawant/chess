import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { GameFact } from '../db/gameFacts';
import { db } from '../db/schema';
import type { ImportSummary } from './importer';
import {
  AUTO_REVIEW_MAX,
  CHECK_EVERY_MS,
  checkDue,
  newLosses,
  syncedAccounts,
  syncJobs,
  toAutoReview,
  watchSyncs,
} from './newGames';
import type { ImportState } from './runner';

describe('the accounts to sync', () => {
  const usernames = [
    { platform: 'chesscom' as const, name: 'Me' },
    { platform: 'chesscom' as const, name: 'NeverSynced' },
    { platform: 'lichess' as const, name: 'Me_2' },
    { platform: 'other' as const, name: 'friend' },
  ];
  it("are your own that were synced before, not someone else's", () => {
    const own = syncedAccounts(usernames, ['me', 'friend'], ['me_2', 'me']);
    expect(own).toEqual([
      { platform: 'chesscom', name: 'Me' },
      { platform: 'lichess', name: 'Me_2' },
    ]);
    expect(syncJobs(own, '')).toEqual([{ chesscom: 'Me', mine: true }]);
    expect(syncJobs(own, 'tok')).toEqual([
      { chesscom: 'Me', mine: true },
      { lichess: 'Me_2', mine: true, token: 'tok' },
    ]);
  });
});

describe('the check when the app opens', () => {
  const now = 1_800_000_000_000;
  const prefs = { onOpen: true, review: false, checkedAt: now - CHECK_EVERY_MS };
  it('runs only when turned on, online and at most every 30 minutes', () => {
    expect(checkDue(prefs, true, now)).toBe(true);
    expect(checkDue({ ...prefs, onOpen: false }, true, now)).toBe(false);
    expect(checkDue(prefs, false, now)).toBe(false);
    expect(checkDue({ ...prefs, checkedAt: now - CHECK_EVERY_MS + 1 }, true, now)).toBe(false);
    expect(checkDue({ ...prefs, checkedAt: now + 1 }, true, now)).toBe(true);
  });
});

describe('the new losses offered after a sync', () => {
  const loss = (id: string, playedAt: string) =>
    ({ id, playedAt, myResult: 'loss', reviewed: 0, plies: 40 }) as GameFact;
  it('are only those in the To review queue, also when the sync brought back old games', async () => {
    await db.gameFacts.bulkPut([
      loss('here', '2026-03-01T10:00:00Z'),
      loss('recent', '2026-02-20T10:00:00Z'),
      loss('newer', '2026-02-21T10:00:00Z'),
      loss('old', '2025-01-01T10:00:00Z'),
    ]);
    const sync = (addedIds: string[], kind: ImportSummary['kind'] = 'chesscom-sync') =>
      newLosses({ added: addedIds.length, kind, addedIds } as unknown as ImportSummary);
    expect(await sync(['old', 'recent', 'newer'])).toEqual(['newer', 'recent']);
    expect(await sync(['old'])).toEqual([]);
    expect(await sync(['recent'], 'pgn')).toEqual([]);
  });
});

describe('the review after a sync', () => {
  const fact = (id: string, over: Partial<GameFact> = {}) =>
    ({ id, playedAt: '2026-01-01T10:00:00Z', myResult: 'win', reviewed: 0, plies: 40, ...over }) as GameFact;
  it('takes your own unreviewed games, newest first', () => {
    const facts = [
      fact('old'),
      fact('new', { playedAt: '2026-01-02T10:00:00Z', myResult: 'loss' }),
      fact('theirs', { myResult: undefined }),
      fact('done', { reviewed: 1 }),
      fact('short', { plies: 3 }),
    ];
    expect(toAutoReview(facts)).toEqual(['new', 'old']);
    expect(toAutoReview(Array.from({ length: 200 }, (_, i) => fact(`g${i}`)))).toHaveLength(AUTO_REVIEW_MAX);
  });

  it('follows each sync with new games once, and no file import', () => {
    let state = { running: true } as ImportState;
    let tell = () => {};
    const seen: number[] = [];
    watchSyncs({ getState: () => state, subscribe: (f) => (tell = f) }, (s) => seen.push(s.added));
    const say = (next: Partial<ImportState>) => {
      state = { ...state, ...next };
      tell();
    };
    const summary = (added: number, kind: ImportSummary['kind']) =>
      ({ added, kind, addedIds: [] }) as unknown as ImportSummary;
    say({});
    const first = summary(3, 'chesscom-sync');
    say({ running: false, summary: first });
    say({ seen: true });
    say({ summary: { ...first, unmatched: 0 } }); // "Yes, that's me"
    say({ summary: summary(5, 'pgn') });
    say({ summary: summary(0, 'lichess-sync') });
    say({ summary: summary(2, 'lichess-sync') });
    expect(seen).toEqual([3, 2]);
  });
});
