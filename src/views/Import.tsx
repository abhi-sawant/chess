import { Tile } from '@/components/ui/tile';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getUsernames } from '../db/schema';
import { rederiveAll, type ImportSummary } from '../import/importer';
import { endImportWorker, newImportWorker } from '../import/worker';
import type { WorkerIn, WorkerOut } from '../import/import.worker';
import type { SyncProgress, SyncResult } from '../import/chesscomSync';
import type { LichessProgress, LichessSyncResult } from '../import/lichessSync';
import { cn } from '@/lib/utils';
import { useUiPrefs } from '../review/uiPrefs';
import { useUsernames } from '../useGames';
import Icon from '../ui/Icon';
import { KeepDataNote } from '../ui/BackupCard';
import { protectImportedData } from '../pwa/pwa';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/page-header';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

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
    const worker = newImportWorker();
    workerRef.current = worker;
    const end = () => {
      setProgress(null);
      endImportWorker(worker);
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
    if (workerRef.current) endImportWorker(workerRef.current);
    workerRef.current = null;
    setProgress(null);
    setError('Sync cancelled. Games already imported are kept; sync again to finish.');
  }

  const busy = !!progress;
  return (
    <Card className="flex flex-col">
      <h2>Sync from Chess.com</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        Downloads your public games and current ratings. Only your username is sent, to api.chess.com. Later syncs fetch
        only months that can have new games.
      </p>
      <div className="mt-auto flex flex-wrap items-center gap-2.5">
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
          <span className="text-xs text-muted-foreground">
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
          <p className="mt-2.5 text-sm text-muted-foreground">{syncLabel(progress)}</p>
          <progress
            className="mt-1 w-full"
            value={progress.phase === 'archives' || progress.phase === 'stats' ? undefined : progress.done}
            max={progress.total || 1}
          />
        </>
      )}
      {result && !result.error && (
        <p className="mt-2.5 text-ok">
          {result.upToDate
            ? `Already up to date: ${result.archives} months checked, nothing new to download.`
            : `Downloaded ${result.fetched.length} month${result.fetched.length === 1 ? '' : 's'}, ${(result.summary?.added ?? 0).toLocaleString()} new games.`}
          {!result.statsOk && ' Ratings could not be fetched this time.'}
        </p>
      )}
      {result?.error && (
        <p className="mt-2.5 text-destructive">
          {result.error}
          {result.summary ? ` ${result.summary.added.toLocaleString()} games from earlier months were imported.` : ''}
        </p>
      )}
      {error && <p className="mt-2.5 text-destructive">{error}</p>}
    </Card>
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
    const worker = newImportWorker();
    workerRef.current = worker;
    const end = () => {
      setProgress(null);
      endImportWorker(worker);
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
    if (workerRef.current) endImportWorker(workerRef.current);
    workerRef.current = null;
    setProgress(null);
    setError('Sync cancelled. Games already imported are kept; sync again to finish.');
  }

  const busy = !!progress;
  return (
    <Card>
      <h2>Sync from Lichess</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        Downloads your public games. Lichess needs a personal API token for this. Only your username and the token are
        sent, to lichess.org. Later syncs fetch only newer games.
      </p>
      <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
        <Input
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="Lichess API token (lip_…)"
          value={token}
          disabled={busy}
          onChange={(e) => setUi({ lichessToken: e.target.value.trim() })}
          aria-label="Lichess API token"
          className="min-w-65"
        />
        <span className="text-xs text-muted-foreground">
          <a href="https://lichess.org/account/oauth/token/create" target="_blank" rel="noreferrer">
            Create a token
          </a>{' '}
          with no boxes ticked. Stored only in this browser; the opening explorer uses it too.
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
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
          <span className="text-xs text-muted-foreground">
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
          <p className="mt-2.5 text-sm text-muted-foreground">
            {progress.phase === 'download'
              ? `Downloaded ${progress.done.toLocaleString()} games…`
              : `Importing ${progress.done.toLocaleString()} / ${(progress.total ?? 0).toLocaleString()} games`}
          </p>
          <progress
            className="mt-1 w-full"
            value={progress.phase === 'download' ? undefined : progress.done}
            max={progress.total || 1}
          />
        </>
      )}
      {result && !result.error && (
        <p className="mt-2.5 text-ok">
          {result.upToDate
            ? 'Already up to date: no games newer than your last sync.'
            : `Downloaded ${result.downloaded.toLocaleString()} games, ${(result.summary?.added ?? 0).toLocaleString()} new.`}
        </p>
      )}
      {result?.error && (
        <p className="mt-2.5 text-destructive">
          {result.error}
          {result.summary ? ` ${result.summary.added.toLocaleString()} games were imported.` : ''}
        </p>
      )}
      {error && <p className="mt-2.5 text-destructive">{error}</p>}
    </Card>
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
  const added = summary?.added ?? 0;
  useEffect(() => {
    if (added > 0) void protectImportedData();
  }, [added]);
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
    const worker = newImportWorker();
    worker.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.type === 'progress') setProgress([m.done, m.total]);
      else if (m.type === 'done') {
        setSummary(m.summary);
        setBusy(false);
        endImportWorker(worker);
        if (m.summary.added > 0) setText('');
      } else if (m.type === 'error') {
        setError(m.message);
        setBusy(false);
        endImportWorker(worker);
      }
    };
    worker.onerror = (e) => {
      setError(e.message || 'The import crashed.');
      setBusy(false);
      endImportWorker(worker);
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
      <PageHeader title="Import games" note="Games are read and stored in this browser. Nothing is uploaded." />
      <div className="grid gap-4 md:grid-cols-2">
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
      </div>
      <Card>
        <h2>Import a file or text</h2>
        <p className="mb-3.5 text-sm text-muted-foreground">
          PGN from any site (one game or many), a Chess.com month (<code>{'{"games":[…]}'}</code>) or a full Chess.com
          export. Games already in your library are skipped.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <div
            className={cn(
              'content-center rounded-2xl border-[1.5px] border-dashed bg-muted px-6 py-8 text-center text-muted-foreground transition-[border-color,background-color] duration-150',
              over
                ? 'border-primary bg-accent text-foreground'
                : 'border-[color-mix(in_srgb,var(--muted)_45%,var(--line))]',
            )}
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
            <Tile size="lg" tone="soft" className="mx-auto mb-2.5">
              <Icon name="file" />
            </Tile>
            <b className="mb-0.5 block text-foreground">Drop .pgn or .json files here</b>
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
          <div className="flex flex-col">
            <p className="mb-1.5 text-sm text-muted-foreground">
              Or paste text{text && ` (${(text.length / 1024).toFixed(0)} KB from ${source})`}
            </p>
            <Textarea
              className="min-h-35 flex-1 resize-y font-mono text-xs"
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
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2.5">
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
            <span className="text-xs text-muted-foreground">
              {progress[0].toLocaleString()} / {progress[1].toLocaleString()} games
            </span>
          )}
        </div>
        {busy && <progress className="mt-2 w-full" value={progress?.[0] ?? 0} max={progress?.[1] ?? 1} />}
        {error && <p className="mt-2.5 text-destructive">{error}</p>}
      </Card>

      {summary && (
        <Card>
          <h2>
            {summary.kind === 'chesscom-sync' || summary.kind === 'lichess-sync' ? 'Sync finished' : 'Import finished'}
          </h2>
          <div className="stat3">
            <div>
              <div className="big text-ok">{summary.added.toLocaleString()}</div>
              <div className="text-xs text-muted-foreground">added</div>
            </div>
            <div>
              <div className="big">{summary.duplicates.toLocaleString()}</div>
              <div className="text-xs text-muted-foreground">already in library</div>
            </div>
            <div>
              <div className={cn('big', summary.failed && 'text-destructive')}>{summary.failed.toLocaleString()}</div>
              <div className="text-xs text-muted-foreground">could not be read</div>
            </div>
          </div>
          {summary.added > 0 && summary.unmatched > 0 && (
            <div className="mb-2.5 rounded-xl bg-accent px-3.5 py-3">
              <p>
                {summary.unmatched.toLocaleString()} added games don't match any of your usernames, so they're left out
                of your stats.
              </p>
              {summary.suggestions.length > 0 && (
                <p className="my-1 text-sm text-muted-foreground">Is one of these you?</p>
              )}
              <div className="flex flex-wrap items-center gap-2.5">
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
          {added > 0 && <KeepDataNote />}
          {summary.rows.length > 0 && (
            <>
              <Button variant="link" onClick={() => setShowRows((v) => !v)}>
                {showRows ? 'Hide' : 'Show'} skipped games ({summary.rows.length}
                {summary.rows.length >= 2000 ? '+' : ''})
              </Button>
              {showRows && (
                <div className="tw max-h-80 overflow-auto">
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
                          <td className="c-meta whitespace-normal">{r.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            <Button asChild>
              <Link to="/">Go to overview</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/games">Browse games</Link>
            </Button>
          </div>
        </Card>
      )}

      {history && history.length > 0 && (
        <Card flush>
          <CardHeader>
            <h2>Recent imports</h2>
          </CardHeader>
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
        </Card>
      )}
    </>
  );
}
