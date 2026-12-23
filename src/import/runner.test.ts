import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { putGames } from '../db/gameFacts';
import { db, getUsernames, type Game } from '../db/schema';
import type { WorkerIn, WorkerOut } from './import.worker';
import type { ImportSummary } from './importer';
import { applyMessage, ImportRunner } from './runner';

class FakeWorker {
  onmessage?: (e: { data: WorkerOut }) => void;
  onerror?: (e: { message: string }) => void;
  jobs: WorkerIn[] = [];
  ended = false;
  postMessage(job: WorkerIn) {
    this.jobs.push(job);
  }
  terminate() {
    this.ended = true;
  }
  say(m: WorkerOut) {
    this.onmessage?.({ data: m });
  }
}
function setup() {
  const workers: FakeWorker[] = [];
  const runner = new ImportRunner(() => {
    workers.push(new FakeWorker());
    return workers.at(-1) as unknown as Worker;
  });
  return { runner, workers };
}
const summary = (added: number): ImportSummary => ({
  id: 1,
  at: '',
  source: '',
  kind: 'pgn',
  added,
  duplicates: 0,
  failed: 0,
  unmatched: added,
  rows: [],
  known: [],
  suggestions: [{ platform: 'other', name: 'Me', count: added }],
});

const stored: Game = {
  id: 'g',
  platform: 'other',
  playedAt: '2026-01-01T10:00:00Z',
  timeControl: '',
  timeClass: 'other',
  white: 'Me',
  black: 'You',
  result: '1-0',
  termination: 'resignation',
  moves: ['e4'],
  pgn: '',
  opening: { eco: '', name: '', family: '', plies: 0 },
};

beforeEach(async () => {
  await Promise.all([db.games.clear(), db.gameFacts.clear(), db.settings.clear()]);
});

describe('import runner', () => {
  it('runs one import at a time and keeps its result until it was seen', () => {
    const { runner, workers } = setup();
    const changed = vi.fn();
    runner.subscribe(changed);
    runner.start({ text: 'x', source: 's' });
    runner.start({ chesscom: 'me', mine: true });
    expect(workers).toHaveLength(1);
    workers[0].say({ type: 'progress', done: 400, total: 1000, added: 390 });
    expect(runner.getState()).toMatchObject({ task: 'file', running: true, progress: { share: 0.4, added: 390 } });
    workers[0].say({ type: 'done', summary: summary(990) });
    expect(workers[0].ended).toBe(true);
    expect(runner.getState()).toMatchObject({ running: false, seen: false, outcome: 'ok', summary: { added: 990 } });
    runner.markSeen();
    expect(runner.getState()).toMatchObject({ seen: true, summary: { added: 990 } });
    expect(changed).toHaveBeenCalled();
  });

  it('says what is kept when it is cancelled, and ignores the worker afterwards', () => {
    const { runner, workers } = setup();
    runner.start({ lichess: 'them', mine: false, token: 't' });
    workers[0].say({ type: 'lichess-progress', progress: { done: 800, added: 780 } });
    runner.cancel();
    workers[0].say({ type: 'error', message: 'late' });
    expect(workers[0].ended).toBe(true);
    expect(runner.getState()).toMatchObject({ running: false, outcome: 'cancelled', theirs: 'them' });
    expect(runner.getState().message).toMatch(/^Cancelled\. 780 new games/);
  });

  it('matches the games again when the import breaks after a username was added', async () => {
    const { runner, workers } = setup();
    await putGames(db, [stored]);
    runner.start({ text: 'x', source: 's' });
    await new Promise((r) => setTimeout(r, 20));
    await db.settings.put({ key: 'usernames', value: [{ platform: 'other', name: 'Me' }] });
    workers[0].say({ type: 'error', message: 'Disk full' });
    await vi.waitFor(async () => expect((await db.games.get('g'))?.myResult).toBe('win'));
  });

  it('shows an error, and forgets everything on stop', () => {
    const { runner, workers } = setup();
    runner.start({ chesscom: 'me', mine: true });
    workers[0].say({ type: 'error', message: 'No such player' });
    expect(runner.getState()).toMatchObject({ running: false, outcome: 'failed', message: 'No such player' });
    runner.start({ chesscom: 'me', mine: true });
    runner.stop();
    expect(workers[1].ended).toBe(true);
    expect(runner.getState()).toMatchObject({ running: false, message: '' });
    expect(runner.getState().task).toBeUndefined();
  });

  it("makes a player's games yours with one click", async () => {
    const { runner, workers } = setup();
    await putGames(db, [stored]);
    runner.start({ text: 'x', source: 's' });
    workers[0].say({ type: 'done', summary: summary(1) });
    await runner.claim('other', 'Me');
    expect(await getUsernames()).toEqual([{ platform: 'other', name: 'Me' }]);
    expect((await db.games.get('g'))?.myResult).toBe('win');
    expect(runner.getState().summary).toMatchObject({ unmatched: 0, suggestions: [] });
  });
});

describe('the sentence after a sync', () => {
  it('calls a sync without new games up to date', () => {
    const r = { username: 'me', archives: 3, fetched: ['2024/03'], upToDate: false, statsOk: true };
    const say = (s: Partial<ImportSummary>) =>
      applyMessage({ type: 'sync-done', result: { ...r, summary: { ...summary(0), ...s } } }).message;
    expect(say({})).toBe('Already up to date: no new games.');
    expect(say({ updated: 2 })).toBe('Already up to date: no new games, 2 updated.');
    expect(say({ added: 1 })).toBe('Downloaded 1 month, 1 new game.');
  });
});
