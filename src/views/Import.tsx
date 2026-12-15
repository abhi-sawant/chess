import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getUsernames } from '../db/schema';
import { rederiveAll, type ImportSummary } from '../import/importer';
import type { WorkerIn, WorkerOut } from '../import/import.worker';
import type { SyncProgress, SyncResult } from '../import/chesscomSync';
import type { LichessProgress, LichessSyncResult } from '../import/lichessSync';
import { useUiPrefs } from '../review/uiPrefs';
import { useUsernames } from '../useGames';
import Icon from '../ui/Icon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

const newWorker = () => new Worker(new URL('../import/import.worker.ts', import.meta.url), { type: 'module' });

function syncLabel(p: SyncProgress): string {
  if (p.phase === 'archives') return 'Looking up your monthly archives…';
  if (p.phase === 'months')
    return p.month
      ? `Downloading ${p.month} (${p.done + 1} of ${p.total} months)`
      : `Downloaded ${p.done} of ${p.total} months`;
  if (p.phase === 'import') return `Importing ${p.done.toLocaleString()} / ${p.total.toLocaleString()} games`;
  return 'Fetching your Chess.com ratings…';
}

/** Downloads a player's public games from api.chess.com and imports them. Only the username is sent. */
function ChesscomSync({ onSummary }: { onSummary: (s: ImportSummary | null) => void }) {
  const usernames = useUsernames();
  const saved = usernames?.filter((u) => u.platform === 'chesscom').map((u) => u.name) ?? [];
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? saved[0] ?? '';
  const key = name.trim().replace(/^@/, '').toLowerCase();
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [result, setResult] = useState<SyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const months = useLiveQuery(() => (key ? db.chesscomMonths.where('username').equals(key).toArray() : []), [key]);
  const lastSync = months?.reduce((a, m) => (m.fetchedAt > a ? m.fetchedAt : a), '');

  function sync(full = false) {
    if (!name.trim()) return;
    setProgress({ phase: 'archives', done: 0, total: 1 });
    setResult(null);
    setError(null);
    onSummary(null);
    const worker = newWorker();
    workerRef.current = worker;
    const end = () => {
      setProgress(null);
      worker.terminate();
      workerRef.current = null;
    };
    worker.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.type === 'sync-progress') setProgress(m.progress);
      else if (m.type === 'sync-done') {
        setResult(m.result);
        onSummary(m.result.summary ?? null);
        end();
      } else if (m.type === 'error') {
        setError(m.message);
        end();
      }
    };
    worker.onerror = (e) => {
      setError(e.message || 'The sync crashed.');
      end();
    };
    worker.postMessage({ chesscom: name.trim(), full } satisfies WorkerIn);
  }
  function cancel() {
    workerRef.current?.terminate();
    workerRef.current = null;
    setProgress(null);
    setError('Sync cancelled. Games already imported are kept; sync again to finish.');
  }

  const busy = !!progress;
  return (
    <section className="card">
      <h2>Sync from Chess.com</h2>
      <p className="muted" style={{ marginBottom: 12 }}>
        Downloads all your public Chess.com games and your current ratings. This sends only your username to
        api.chess.com; the games are stored in this browser like any other import. Later syncs fetch only months that
        can have new games.
      </p>
      <div className="row">
        <Input
          placeholder="Chess.com username"
          value={name}
          list="cc-users"
          disabled={busy}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !busy && sync()}
        />
        <datalist id="cc-users">
          {saved.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {busy ? (
          <Button variant="outline" onClick={cancel}>
            Cancel
          </Button>
        ) : (
          <Button disabled={!name.trim()} onClick={() => sync()}>
            <Icon name="retry" />
            Sync games
          </Button>
        )}
        {!busy && lastSync && (
          <span className="muted">
            Last synced {new Date(lastSync).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} ·{' '}
            {months!.length} months ·{' '}
            <Button variant="link" onClick={() => sync(true)} title="Download every month again, not only recent ones">
              re-download all
            </Button>
          </span>
        )}
      </div>
      {progress && (
        <>
          <p className="muted" style={{ marginTop: 10 }}>
            {syncLabel(progress)}
          </p>
          <progress
            style={{ width: '100%', marginTop: 4 }}
            value={progress.phase === 'archives' || progress.phase === 'stats' ? undefined : progress.done}
            max={progress.total || 1}
          />
        </>
      )}
      {result && !result.error && (
        <p className="good" style={{ marginTop: 10 }}>
          {result.upToDate
            ? `Already up to date: ${result.archives} months checked, nothing new to download.`
            : `Downloaded ${result.fetched.length} month${result.fetched.length === 1 ? '' : 's'}, ${(result.summary?.added ?? 0).toLocaleString()} new games.`}
          {!result.statsOk && ' Ratings could not be fetched this time.'}
        </p>
      )}
      {result?.error && (
        <p className="bad" style={{ marginTop: 10 }}>
          {result.error}
          {result.summary ? ` ${result.summary.added.toLocaleString()} games from earlier months were imported.` : ''}
        </p>
      )}
      {error && (
        <p className="bad" style={{ marginTop: 10 }}>
          {error}
        </p>
      )}
    </section>
  );
}

/** Downloads a player's public games from lichess.org and imports them. Sends the username and the API token. */
function LichessSync({ onSummary }: { onSummary: (s: ImportSummary | null) => void }) {
  const usernames = useUsernames();
  const [ui, setUi] = useUiPrefs();
  const token = ui.lichessToken;
  const saved = usernames?.filter((u) => u.platform === 'lichess').map((u) => u.name) ?? [];
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? saved[0] ?? '';
  const key = name.trim().replace(/^@/, '').toLowerCase();
  const [progress, setProgress] = useState<LichessProgress | null>(null);
  const [result, setResult] = useState<LichessSyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const last = useLiveQuery(() => (key ? db.lichessSync.get(key) : undefined), [key]);

  function sync(full = false) {
    if (!name.trim() || !token) return;
    setProgress({ phase: 'download', done: 0 });
    setResult(null);
    setError(null);
    onSummary(null);
    const worker = newWorker();
    workerRef.current = worker;
    const end = () => {
      setProgress(null);
      worker.terminate();
      workerRef.current = null;
    };
    worker.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.type === 'lichess-progress') setProgress(m.progress);
      else if (m.type === 'lichess-done') {
        setResult(m.result);
        onSummary(m.result.summary ?? null);
        end();
      } else if (m.type === 'error') {
        setError(m.message);
        end();
      }
    };
    worker.onerror = (e) => {
      setError(e.message || 'The sync crashed.');
      end();
    };
    worker.postMessage({ lichess: name.trim(), token, full } satisfies WorkerIn);
  }
  function cancel() {
    workerRef.current?.terminate();
    workerRef.current = null;
    setProgress(null);
    setError('Sync cancelled. Games already imported are kept; sync again to finish.');
  }

  const busy = !!progress;
  return (
    <section className="card">
      <h2>Sync from Lichess</h2>
      <p className="muted" style={{ marginBottom: 12 }}>
        Downloads your public Lichess games. Lichess only allows this with a personal API token (no scopes needed), so
        this sends your username and token to lichess.org (the token is also what the opening explorer uses, if you turn
        that on in Settings); the games are stored in this browser like any other import. Later syncs fetch only newer
        games.
      </p>
      <div className="row" style={{ marginBottom: 10 }}>
        <Input
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="Lichess API token (lip_…)"
          value={token}
          disabled={busy}
          onChange={(e) => setUi({ lichessToken: e.target.value.trim() })}
          aria-label="Lichess API token"
          style={{ minWidth: 260 }}
        />
        <span className="muted">
          <a href="https://lichess.org/account/oauth/token/create" target="_blank" rel="noreferrer">
            Create a token
          </a>{' '}
          with no boxes ticked. Stored only in this browser.
        </span>
      </div>
      <div className="row">
        <Input
          placeholder="Lichess username"
          value={name}
          list="li-users"
          disabled={busy}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !busy && sync()}
        />
        <datalist id="li-users">
          {saved.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {busy ? (
          <Button variant="outline" onClick={cancel}>
            Cancel
          </Button>
        ) : (
          <Button disabled={!name.trim() || !token} onClick={() => sync()}>
            <Icon name="retry" />
            Sync games
          </Button>
        )}
        {!busy && last && (
          <span className="muted">
            Last synced{' '}
            {new Date(last.fetchedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} ·{' '}
            {last.games.toLocaleString()} games ·{' '}
            <Button variant="link" onClick={() => sync(true)} title="Download your whole history again">
              re-download all
            </Button>
          </span>
        )}
      </div>
      {progress && (
        <>
          <p className="muted" style={{ marginTop: 10 }}>
            {progress.phase === 'download'
              ? `Downloaded ${progress.done.toLocaleString()} games…`
              : `Importing ${progress.done.toLocaleString()} / ${(progress.total ?? 0).toLocaleString()} games`}
          </p>
          <progress
            style={{ width: '100%', marginTop: 4 }}
            value={progress.phase === 'download' ? undefined : progress.done}
            max={progress.total || 1}
          />
        </>
      )}
      {result && !result.error && (
        <p className="good" style={{ marginTop: 10 }}>
          {result.upToDate
            ? 'Already up to date: no games newer than your last sync.'
            : `Downloaded ${result.downloaded.toLocaleString()} games, ${(result.summary?.added ?? 0).toLocaleString()} new.`}
        </p>
      )}
      {result?.error && (
        <p className="bad" style={{ marginTop: 10 }}>
          {result.error}
          {result.summary ? ` ${result.summary.added.toLocaleString()} games were imported.` : ''}
        </p>
      )}
      {error && (
        <p className="bad" style={{ marginTop: 10 }}>
          {error}
        </p>
      )}
    </section>
  );
}

export default function ImportView() {
  const [text, setText] = useState('');
  const [source, setSource] = useState('Pasted text');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [over, setOver] = useState(false);
  const [showRows, setShowRows] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const history = useLiveQuery(() => db.imports.orderBy('at').reverse().limit(10).toArray(), []);

  async function readFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (!list.length) return;
    const parts = await Promise.all(list.map((f) => f.text()));
    setText(parts.join('\n\n'));
    setSource(list.length === 1 ? list[0].name : `${list.length} files`);
  }

  function run() {
    setBusy(true);
    setError(null);
    setSummary(null);
    setProgress(null);
    setShowRows(false);
    const worker = newWorker();
    worker.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.type === 'progress') setProgress([m.done, m.total]);
      else if (m.type === 'done') {
        setSummary(m.summary);
        setBusy(false);
        worker.terminate();
        if (m.summary.added > 0) setText('');
      } else if (m.type === 'error') {
        setError(m.message);
        setBusy(false);
        worker.terminate();
      }
    };
    worker.onerror = (e) => {
      setError(e.message || 'The import crashed.');
      setBusy(false);
      worker.terminate();
    };
    worker.postMessage({ text, source } satisfies WorkerIn);
  }

  async function addUsername(platform: 'chesscom' | 'lichess' | 'other', name: string) {
    const cur = await getUsernames();
    const next = [
      ...cur.filter((u) => !(u.platform === platform && u.name.toLowerCase() === name.toLowerCase())),
      { platform, name },
    ];
    await db.settings.put({ key: 'usernames', value: next });
    await rederiveAll(next);
    setSummary((s) => (s ? { ...s, unmatched: 0, suggestions: [] } : s));
  }

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Import games</h1>
          <p className="sub">Games are read and stored in this browser. Nothing is uploaded.</p>
        </div>
      </div>
      <ChesscomSync
        onSummary={(s) => {
          setSummary(s);
          setShowRows(false);
        }}
      />
      <LichessSync
        onSummary={(s) => {
          setSummary(s);
          setShowRows(false);
        }}
      />
      <section className="card">
        <p className="muted" style={{ marginBottom: 14 }}>
          One box takes all three formats and works out which it is: a single game or several games as PGN (any site),
          one month from the Chess.com API (<code>{'{"games":[…]}'}</code>), or an object of months like your{' '}
          <code>games-data.json</code>. Games already in your library are skipped.
        </p>
        <div
          className={`drop${over ? ' over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void readFiles(e.dataTransfer.files);
          }}
        >
          <span className="tile">
            <Icon name="file" />
          </span>
          <b style={{ color: 'var(--fg)', display: 'block', marginBottom: 2 }}>Drop .pgn or .json files here</b>
          or{' '}
          <Button variant="link" onClick={() => fileRef.current?.click()}>
            choose files
          </Button>{' '}
          from your computer
          <input
            ref={fileRef}
            type="file"
            accept=".pgn,.json,.txt"
            multiple
            hidden
            onChange={(e) => e.target.files && void readFiles(e.target.files)}
          />
        </div>
        <p className="muted" style={{ margin: '16px 0 6px' }}>
          Or paste text{text && ` (${(text.length / 1024).toFixed(0)} KB from ${source})`}
        </p>
        <Textarea
          className="min-h-35 resize-y font-mono text-xs"
          value={
            text.length > 200_000
              ? `${text.slice(0, 2000)}\n…(${(text.length / 1024).toFixed(0)} KB loaded, preview truncated)`
              : text
          }
          readOnly={text.length > 200_000}
          onChange={(e) => {
            setText(e.target.value);
            setSource('Pasted text');
          }}
          placeholder="Paste a PGN, a Chess.com month JSON, or the full multi-month JSON"
        />
        <div className="row" style={{ marginTop: 12 }}>
          <Button disabled={busy || !text.trim()} onClick={run}>
            <Icon name="import" />
            {busy ? 'Importing…' : 'Import games'}
          </Button>
          {text && !busy && (
            <Button
              variant="outline"
              onClick={() => {
                setText('');
                setSummary(null);
              }}
            >
              Clear
            </Button>
          )}
          {busy && progress && (
            <span className="muted">
              {progress[0].toLocaleString()} / {progress[1].toLocaleString()} games
            </span>
          )}
        </div>
        {busy && (
          <progress style={{ width: '100%', marginTop: 8 }} value={progress?.[0] ?? 0} max={progress?.[1] ?? 1} />
        )}
        {error && (
          <p className="bad" style={{ marginTop: 10 }}>
            {error}
          </p>
        )}
      </section>

      {summary && (
        <section className="card">
          <h2>
            {summary.kind === 'chesscom-sync' || summary.kind === 'lichess-sync' ? 'Sync finished' : 'Import finished'}
          </h2>
          <div className="stat3">
            <div>
              <div className="big good">{summary.added.toLocaleString()}</div>
              <div className="muted">added</div>
            </div>
            <div>
              <div className="big">{summary.duplicates.toLocaleString()}</div>
              <div className="muted">already in library</div>
            </div>
            <div>
              <div className={`big${summary.failed ? ' bad' : ''}`}>{summary.failed.toLocaleString()}</div>
              <div className="muted">could not be read</div>
            </div>
          </div>
          {summary.added > 0 && summary.unmatched > 0 && (
            <div style={{ background: 'var(--soft)', borderRadius: 12, padding: '12px 14px', marginBottom: 10 }}>
              <p>
                {summary.unmatched.toLocaleString()} added games don't match any of your usernames, so they're left out
                of your stats.
              </p>
              {summary.suggestions.length > 0 && (
                <p className="muted" style={{ margin: '4px 0' }}>
                  Is one of these you?
                </p>
              )}
              <div className="row">
                {summary.suggestions.map((s) => (
                  <Button
                    variant="outline"
                    key={`${s.platform}:${s.name}`}
                    onClick={() => void addUsername(s.platform, s.name)}
                  >
                    {s.name} ({s.platform}, {s.count} games)
                  </Button>
                ))}
                <Link to="/settings">Edit usernames</Link>
              </div>
            </div>
          )}
          {summary.rows.length > 0 && (
            <>
              <Button variant="link" onClick={() => setShowRows((v) => !v)}>
                {showRows ? 'Hide' : 'Show'} skipped games ({summary.rows.length}
                {summary.rows.length >= 2000 ? '+' : ''})
              </Button>
              {showRows && (
                <div className="tw" style={{ maxHeight: 320, overflow: 'auto' }}>
                  <table className="cards">
                    <thead>
                      <tr>
                        <th>Game</th>
                        <th>Reason</th>
                        <th>Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.rows.map((r, i) => (
                        <tr key={i}>
                          <td className="c-main c-full">{r.label}</td>
                          <td className="c-meta" data-label="Reason">
                            {r.reason}
                          </td>
                          <td className="c-meta" style={{ whiteSpace: 'normal' }}>
                            {r.detail}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
          <div className="row" style={{ marginTop: 12 }}>
            <Button asChild>
              <Link to="/">Go to overview</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/games">Browse games</Link>
            </Button>
          </div>
        </section>
      )}

      {history && history.length > 0 && (
        <section className="card flush">
          <div className="cardhead">
            <h2>Recent imports</h2>
          </div>
          <div className="tw">
            <table className="cards trio">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Source</th>
                  <th>Type</th>
                  <th>Added</th>
                  <th>Dupes</th>
                  <th>Failed</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="c-main">
                      {new Date(h.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                    </td>
                    <td className="c-meta" data-label="Source">
                      {h.source}
                    </td>
                    <td className="c-meta" data-label="Type">
                      {h.kind}
                    </td>
                    <td className="c-stat" data-label="Added">
                      {h.added}
                    </td>
                    <td className="c-stat" data-label="Dupes">
                      {h.duplicates}
                    </td>
                    <td className="c-stat" data-label="Failed">
                      {h.failed}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
