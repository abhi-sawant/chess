import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { addGames, deleteGames } from '../db/gameFacts';
import { ChessDB, type Game } from '../db/schema';
import type { Account } from './account';
import { ApiError, type AccountApi, type SyncKind } from './api';
import { loadSyncState } from './engine';
import { FakeServer } from './fakeServer';
import { AFTER_CHANGE_MS, createScheduler, FIRST_SYNC_MIN_ITEMS, PERIOD_MS, RETRY_MS, SIGN_OUT_MS } from './scheduler';

const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));

class FakeClock {
  time = Date.parse('2026-12-01T10:00:00Z');
  private seq = 0;
  private jobs = new Map<number, { at: number; every?: number; fn: () => void }>();
  busy = () => false;
  now = () => this.time;
  setTimeout = (fn: () => void, ms: number) => {
    this.jobs.set(++this.seq, { at: this.time + ms, fn });
    return this.seq as unknown as ReturnType<typeof setTimeout>;
  };
  clearTimeout = (id: ReturnType<typeof setTimeout>) => void this.jobs.delete(id as unknown as number);
  setInterval = (fn: () => void, ms: number) => {
    this.jobs.set(++this.seq, { at: this.time + ms, every: ms, fn });
  };
  /** ms until the next one-off job */
  next() {
    const at = Math.min(...[...this.jobs.values()].filter((j) => !j.every).map((j) => j.at));
    return Number.isFinite(at) ? at - this.time : undefined;
  }
  async advance(ms: number) {
    const end = this.time + ms;
    for (;;) {
      const due = [...this.jobs].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, j] = due;
      this.time = j.at;
      if (j.every) j.at += j.every;
      else this.jobs.delete(id);
      j.fn();
      do await wait();
      while (this.busy());
    }
    this.time = end;
  }
}

class Server extends FakeServer {
  runs = 0;
  fail: ApiError | null = null;
  sessions = new Set<string>();
  codes: Record<string, number> = { one: 1, two: 2 };
  onPull?: () => Promise<void>;
  /** a request that is on its way until `release` is called, or the run is cancelled */
  release?: () => void;
  hold(signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      this.release = resolve;
      signal.addEventListener('abort', () => reject(new ApiError(0, 'offline', 'Aborted.')));
    });
  }
  slowPull = false;
  slowPush = false;
  sync = (token: string, signal: AbortSignal) => {
    const inner = this.api(Number(token.split(':')[0]));
    const guard = () => {
      if (this.fail) throw this.fail;
      if (!this.sessions.has(token)) throw new ApiError(401, 'unauthorized', 'Sign in again.');
    };
    return {
      pull: async (since: number, epoch: number, limit?: number) => {
        this.runs++;
        guard();
        if (this.slowPull) await this.hold(signal);
        guard();
        const r = await inner.pull(since, epoch, limit);
        await this.onPull?.();
        return r;
      },
      push: async (...args: Parameters<typeof inner.push>) => {
        guard();
        if (this.slowPush) await this.hold(signal);
        return inner.push(...args);
      },
    };
  };
  account: AccountApi = {
    requestCode: async () => ({ ok: true }),
    verify: async (email, code) => {
      const id = this.codes[code];
      const token = `${id}:${Math.random()}`;
      this.sessions.add(token);
      return { token, user: { id, email } };
    },
    logout: async (token) => {
      if (this.fail) throw this.fail;
      this.sessions.delete(token);
      return { ok: true };
    },
    me: async (token) => {
      if (this.fail) throw this.fail;
      const id = Number(token.split(':')[0]);
      const kinds: Partial<Record<SyncKind, number>> = {};
      for (const i of this.user(id).items.values()) if (!i.deleted) kinds[i.kind] = (kinds[i.kind] ?? 0) + 1;
      return { user: { id, email: '', createdAt: '' }, usage: { kinds, bytes: 1 } };
    },
    wipe: async (token) => {
      this.wipe(Number(token.split(':')[0]));
      this.sessions.clear();
      return { ok: true };
    },
    deleteAccount: async () => ({ ok: true }),
    requestEmailCode: async () => ({ ok: true }),
    changeEmail: async (_token, email) => ({ user: { id: 1, email } }),
  };
}

let n = 0;
const dbs: ChessDB[] = [];
afterEach(async () => {
  for (const d of dbs.splice(0)) await d.delete();
});

/** One browser: its database, its stored account and its Web Lock, shared by the tabs opened in it. */
function browser(server: Server) {
  const db = new ChessDB(`scheduler-test-${++n}`);
  dbs.push(db);
  let account: Account | null = null;
  let notice: string | undefined;
  const subs = new Set<() => void>();
  let lock: Promise<void> = Promise.resolve();
  function tab() {
    const clock = new FakeClock();
    let visible = true;
    const on: Record<string, () => void> = {};
    const s = createScheduler({
      db,
      api: server.account,
      syncApi: server.sync,
      account: {
        get: () => account,
        set: (a) => {
          account = a;
          subs.forEach((f) => f());
        },
        subscribe: (f) => {
          subs.add(f);
          return () => subs.delete(f);
        },
        notice: () => notice,
        setNotice: (t) => (notice = t),
      },
      clock,
      page: {
        visible: () => visible,
        onVisibility: (f) => (on.visibility = f),
        onOnline: (f) => (on.online = f),
      },
      exclusive: (fn) => (lock = lock.then(fn)),
    });
    clock.busy = () => s.getSyncStatus().state === 'syncing';
    s.startSync();
    return Object.assign(s, {
      clock,
      online: () => on.online(),
      show(v: boolean) {
        visible = v;
        on.visibility();
      },
      state: () => s.getSyncStatus().state,
    });
  }
  return { db, tab, notice: () => notice };
}

const game = (id: string): Game => ({
  id,
  platform: 'chesscom',
  playedAt: '2026-01-01T10:00:00Z',
  timeControl: '600',
  timeClass: 'rapid',
  white: 'me',
  black: 'opp',
  result: '1-0',
  termination: 'resignation',
  moves: ['e4', 'e5'],
  pgn: '1. e4 e5 1-0',
  opening: { eco: 'C20', name: "King's Pawn Game", family: "King's Pawn Game", plies: 2 },
});
const offline = new ApiError(0, 'offline', 'Could not reach the sync server.');

/** Signed in, with everything uploaded and nothing scheduled. */
async function ready(server: Server, ids: string[] = ['g1']) {
  const b = browser(server);
  if (ids.length) await addGames(b.db, ids.map(game));
  await wait();
  const t = b.tab();
  await t.signIn('me@example.test', 'one');
  if (t.getSyncStatus().merge) await t.answerMerge(true);
  await t.clock.advance(AFTER_CHANGE_MS + 1000);
  expect(t.state()).toBe('idle');
  expect(t.clock.next()).toBeUndefined();
  server.runs = 0;
  return { ...b, t };
}

describe('when it syncs', () => {
  it('15 s after a change, however many follow', async () => {
    const server = new Server();
    const { db, t } = await ready(server);
    await addGames(db, [game('g2')]);
    await wait();
    await t.clock.advance(10_000);
    await addGames(db, [game('g3')]);
    await wait();
    expect(server.runs).toBe(0);
    await t.clock.advance(5000);
    expect(server.live(1, 'game')).toHaveLength(3);
    await t.clock.advance(AFTER_CHANGE_MS * 3);
    expect(server.runs).toBe(1);
  });

  it('again after a run that a change landed in', async () => {
    const server = new Server();
    const { db, t } = await ready(server);
    await addGames(db, [game('g2')]);
    await wait();
    const push = server.api.bind(server);
    server.api = (id) => {
      const inner = push(id);
      return {
        ...inner,
        push: async (epoch, items) => {
          server.api = push;
          await addGames(db, [game('late')]); // the diff is already made
          return inner.push(epoch, items);
        },
      };
    };
    await t.clock.advance(AFTER_CHANGE_MS);
    expect(t.state()).toBe('idle');
    expect(server.live(1, 'game')).toHaveLength(2);
    await t.clock.advance(AFTER_CHANGE_MS);
    expect(server.live(1, 'game')).toHaveLength(3);
    await t.clock.advance(AFTER_CHANGE_MS * 3);
    expect(t.clock.next()).toBeUndefined();
  });

  it('at once when the page is hidden with a change waiting', async () => {
    const server = new Server();
    const { db, t } = await ready(server);
    t.show(false);
    await wait();
    expect(server.runs).toBe(0); // nothing to send
    t.show(true);
    await addGames(db, [game('g2')]);
    await wait();
    t.show(false);
    await wait();
    expect(server.live(1, 'game')).toHaveLength(2);
  });

  it('at once when an edit is only saved because the page was hidden', async () => {
    const server = new Server();
    const { db, t } = await ready(server);
    t.show(false);
    await addGames(db, [game('g2')]); // review/useNotes.ts saves the last edit at that moment
    await wait();
    expect(t.clock.next()).toBeLessThanOrEqual(1000);
    await t.clock.advance(60_000);
    // but a bulk review running in the background keeps the normal pace
    await addGames(db, [game('g3')]);
    await wait();
    expect(t.clock.next()).toBe(AFTER_CHANGE_MS);
  });

  it('on coming back to the tab after more than half a minute', async () => {
    const server = new Server();
    const { t } = await ready(server);
    await t.syncNow();
    t.show(false);
    await t.clock.advance(20_000);
    t.show(true);
    expect(t.clock.next()).toBeUndefined();
    t.show(false);
    await t.clock.advance(20_000);
    t.show(true);
    expect(t.clock.next()).toBe(1000);
  });

  it('two open tabs do not keep each other syncing', async () => {
    const server = new Server();
    const { db, tab, t } = await ready(server);
    const u = tab();
    await u.clock.advance(AFTER_CHANGE_MS * 2);
    await t.clock.advance(AFTER_CHANGE_MS * 2);
    server.runs = 0;
    for (let i = 0; i < 4; i++) {
      await t.clock.advance(AFTER_CHANGE_MS);
      await u.clock.advance(AFTER_CHANGE_MS);
    }
    expect(server.runs).toBe(0);
    // a change goes up once from each tab at most, and never at the same time
    let inside = 0;
    server.onPull = async () => {
      expect(++inside).toBe(1);
      await wait(20);
      inside--;
    };
    await addGames(db, [game('g2')]);
    await wait();
    await Promise.all([t.syncNow(), u.syncNow()]);
    await wait();
    expect(server.runs).toBe(2);
    expect(server.live(1, 'game')).toHaveLength(2);
  });
});

describe('when it fails', () => {
  it('is calm when offline, tries again after 15, 30 and 60 s, then waits for the period', async () => {
    const server = new Server();
    const { t } = await ready(server);
    const last = t.getSyncStatus().lastSyncedAt;
    server.fail = offline;
    await t.syncNow();
    expect(t.getSyncStatus()).toMatchObject({ state: 'offline', lastSyncedAt: last });
    for (const ms of RETRY_MS) {
      expect(t.clock.next()).toBe(ms);
      await t.clock.advance(ms);
    }
    expect(t.clock.next()).toBeUndefined();
    server.fail = null;
    await t.clock.advance(PERIOD_MS);
    expect(t.state()).toBe('idle');
    // and it starts from 15 s the next time
    server.fail = new ApiError(503, 'http_error', 'Busy.');
    await t.syncNow();
    expect(t.state()).toBe('error');
    expect(t.clock.next()).toBe(RETRY_MS[0]);
  });

  it('syncs as soon as the connection is back, before the retry', async () => {
    const server = new Server();
    const { t } = await ready(server);
    server.fail = offline;
    await t.syncNow();
    server.fail = null;
    t.online();
    expect(t.clock.next()).toBe(1000);
    await t.clock.advance(1000);
    expect(t.state()).toBe('idle');
  });

  it('does not hammer the server with something it refuses', async () => {
    const server = new Server();
    const { t } = await ready(server);
    server.fail = new ApiError(413, 'quota_exceeded', 'Your cloud storage is full.');
    await t.syncNow();
    await wait();
    expect(t.getSyncStatus()).toMatchObject({ state: 'error', error: 'Your cloud storage is full.' });
    expect(t.clock.next()).toBeUndefined();
  });

  it('keeps the reason when the sign-in was ended elsewhere, also for the next visit', async () => {
    const server = new Server();
    const { t, tab, notice, db } = await ready(server);
    server.sessions.clear();
    await t.syncNow();
    expect(t.state()).toBe('off');
    expect(tab().getSyncStatus().notice).toBe(notice());
    expect(notice()).toMatch(/Sign in again/);
    expect(await db.games.count()).toBe(1);
    t.dismissNotice();
    expect(notice()).toBeUndefined();
    expect(t.getSyncStatus().notice).toBeUndefined();
  });
});

describe('signing in and out', () => {
  it('uploads what is waiting before it signs out', async () => {
    const server = new Server();
    const { db, t } = await ready(server);
    await addGames(db, [game('g2')]);
    expect(await t.signOut()).toBe(0);
    expect(server.live(1, 'game')).toHaveLength(2);
    expect(t.state()).toBe('off');
    expect(server.sessions.size).toBe(0);
    expect(t.getSyncStatus().notice).toBeUndefined();
  });

  it('says how much is not uploaded when that fails, and signs out only if told to', async () => {
    const server = new Server();
    const { db, t } = await ready(server);
    server.fail = offline;
    await addGames(db, [game('g2')]);
    expect(await t.signOut()).toBe(1);
    expect(t.state()).toBe('offline');
    expect(await t.signOut(true)).toBe(0);
    expect(t.state()).toBe('off');
  });

  it('also says how much is not uploaded when the sign-in had expired', async () => {
    const server = new Server();
    const { db, t } = await ready(server);
    server.sessions.clear();
    await addGames(db, [game('g2')]);
    expect(await t.signOut()).toBe(1); // "Delete all games, only this browser" would lose it without a word
    expect(t.state()).toBe('off');
  });

  it('signs out without a question when nothing is waiting, even offline', async () => {
    const server = new Server();
    const { t } = await ready(server);
    server.fail = offline;
    expect(await t.signOut()).toBe(0);
    expect(t.state()).toBe('off');
  });

  it('does not wait for a download when nothing is to be uploaded', async () => {
    const server = new Server();
    const { t } = await ready(server);
    server.slowPull = true;
    void t.syncNow();
    await wait();
    expect(t.state()).toBe('syncing');
    expect(await t.signOut()).toBe(0);
    expect(t.state()).toBe('off');
    expect(t.clock.next()).toBeUndefined();
  });

  it('does not wait for a server that answers nothing', async () => {
    const server = new Server();
    const { t } = await ready(server);
    server.account.logout = () => new Promise(() => undefined);
    const leaving = t.signOut();
    await wait();
    await t.clock.advance(SIGN_OUT_MS);
    expect(await Promise.race([leaving, wait(200)])).toBe(0);
    expect(t.state()).toBe('off');
  });

  it('nor for the size of a first download', async () => {
    const server = new Server();
    const t = browser(server).tab();
    await t.signIn('me@example.test', 'one');
    server.account.me = () => new Promise(() => undefined);
    void t.syncNow();
    await wait();
    expect(await Promise.race([t.signOut(true), wait(200)])).toBe(0);
    expect(t.state()).toBe('off');
  });

  it('asks when the last upload takes too long, and tries again if the answer is no', async () => {
    const server = new Server();
    const { db, t } = await ready(server);
    server.slowPush = true;
    await addGames(db, [game('g2')]);
    await wait();
    const leaving = t.signOut();
    await wait();
    t.clock.busy = () => false;
    await t.clock.advance(SIGN_OUT_MS);
    expect(await leaving).toBe(1);
    expect(t.state()).toBe('idle');
    server.slowPush = false;
    await t.clock.advance(AFTER_CHANGE_MS);
    await wait();
    expect(server.live(1, 'game')).toHaveLength(2);
  });

  it('says that the cloud copy or the account is gone, until the next sign-in', async () => {
    const server = new Server();
    const { t, notice } = await ready(server);
    await t.wipeCloud();
    expect(t.getSyncStatus()).toMatchObject({
      state: 'off',
      done: expect.stringContaining('cloud copy was deleted') as string,
    });
    expect(notice()).toBeUndefined(); // not a problem: no "Sync off" in the sidebar
    await t.signIn('me@example.test', 'one');
    expect(t.getSyncStatus().done).toBeUndefined();
    await t.deleteAccount();
    expect(t.getSyncStatus().done).toMatch(/^Your account/);
  });

  it('carries on where it stopped when the same account signs in again', async () => {
    const server = new Server();
    const { db, t } = await ready(server, ['g1', 'g2', 'g3']);
    const other = await ready(server, []);
    await t.signOut();
    await deleteGames(db, ['g1']); // here, signed out
    await deleteGames(other.db, ['g2']); // and on the other device
    await other.t.syncNow();
    await t.signIn('me@example.test', 'one');
    expect(t.getSyncStatus().merge).toBeUndefined();
    await t.clock.advance(100);
    expect(await db.games.toCollection().primaryKeys()).toEqual(['g3']);
    expect(server.live(1, 'game').map((i) => i.key)).toEqual(['g3']);
  });

  it('asks before it combines the library with that of another account', async () => {
    const server = new Server();
    const { db, t } = await ready(server);
    await t.signOut();
    await t.signIn('other@example.test', 'two');
    expect(t.getSyncStatus().merge).toMatchObject({ reason: 'other', local: { game: 1 } });
    await t.clock.advance(AFTER_CHANGE_MS);
    expect(server.live(2, 'game')).toHaveLength(0);
    await t.answerMerge(false);
    expect(t.state()).toBe('off');
    expect(server.sessions.size).toBe(0);

    await t.signIn('other@example.test', 'two');
    await t.answerMerge(true);
    await t.clock.advance(100);
    expect(server.live(2, 'game')).toHaveLength(1);
    expect((await loadSyncState(db))?.userId).toBe(2);
  });

  it('asks before it hands one person’s usernames to another account, also with the games gone', async () => {
    const server = new Server();
    const { db, t } = await ready(server);
    await db.settings.put({ key: 'usernames', value: [{ platform: 'chesscom', name: 'first' }] });
    await t.signOut();
    await db.games.clear();
    await t.signIn('other@example.test', 'two');
    expect(t.getSyncStatus().merge).toMatchObject({ reason: 'other' });
  });

  it('does not upload again from another browser after the cloud copy was deleted', async () => {
    const server = new Server();
    const { t } = await ready(server);
    const other = await ready(server);
    await t.wipeCloud();
    await other.t.syncNow();
    expect(other.t.state()).toBe('off');
    expect(other.notice()).toBeDefined();
    expect(server.live(1, 'game')).toHaveLength(0);
  });
});

describe('a large first download', () => {
  it('goes on from where it stopped, on the screen too', async () => {
    const server = new Server();
    const ids = Array.from({ length: FIRST_SYNC_MIN_ITEMS + 100 }, (_, i) => `g${i}`);
    await ready(server, ids);
    const b = browser(server);
    const t = b.tab();
    server.onPull = async () => {
      server.onPull = async () => {
        throw offline; // the second page is lost
      };
    };
    await t.signIn('me@example.test', 'one');
    await t.clock.advance(100);
    expect(t.state()).toBe('offline');
    const stopped = t.getSyncStatus().progress!;
    expect(stopped.done).toBeGreaterThan(0);
    expect(stopped.done).toBeLessThan(ids.length);

    server.onPull = undefined;
    server.slowPull = true;
    void t.syncNow();
    await wait();
    expect(t.getSyncStatus().progress).toMatchObject({ phase: 'pull', done: stopped.done, chars: stopped.chars });
    expect(t.getSyncStatus().firstSync?.legFrom).toBe(stopped.chars);
    // also after a reload
    const again = b.tab();
    const seen: number[] = [];
    again.subscribe(() => seen.push(again.getSyncStatus().progress?.done ?? -1));
    server.slowPull = false;
    server.release!();
    await wait(200);
    await again.syncNow();
    expect(t.getSyncStatus().firstSync?.finishedAt).toBeDefined();
    expect(await b.db.games.count()).toBe(ids.length);
    expect((await loadSyncState(b.db))?.received).toBeUndefined();
  });

  it('does not look empty when only the upload that follows it fails', async () => {
    const server = new Server();
    await ready(
      server,
      Array.from({ length: FIRST_SYNC_MIN_ITEMS }, (_, i) => `g${i}`),
    );
    const b = browser(server);
    await addGames(b.db, [game('mine')]);
    await wait();
    const t = b.tab();
    server.refuse = () => {
      throw new ApiError(507, 'site_full', 'The sync server is out of space.');
    };
    await t.signIn('me@example.test', 'one');
    await t.answerMerge(true);
    await t.clock.advance(100);
    expect(t.getSyncStatus()).toMatchObject({ state: 'error', progress: { phase: 'push', done: 0, total: 1 } });
  });
});
