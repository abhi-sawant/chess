import { Tile } from '@/components/ui/tile';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { importRunner, useImport } from '../import/runner';
import { onLaunchFiles } from '../pwa/launchFiles';
import { cn } from '@/lib/utils';
import { useUiPrefs } from '../review/uiPrefs';
import { useAccount } from '../sync/account';
import { games_ } from '../ui/format';
import Icon from '../ui/Icon';
import ImportHistory from '../ui/ImportHistory';
import ImportResult from '../ui/ImportResult';
import SyncForm, { TaskStatus } from '../ui/SyncForm';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
  const tokenRef = useRef<HTMLInputElement>(null);
  const [missing, setMissing] = useState(false);
  const needsToken = missing && !token;
  return (
    <Card className="flex flex-col">
      <h2>Sync from Lichess</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        Downloads your public games. Lichess needs a personal API token for this. Only your username and the token are
        sent, to lichess.org. Later syncs fetch only newer games.
      </p>
      <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
        <Input
          ref={tokenRef}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="Lichess API token (lip_…)"
          value={token}
          disabled={running}
          onChange={(e) => setUi({ lichessToken: e.target.value.trim() })}
          aria-label="Lichess API token"
          aria-invalid={needsToken}
          aria-describedby={needsToken ? 'token-missing' : undefined}
          className="w-65"
        />
        {needsToken && (
          <p id="token-missing" role="alert" className="w-full text-sm text-destructive">
            Add an API token first.
          </p>
        )}
        <span className="text-xs text-muted-foreground">
          <a href="https://lichess.org/account/oauth/token/create" target="_blank" rel="noreferrer">
            Create a token
          </a>{' '}
          with no boxes ticked. Stored only in this browser; the opening explorer uses it too.
        </span>
      </div>
      <SyncForm
        platform="lichess"
        ready={!!rows}
        check={() => {
          setMissing(!token);
          if (!token) tokenRef.current?.focus();
          return !!token;
        }}
        synced={(name) => {
          const row = rows?.find((r) => r.username === name);
          return row && { at: row.fetchedAt, detail: games_(row.games) };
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
  const { running, task, summary, seen, message } = useImport();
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

  const pick = (list: FileList | File[] | null) => {
    if (!list?.length) return;
    setFiles(Array.from(list));
    setText('');
  };
  const clear = () => {
    setFiles([]);
    setText('');
  };
  // a .pgn opened with the installed app: shown here, ready to import
  const fileCard = useRef<HTMLDivElement>(null);
  const opened = useEffectEvent((list: File[]) => {
    pick(list);
    fileCard.current?.scrollIntoView({ block: 'nearest' });
  });
  useEffect(() => onLaunchFiles((list) => opened(list)), []);
  // a file can be dropped anywhere on the page, which also keeps a miss from opening it instead of the app
  const drop = useEffectEvent(pick);
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setOver(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setOver(false); // it left the window
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setOver(false);
      drop(e.dataTransfer!.files);
    };
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);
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
      {task === 'all' && (running || message) && (
        <Card>
          <h2>Get new games</h2>
          <TaskStatus task="all" />
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <ChesscomSync />
        <LichessSync />
      </div>
      <p className="-mt-1 text-sm text-muted-foreground">
        Preparing for someone? <Link to="/scout">Scout an opponent</Link> to see what they play, apart from your own
        games.
      </p>
      <Card ref={fileCard}>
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
          >
            <Tile size="lg" tone="soft" className="mx-auto mb-2.5">
              <Icon name="file" />
            </Tile>
            <b className="mb-0.5 block text-foreground">Drop .pgn, .pgn.gz or .json files here</b>
            or{' '}
            <Button variant="link" onClick={() => fileRef.current?.click()}>
              choose files
            </Button>{' '}
            from your computer
            <input
              ref={fileRef}
              type="file"
              accept=".pgn,.json,.txt,.gz"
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
                className="min-h-35 flex-1 resize-y font-mono sm:text-xs"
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

      <ImportHistory />
    </>
  );
}
