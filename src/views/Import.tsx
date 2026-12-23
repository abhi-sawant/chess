import { Tile } from '@/components/ui/tile';
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { importRunner, useImport } from '../import/runner';
import { cn } from '@/lib/utils';
import { useUiPrefs } from '../review/uiPrefs';
import { useAccount } from '../sync/account';
import Icon from '../ui/Icon';
import ImportResult from '../ui/ImportResult';
import SyncForm, { TaskStatus } from '../ui/SyncForm';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/page-header';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

/** Downloads a player's public games from api.chess.com and imports them. Only the username is sent. */
function ChesscomSync() {
  const months = useLiveQuery(() => db.chesscomMonths.toArray(), []);
  return (
    <Card className="flex flex-col">
      <h2>Sync from Chess.com</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        Downloads your public games and current ratings. Only your username is sent, to api.chess.com. Later syncs fetch
        only months that can have new games.
      </p>
      <SyncForm
        platform="chesscom"
        ready={!!months}
        synced={(name) => {
          const own = months?.filter((m) => m.username === name) ?? [];
          const at = own.reduce((a, m) => (m.fetchedAt > a ? m.fetchedAt : a), '');
          return at ? { at, detail: own.length === 1 ? '1 month' : `${own.length} months` } : undefined;
        }}
        onSync={(name, mine, full) => importRunner().start({ chesscom: name, mine, full })}
      />
    </Card>
  );
}

/** Downloads a player's public games from lichess.org and imports them. Sends the username and the API token. */
function LichessSync() {
  const [ui, setUi] = useUiPrefs();
  const token = ui.lichessToken;
  const { running } = useImport();
  const rows = useLiveQuery(() => db.lichessSync.toArray(), []);
  return (
    <Card className="flex flex-col">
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
          disabled={running}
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
      <SyncForm
        platform="lichess"
        ready={!!token && !!rows}
        synced={(name) => {
          const row = rows?.find((r) => r.username === name);
          return row && { at: row.fetchedAt, detail: `${row.games.toLocaleString()} games` };
        }}
        onSync={(name, mine, full) => importRunner().start({ lichess: name, mine, token, full })}
      />
    </Card>
  );
}

export default function ImportView() {
  const account = useAccount();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { running, task, summary, seen } = useImport();
  const history = useLiveQuery(() => db.imports.orderBy('at').reverse().limit(10).toArray(), []);
  // a result card marks itself, once it has scrolled into view
  useEffect(() => {
    if (!running && !summary && !seen) importRunner().markSeen();
  }, [running, summary, seen]);

  // the text or files stay until their games are in, so a failed or cancelled import can be tried again
  const imported = task === 'file' && summary?.added ? summary.id : undefined;
  useEffect(() => {
    if (imported === undefined) return;
    setFiles([]);
    setText('');
  }, [imported]);

  const pick = (list: FileList | null) => {
    if (!list?.length) return;
    setFiles(Array.from(list));
    setText('');
  };
  const clear = () => {
    setFiles([]);
    setText('');
  };
  function run() {
    if (files.length) {
      importRunner().start({ files, source: files.length === 1 ? files[0].name : `${files.length} files` });
    } else {
      importRunner().start({ text, source: 'Pasted text' });
    }
  }

  return (
    <>
      <PageHeader
        title="Import games"
        note={
          account
            ? 'Games are read in this browser, stored here and synced to your account.'
            : 'Games are read and stored in this browser. Nothing is uploaded.'
        }
      />
      <div className="grid gap-4 md:grid-cols-2">
        <ChesscomSync />
        <LichessSync />
      </div>
      <Card>
        <h2 id="file">Import a file or text</h2>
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
              pick(e.dataTransfer.files);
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
              onChange={(e) => {
                pick(e.target.files);
                e.target.value = ''; // so the same file can be picked again
              }}
            />
          </div>
          {files.length ? (
            <div className="flex min-w-0 flex-col">
              <p className="mb-1.5 text-sm text-muted-foreground">
                {files.length === 1 ? '1 file' : `${files.length} files`} to import
              </p>
              <ul className="m-0 grid max-h-44 list-none gap-1 overflow-auto rounded-xl border p-3 text-sm">
                {files.map((file, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="truncate">{file.name}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      {Math.max(1, Math.round(file.size / 1024)).toLocaleString()} KB
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="flex flex-col">
              <p className="mb-1.5 text-sm text-muted-foreground">Or paste text</p>
              <Textarea
                className="min-h-35 flex-1 resize-y font-mono text-xs"
                aria-label="Games as text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Paste a PGN, a Chess.com month JSON, or the full multi-month JSON"
              />
            </div>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2.5">
          <Button disabled={running || (!files.length && !text.trim())} onClick={run}>
            <Icon name="import" />
            {running && task === 'file' ? 'Importing…' : 'Import games'}
          </Button>
          {(files.length > 0 || text) && (
            <Button variant="outline" onClick={clear}>
              Clear
            </Button>
          )}
        </div>
        <TaskStatus task="file" />
      </Card>

      {summary && <ImportResult key={summary.id} summary={summary} />}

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
