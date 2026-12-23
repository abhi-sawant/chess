// The one import or sync that can run at a time, outside React (like review/bulkReview.ts), so it goes on while the user
// is on another page. The Import page and the sidebar (ui/ImportStatus.tsx) show its state.
import { useSyncExternalStore } from 'react';
import { db, getUsernames } from '../db/schema';
import type { SyncProgress } from './chesscomSync';
import type { WorkerIn, WorkerOut } from './import.worker';
import type { ImportSummary } from './importer';
import { rederiveAll } from './rederive';

/** What started it: a card of the Import page, or `all` for "Get new games". */
export type ImportTask = 'chesscom' | 'lichess' | 'file' | 'all';

export interface ImportState {
  /** the running import, or the last one; undefined before the first and after `dismiss` */
  task?: ImportTask;
  running: boolean;
  /** the check when the app opens, which nobody waits for */
  auto?: boolean;
  progress: { text: string; /** 0-1; undefined when the size isn't known */ share?: number; added: number };
  /** how it ended, in one sentence */
  message: string;
  outcome?: 'ok' | 'failed' | 'cancelled';
  summary?: ImportSummary;
  /** it failed for a reason that goes away: no connection, or another tab is importing */
  passing?: boolean;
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
      const outcome = r.error ? 'failed' : 'ok';
      return { running: false, summary: r.summary, outcome, passing: r.offline, message: message + noRatings };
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
      return { running: false, summary: r.summary, outcome: r.error ? 'failed' : 'ok', passing: r.offline, message };
    }
    case 'error':
      return { running: false, outcome: 'failed', passing: m.passing, message: m.message };
  }
}

type Ended = Partial<ImportState>;
const siteOf = (job: WorkerIn) =>
  'chesscom' in job ? `Chess.com (${job.chesscom})` : 'lichess' in job ? `Lichess (${job.lichess})` : job.source;

/** Several summaries as one, for the result card. */
function addUp(all: ImportSummary[]): ImportSummary {
  const sum = (f: (s: ImportSummary) => number | undefined) => all.reduce((a, s) => a + (f(s) ?? 0), 0);
  return {
    ...all[0],
    added: sum((s) => s.added),
    duplicates: sum((s) => s.duplicates),
    failed: sum((s) => s.failed),
    skipped: sum((s) => s.skipped),
    updated: sum((s) => s.updated),
    unmatched: sum((s) => s.unmatched),
    rows: all.flatMap((s) => s.rows),
    known: all.flatMap((s) => s.known),
    addedIds: all.flatMap((s) => s.addedIds),
    suggestions: all.flatMap((s) => s.suggestions).sort((a, b) => b.count - a.count),
  };
}

/** How several syncs went, as one result: `ended[i]` is how `jobs[i]` did. */
export function combine(jobs: WorkerIn[], ended: Ended[]): Ended {
  if (ended.length === 1) return ended[0];
  const summaries = ended.flatMap((e) => e.summary ?? []);
  const summary = summaries.length ? addUp(summaries) : undefined;
  const bad = ended.flatMap((e, i) => (e.outcome === 'failed' ? [`${siteOf(jobs[i])}: ${e.message}`] : []));
  const added = summary?.added ?? 0;
  const found = `${added ? newGames(added) : 'No new games'}${updated(summary)}`;
  return {
    running: false,
    summary,
    outcome: bad.length ? 'failed' : 'ok',
    passing: bad.length > 0 && ended.every((e) => e.outcome !== 'failed' || e.passing),
    message:
      bad.length === ended.length ? bad.join(' ') : [`${found} from ${ended.length} accounts.`, ...bad].join(' '),
  };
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
    const task = 'chesscom' in job ? 'chesscom' : 'lichess' in job ? 'lichess' : 'file';
    const name = 'chesscom' in job ? job.chesscom : 'lichess' in job ? job.lichess : undefined;
    const theirs = 'mine' in job && !job.mine ? name : undefined;
    this.begin([job], { task, theirs });
  }

  /**
   * Syncs several accounts one after the other, as one task with one result; one that fails doesn't stop the next.
   * `auto`: nothing is shown unless it finds games or fails for a reason that stays. `note` goes at the
   * end of the result.
   */
  startAll(jobs: WorkerIn[], opts: { auto?: boolean; note?: string } = {}) {
    if (jobs.length) this.begin(jobs, { task: 'all', auto: opts.auto }, opts.note);
  }

  private begin(jobs: WorkerIn[], as: Pick<ImportState, 'task' | 'theirs' | 'auto'>, note?: string) {
    if (this.state.running) return;
    this.state = NOTHING;
    this.set({ ...as, running: true, seen: false, progress: { text: 'Starting…', added: 0 } });
    void getUsernames().then((u) => (this.usernamesAtStart = JSON.stringify(u)));
    this.run(jobs, [], note);
  }

  /** Runs the job after those that ended. */
  private run(jobs: WorkerIn[], ended: Ended[], note?: string) {
    const job = jobs[ended.length];
    const before = ended.reduce((a, e) => a + (e.summary?.added ?? 0), 0);
    /** the progress of this job within all of them */
    const within = (p: ImportState['progress']): ImportState['progress'] =>
      jobs.length === 1
        ? p
        : {
            text: `${siteOf(job)}: ${p.text}`,
            share: (ended.length + (p.share ?? 0)) / jobs.length,
            added: before + p.added,
          };
    const worker = this.newWorker();
    this.worker = worker;
    const update = (patch: Partial<ImportState>) => {
      if (this.worker !== worker) return; // cancelled meanwhile
      if (patch.running !== false) {
        this.set(patch.progress ? { progress: within(patch.progress) } : patch);
        return;
      }
      this.end();
      const all = [...ended, patch];
      if (all.length < jobs.length) this.run(jobs, all, note);
      else this.finish(combine(jobs, all), note);
    };
    worker.onmessage = (e: MessageEvent<WorkerOut>) => update(applyMessage(e.data));
    worker.onerror = (e) => update({ running: false, outcome: 'failed', message: e.message || 'The import crashed.' });
    worker.postMessage(job);
  }

  private finish(result: Ended, note?: string) {
    const quiet = this.state.auto && !result.summary?.added && (result.outcome === 'ok' || result.passing);
    if (quiet) {
      this.state = NOTHING;
      this.set({});
    } else this.set(note ? { ...result, message: `${result.message} ${note}` } : result);
    if (result.outcome === 'failed') void this.matchAgain();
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
