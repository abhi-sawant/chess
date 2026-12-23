import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Platform, type UsernameEntry } from '../db/schema';
import { clearPuzzleCache } from '../puzzles/source';
import { puzzleStore } from '../puzzles/store';
import { rederiveAll } from '../import/rederive';
import MethodSetting from '../review/MethodSetting';
import { useUiPrefs } from '../review/uiPrefs';
import { useUsernames } from '../useGames';
import { useGamesCount } from '../gamesQuery';
import { inspectBackup, type BackupInfo } from '../backup';
import { downloadBackup, useBackupState } from '../ui/backupReminder';
import { clearReviews, deleteLibrary } from '../db/gameFacts';
import { importRunner } from '../import/runner';
import { bulkReview } from '../review/bulkReview';
import { getThemePref, setThemePref, useTheme, type ThemePref } from '../theme';
import Icon from '../ui/Icon';
import AccountCard from '../ui/AccountCard';
import InstallCard from '../ui/InstallCard';
import DeleteGamesDialog from '../ui/DeleteGamesDialog';
import RestoreDialog from '../ui/RestoreDialog';
import { useAccount } from '../sync/account';
import { forgetSynced } from '../sync/engine';
import { downloadsDone, getSyncStatus, signOut } from '../sync/scheduler';
import { PLATFORM_LABEL } from '../ui/reviewQueue';
import { returnedToPlace } from '../ui/scrollMemory';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/page-header';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const PLATFORMS: Platform[] = ['chesscom', 'lichess', 'other'];

const ELSEWHERE = ", from your account's cloud copy and from every other signed-in device";
const COLUMN = 'contents min-[1181px]:grid min-[1181px]:min-w-0 min-[1181px]:gap-4';

/** Ends a running bulk review and any import, so nothing is written after a delete. */
async function stopLibraryWork() {
  importRunner().stop();
  const runner = bulkReview();
  runner.cancel();
  // an engine that is still starting can hold this up; its review is dropped anyway once the game is gone
  await Promise.race([runner.whenIdle(), new Promise((r) => setTimeout(r, 5000))]);
}

export default function Settings() {
  const usernames = useUsernames();
  const gameCount = useGamesCount();
  const reviewCount = useLiveQuery(() => db.reviews.count(), []);
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<Platform>('chesscom');
  const [msg, setMsg] = useState('');
  const [backup, setBackup] = useState<{ file: File; info: BackupInfo } | null>(null);
  const [deleting, setDeleting] = useState<{ working: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [ui, setUi] = useUiPrefs();
  useTheme();
  const account = useAccount();
  const { exportedAt } = useBackupState();
  const loc = useLocation();
  useEffect(() => {
    if (returnedToPlace()) return;
    if (loc.hash === '#data' || loc.hash === '#account' || loc.hash === '#app')
      document.getElementById(loc.hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [loc.hash]);
  const themePref = getThemePref();

  async function save(next: UsernameEntry[]) {
    await db.settings.put({ key: 'usernames', value: next });
    await rederiveAll(next);
  }
  async function add() {
    const n = name.trim();
    if (!n || !usernames) return;
    if (usernames.some((u) => u.platform === platform && u.name.toLowerCase() === n.toLowerCase())) return;
    await save([...usernames, { platform, name: n }]);
    setName('');
  }
  async function exportAll() {
    setMsg('Preparing the backup…');
    try {
      await downloadBackup();
      setMsg('');
    } catch (e) {
      setMsg(`Export failed: ${(e as Error).message}`);
    }
  }
  /** Reads what is in the file; the dialog then asks before anything is stored. */
  async function openBackup(file: File) {
    setMsg('Reading the backup…');
    try {
      setBackup({ file, info: await inspectBackup(file) });
      setMsg('');
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  const working = () => bulkReview().getState().status !== 'idle' || importRunner().getState().running;
  function askClearAll() {
    if (account) {
      setDeleting({ working: working() });
      return;
    }
    const ask =
      'Delete all games, reviews, annotations and import history from this browser? Export a backup first if you want to keep them.';
    if (window.confirm(working() ? `${ask} The running review or import will be stopped.` : ask)) void clearAll('here');
  }
  async function clearAll(where: 'everywhere' | 'here') {
    setDeleting(null);
    try {
      if (where === 'here' && account) {
        setMsg('Signing out…');
        const lost = await signOut();
        if (lost) {
          const ask = `${lost.toLocaleString()} ${lost === 1 ? 'change is' : 'changes are'} not in your account yet, because the upload failed. Delete the games here anyway? What was not uploaded can be lost.`;
          if (!window.confirm(ask)) {
            setMsg('');
            return;
          }
          await signOut(true);
        }
      }
      if (getSyncStatus().state === 'syncing') setMsg('Waiting for the download from your account to finish…');
      await downloadsDone();
      setMsg('Deleting…');
      await stopLibraryWork();
      // only here: without this, signing in again would take it for a delete and repeat it everywhere
      if (where === 'here') await forgetSynced(db, ['game', 'review', 'annotation']);
      await deleteLibrary(db);
      setMsg('All games deleted.');
    } catch (e) {
      setMsg(`Nothing was deleted: ${(e as Error).message}`);
    }
  }
  async function clearAllReviews() {
    const n = await db.reviews.count();
    if (!n) {
      setMsg('There are no saved reviews.');
      return;
    }
    if (
      !window.confirm(
        `Delete all ${n.toLocaleString()} saved engine reviews from this browser${account ? ELSEWHERE : ''}? Your games and annotations stay. Reviewed games go back to unreviewed and need a new analysis. Export a backup first if you want to keep them.`,
      )
    )
      return;
    if (!account) await forgetSynced(db, ['review']);
    await clearReviews(db);
    setMsg(`Deleted ${n.toLocaleString()} reviews.`);
  }
  async function resetPuzzles() {
    if (
      !window.confirm(
        `Delete your puzzle rating, history and Storm/Streak/Rush scores from this browser${account ? ELSEWHERE : ''}? Export a backup first if you want to keep them.`,
      )
    )
      return;
    if (!account) await forgetSynced(db, ['puzzleRun', 'puzzleAttempt', 'setting:puzzleRating']);
    await puzzleStore.clear();
    await clearPuzzleCache();
    setMsg('Puzzle progress reset.');
  }

  return (
    <>
      <PageHeader
        title="Settings"
        note={account ? 'Stored in this browser and synced to your account' : 'Stored in this browser only'}
      />
      {/* Two columns on a wide window; one column otherwise, with the licenses last. */}
      <div className="flex flex-col gap-4 min-[1181px]:grid min-[1181px]:grid-cols-2 min-[1181px]:items-start">
        <div className={COLUMN}>
          <Card>
            <h2>Your usernames</h2>
            <p className="mb-2.5 text-sm text-muted-foreground">
              Games are matched to you by these names, which decides your colour and result. Add one per platform you
              play on. Changing the list updates every stored game.
            </p>
            {usernames?.length === 0 && (
              <p className="text-sm text-muted-foreground">None yet. Add your Chess.com or Lichess username below.</p>
            )}
            <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
              {usernames?.map((u) => (
                <span
                  key={`${u.platform}:${u.name}`}
                  className="inline-flex items-center gap-2 rounded-full border border-border bg-muted py-1 pr-1.5 pl-3 font-medium"
                >
                  {u.name} <span className="text-xs text-muted-foreground">{PLATFORM_LABEL[u.platform]}</span>
                  <button
                    className="size-5.5 rounded-full border-0 bg-transparent p-0 text-muted-foreground"
                    aria-label={`Remove ${u.name}`}
                    onClick={() => void save(usernames.filter((x) => x !== u))}
                  >
                    <Icon name="x" size="sm" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Select value={platform} onValueChange={(v) => setPlatform(v as Platform)}>
                <SelectTrigger aria-label="Platform">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PLATFORMS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {PLATFORM_LABEL[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                placeholder="Username"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void add()}
              />
              <Button onClick={() => void add()} disabled={!name.trim()}>
                Add
              </Button>
            </div>
          </Card>

          <AccountCard />

          <Card id="data">
            <h2>Your data</h2>
            <p className="mb-2.5 text-sm text-muted-foreground">
              {account ? (
                <>
                  Everything is stored in this browser ({gameCount !== undefined ? gameCount.toLocaleString() : '…'}{' '}
                  games) and synced to your account. A backup file is still a good idea.
                </>
              ) : (
                <>
                  Everything is stored only in this browser (
                  {gameCount !== undefined ? gameCount.toLocaleString() : '…'} games). Clearing site data or switching
                  browsers loses it, so keep a backup or sign in above to sync.
                </>
              )}{' '}
              {exportedAt
                ? `Last backup exported here: ${new Date(exportedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}.`
                : 'No backup exported from this browser yet.'}
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button onClick={() => void exportAll()} disabled={gameCount === undefined}>
                <Icon name="database" />
                Export backup
              </Button>
              <Button variant="outline" onClick={() => fileRef.current?.click()}>
                Restore from backup
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".jsonl,.json"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = ''; // so the same file can be picked again
                  if (file) void openBackup(file);
                }}
              />
              <Button variant="danger" onClick={askClearAll} disabled={!gameCount}>
                Delete all games
              </Button>
              <Button variant="danger" onClick={() => void clearAllReviews()} disabled={!reviewCount}>
                Delete all reviews
              </Button>
              <Button variant="danger" onClick={() => void resetPuzzles()}>
                Reset puzzle progress
              </Button>
            </div>
            <p className="mt-2 text-sm text-muted-foreground empty:hidden" role="status">
              {msg}
            </p>
            {deleting && (
              <DeleteGamesDialog
                working={deleting.working}
                onClose={() => setDeleting(null)}
                onDelete={(where) => void clearAll(where)}
              />
            )}
            {backup && (
              <RestoreDialog
                {...backup}
                onClose={() => setBackup(null)}
                onDone={(m) => {
                  setBackup(null);
                  setMsg(m);
                }}
              />
            )}
          </Card>

          <Card className="max-[1180px]:order-last">
            <h2>Engine and licenses</h2>
            <p className="text-sm text-muted-foreground">
              Game review runs <strong>Stockfish 19</strong> on your device through WebAssembly; no game is sent
              anywhere to be analysed. Stockfish is free software under the GNU General Public License v3. Source:{' '}
              <a
                href="https://github.com/official-stockfish/Stockfish/releases/tag/sf_19"
                target="_blank"
                rel="noreferrer"
              >
                Stockfish 19 (sf_19)
              </a>
              , WebAssembly build{' '}
              <a href="https://github.com/nmrugg/stockfish.js" target="_blank" rel="noreferrer">
                stockfish.js 19.0.2
              </a>{' '}
              by Nathan Rugg. Full text:{' '}
              <a href={`${import.meta.env.BASE_URL}engines/LICENSE-GPL-3.0.txt`} target="_blank" rel="noreferrer">
                GPL-3.0
              </a>
              . Board pieces are the Fresca set by sadsnake1, from{' '}
              <a
                href="https://github.com/lichess-org/lila/tree/master/public/piece/fresca"
                target="_blank"
                rel="noreferrer"
              >
                lichess
              </a>
              , used under{' '}
              <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noreferrer">
                CC BY-NC-SA 4.0
              </a>{' '}
              (unmodified, non-commercial). Puzzles come from the{' '}
              <a href="https://database.lichess.org/#puzzles" target="_blank" rel="noreferrer">
                lichess.org open puzzle database
              </a>
              , released under CC0 (public domain).
            </p>
          </Card>
        </div>
        <div className={COLUMN}>
          <Card>
            <h2>Game review</h2>
            <div className="grid gap-2">
              <MethodSetting />
              <label className="flex flex-nowrap items-start gap-2.5">
                <Checkbox checked={ui.sounds} onCheckedChange={(v) => setUi({ sounds: v === true })} /> Move sounds
              </label>
              <label className="flex flex-nowrap items-start gap-2.5">
                <Checkbox checked={ui.arrows} onCheckedChange={(v) => setUi({ arrows: v === true })} /> Show best-move
                arrows on the board
              </label>
              <p className="text-sm text-muted-foreground">
                Green is the best move, blue is the only good move, grey is a close alternative and red is a threat.
              </p>
              <label className="flex flex-nowrap items-start gap-2.5">
                <Checkbox checked={ui.badges} onCheckedChange={(v) => setUi({ badges: v === true })} /> Show move
                classification badges on the board
              </label>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Optional online lookups. Both are off until you turn them on and send only the board position (FEN) to
                lichess.org, never your games or usernames. If the explorer asks for a Lichess API token, add it in the
                Lichess sync card on the Import page.
              </p>
              <label className="flex flex-nowrap items-start gap-2.5">
                <Checkbox checked={ui.explorer} onCheckedChange={(v) => setUi({ explorer: v === true })} /> Opening
                explorer (Masters and Lichess databases)
              </label>
              <label className="flex flex-nowrap items-start gap-2.5">
                <Checkbox checked={ui.tablebase} onCheckedChange={(v) => setUi({ tablebase: v === true })} /> Endgame
                tablebase (7 pieces or fewer)
              </label>
            </div>
          </Card>

          <Card>
            <h2>Appearance</h2>
            <div className="setting">
              <div>
                <b>Theme</b>
                <small>System follows your device's light or dark setting.</small>
              </div>
              <ButtonGroup aria-label="Theme">
                {(['system', 'light', 'dark'] as ThemePref[]).map((t) => (
                  <ButtonGroupItem key={t} active={themePref === t} onClick={() => setThemePref(t)}>
                    {t[0].toUpperCase() + t.slice(1)}
                  </ButtonGroupItem>
                ))}
              </ButtonGroup>
            </div>
          </Card>

          <InstallCard />
        </div>
      </div>
    </>
  );
}
