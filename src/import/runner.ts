// The one import or sync that can run at a time, outside React (like review/bulkReview.ts), so it goes on while the user
// is on another page. The Import page and the sidebar (ui/ImportStatus.tsx) show its state.
import { useSyncExternalStore } from 'react';
import { db, getUsernames } from '../db/schema';
import type { SyncProgress } from './chesscomSync';
import type { WorkerIn, WorkerOut } from './import.worker';
import type { ImportSummary } from './importer';
import { rederiveAll } from './rederive';

/** Which card of the Import page started it, and shows how it went. */
export type ImportTask = 'chesscom' | 'lichess' | 'file';

export interface ImportState {
  /** the running import, or the last one; undefined before the first and after `dismiss` */
  task?: ImportTask;
  running: boolean;
  progress: { text: string; /** 0-1; undefined when the size isn't known */ share?: number; added: number };
  /** how it ended, in one sentence */
  message: string;
  outcome?: 'ok' | 'failed' | 'cancelled';
  summary?: ImportSummary;
  /** the player's name, when the user said these are someone else's games */
  theirs?: string;
  /** the result was on screen (the Import page) */
  seen: boolean;
}

const NOTHING: ImportState = {
  running: false,
  progress: { text: '', added: 0 },
  message: '',
  seen: true,
};

const n = (v: number) => v.toLocaleString();
const games = (v: number) => `${n(v)} ${v === 1 ? 'game' : 'games'}`;
const updated = (s?: ImportSummary) => (s?.updated ? `, ${n(s.updated)} updated` : '');
const newGames = (v: number) => `${n(v)} new ${v === 1 ? 'game' : 'games'}`;

function chesscomProgress(p: SyncProgress): ImportState['progress'] {
  if (p.phase === 'archives') return { text: 'Looking up the monthly archives…', added: p.added };
  if (p.phase === 'stats') return { text: 'Fetching the Chess.com ratings…', added: p.added };
  const text = p.month
    ? `Downloading ${p.month} (${p.done + 1} of ${p.total} months) · ${newGames(p.added)}`
    : `Downloaded ${p.done} of ${p.total} months · ${newGames(p.added)}`;
  return { text, share: p.done / Math.max(1, p.total), added: p.added };
}

/** What a message from the worker changes. */
export function applyMessage(m: WorkerOut): Partial<ImportState> {
  switch (m.type) {
    case 'progress':
      return {
        progress: { text: `${n(m.done)} / ${games(m.total)}`, share: m.done / Math.max(1, m.total), added: m.added },
      };
    case 'sync-progress':
      return { progress: chesscomProgress(m.progress) };
    case 'lichess-progress': {
      const { done, added } = m.progress;
      return { progress: { text: `Downloaded ${games(done)} · ${n(added)} new`, added } };
    }
    case 'done':
      return {
        running: false,
        summary: m.summary,
        outcome: 'ok',
        message: `Import finished: ${m.summary.added ? newGames(m.summary.added) : 'no new games'}${updated(m.summary)}.`,
      };
    case 'sync-done': {
      const r = m.result;
      const added = r.summary?.added ?? 0;
      const months = `${r.fetched.length} ${r.fetched.length === 1 ? 'month' : 'months'}`;
      const message = r.error
        ? `${r.error}${r.summary ? ` ${games(added)} from earlier months ${added === 1 ? 'was' : 'were'} imported.` : ''}`
        : added
          ? `Downloaded ${months}, ${newGames(added)}${updated(r.summary)}.`
          : `Already up to date: no new games${updated(r.summary)}.`;
      const noRatings = !r.error && !r.statsOk ? ' Ratings could not be fetched this time.' : '';
      return { running: false, summary: r.summary, outcome: r.error ? 'failed' : 'ok', message: message + noRatings };
    }
    case 'lichess-done': {
      const r = m.result;
      const added = r.summary?.added ?? 0;
      const message = r.error
        ? `${r.error}${r.summary ? ` ${games(added)} ${added === 1 ? 'was' : 'were'} imported.` : ''}`
        : r.upToDate
          ? 'Already up to date: no new games since your last sync.'
          : added
            ? `Downloaded ${games(r.downloaded)}, ${n(added)} new${updated(r.summary)}.`
            : `Already up to date: no new games${updated(r.summary)}.`;
      return { running: false, summary: r.summary, outcome: r.error ? 'failed' : 'ok', message };
    }
    case 'error':
      return { running: false, outcome: 'failed', message: m.message };
  }
}

const spawn = () => new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module' });

export class ImportRunner {
  private state = NOTHING;
  private worker: Worker | undefined;
  private subs = new Set<() => void>();
  private usernamesAtStart = '';

  constructor(private newWorker: () => Worker = spawn) {}

  getState = () => this.state;
  subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => {
      this.subs.delete(f);
    };
  };
  private set(patch: Partial<ImportState>) {
    this.state = { ...this.state, ...patch };
    this.subs.forEach((f) => f());
  }

  /** Does nothing while another import runs. */
  start(job: WorkerIn) {
    if (this.state.running) return;
    const task = 'chesscom' in job ? 'chesscom' : 'lichess' in job ? 'lichess' : 'file';
    const name = 'chesscom' in job ? job.chesscom : 'lichess' in job ? job.lichess : undefined;
    const theirs = 'mine' in job && !job.mine ? name : undefined;
    this.state = NOTHING;
    this.set({ task, theirs, running: true, seen: false, progress: { text: 'Starting…', added: 0 } });
    void getUsernames().then((u) => (this.usernamesAtStart = JSON.stringify(u)));

    const worker = this.newWorker();
    this.worker = worker;
    const update = (patch: Partial<ImportState>) => {
      if (this.worker !== worker) return; // cancelled meanwhile
      if (patch.running === false) this.end();
      this.set(patch);
      if (patch.outcome === 'failed') void this.matchAgain();
    };
    worker.onmessage = (e: MessageEvent<WorkerOut>) => update(applyMessage(e.data));
    worker.onerror = (e) => update({ running: false, outcome: 'failed', message: e.message || 'The import crashed.' });
    worker.postMessage(job);
  }

  private end() {
    this.worker?.terminate();
    this.worker = undefined;
  }

  cancel() {
    if (!this.state.running) return;
    this.end();
    const { added } = this.state.progress;
    this.set({
      running: false,
      outcome: 'cancelled',
      message: `Cancelled. ${added ? `${newGames(added)} imported before that ${added === 1 ? 'is' : 'are'} kept` : 'No new games were imported'}; start it again to get the rest.`,
    });
    void this.matchAgain();
  }

  /** For "Delete all games": ends the import and forgets it, writing nothing more. */
  stop() {
    this.end();
    this.state = NOTHING;
    this.set({});
  }

  /** For an import that was stopped; one that reaches its end does this itself: a name added while it ran may be missing on some games. */
  private async matchAgain() {
    const usernames = await getUsernames();
    if (this.usernamesAtStart && JSON.stringify(usernames) !== this.usernamesAtStart) await rederiveAll(usernames);
  }

  markSeen() {
    if (!this.state.seen) this.set({ seen: true });
  }
  dismiss() {
    if (!this.state.running) {
      this.state = NOTHING;
      this.set({});
    }
  }
  /** "Yes, that's me": the name joins the user's own and every game is matched again. */
  async claim(platform: ImportSummary['suggestions'][number]['platform'], name: string) {
    const others = (await getUsernames()).filter(
      (u) => !(u.platform === platform && u.name.toLowerCase() === name.toLowerCase()),
    );
    const usernames = [...others, { platform, name }];
    await db.settings.put({ key: 'usernames', value: usernames });
    await rederiveAll(usernames);
    const { summary } = this.state;
    if (summary) this.set({ summary: { ...summary, unmatched: 0, suggestions: [] } });
  }
}

let runner: ImportRunner | undefined;
export const importRunner = () => (runner ??= new ImportRunner());

export function useImport(): ImportState {
  const r = importRunner();
  return useSyncExternalStore(r.subscribe, r.getState);
}
