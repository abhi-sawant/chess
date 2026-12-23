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
  addedIds: Array.from({ length: added }, (_, i) => `g${i}`),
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

describe('several accounts in one go', () => {
  const jobs: WorkerIn[] = [
    { chesscom: 'me', mine: true },
    { lichess: 'me2', mine: true, token: 't' },
  ];
  const chesscom = (added: number): WorkerOut => ({
    type: 'sync-done',
    result: {
      username: 'me',
      archives: 1,
      fetched: ['2024/03'],
      upToDate: false,
      statsOk: true,
      summary: { ...summary(added), kind: 'chesscom-sync' },
    },
  });
  const none: WorkerOut = { type: 'lichess-done', result: { username: 'me2', downloaded: 0, upToDate: true } };

  it('runs them one after the other and gives one result', () => {
    const { runner, workers } = setup();
    runner.startAll(jobs, { note: 'Left out: x.' });
    expect(workers).toHaveLength(1);
    workers[0].say(chesscom(2));
    expect(workers).toHaveLength(2);
    expect(workers[1].jobs).toEqual([jobs[1]]);
    workers[1].say({ type: 'lichess-progress', progress: { done: 5, added: 1 } });
    expect(runner.getState()).toMatchObject({ task: 'all', running: true, progress: { share: 0.5, added: 3 } });
    workers[1].say({
      type: 'lichess-done',
      result: { username: 'me2', downloaded: 1, upToDate: false, summary: { ...summary(1), kind: 'lichess-sync' } },
    });
    expect(runner.getState()).toMatchObject({
      running: false,
      outcome: 'ok',
      message: '3 new games from 2 accounts. Left out: x.',
      summary: { added: 3, addedIds: ['g0', 'g1', 'g0'] },
    });
  });

  it('goes on after an account that fails, and says which one', () => {
    const { runner, workers } = setup();
    runner.startAll(jobs);
    workers[0].say({ type: 'error', message: 'No such player.' });
    workers[1].say(none);
    expect(runner.getState()).toMatchObject({
      outcome: 'failed',
      message: 'No new games from 2 accounts. Chess.com (me): No such player.',
    });
  });

  it('starts no further account once cancelled', () => {
    const { runner, workers } = setup();
    runner.startAll(jobs);
    runner.cancel();
    workers[0].say(chesscom(2));
    expect(workers).toHaveLength(1);
    expect(runner.getState()).toMatchObject({ running: false, outcome: 'cancelled' });
  });

  it('keeps quiet after a check nobody asked for, unless there is something to say', () => {
    const { runner, workers } = setup();
    const check = (...say: WorkerOut[]) => {
      const from = workers.length;
      runner.startAll(jobs, { auto: true });
      say.forEach((m, i) => workers[from + i].say(m));
      return runner.getState();
    };
    expect(check(chesscom(0), none)).toMatchObject({ running: false, seen: true, message: '' });
    expect(check({ type: 'error', message: 'No connection', passing: true }, none)).toMatchObject({ message: '' });
    expect(check(chesscom(0), { type: 'error', message: 'Bad token' })).toMatchObject({ outcome: 'failed' });
    expect(check(chesscom(1), { type: 'error', message: 'No connection', passing: true })).toMatchObject({
      seen: false,
      summary: { added: 1 },
    });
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
