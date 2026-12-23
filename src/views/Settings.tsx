import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { clearPuzzleCache } from '../puzzles/source';
import { puzzleStore } from '../puzzles/store';
import MethodSetting from '../review/MethodSetting';
import { BOARD_COLORS, useUiPrefs } from '../review/uiPrefs';
import { useGamesCount } from '../gamesQuery';
import { inspectBackup, type BackupInfo } from '../backup';
import { downloadBackup, useBackupState } from '../ui/backupReminder';
import { clearReviews, deleteLibrary } from '../db/gameFacts';
import { importRunner } from '../import/runner';
import { bulkReview } from '../review/bulkReview';
import { getThemePref, setThemePref, useTheme, type ThemePref } from '../theme';
import Icon from '../ui/Icon';
import { count_, games_ } from '../ui/format';
import AccountCard from '../ui/AccountCard';
import InstallCard from '../ui/InstallCard';
import NewGamesCard from '../ui/NewGamesCard';
import DeleteGamesDialog from '../ui/DeleteGamesDialog';
import RestoreDialog from '../ui/RestoreDialog';
import UsernamesCard from '../ui/UsernamesCard';
import { useAccount } from '../sync/account';
import type { SyncKind } from '../sync/api';
import { kindsOff, PUZZLE_KINDS } from '../sync/choices';
import { forgetSynced, inAccount } from '../sync/engine';
import { downloadsDone, getSyncStatus, signOut } from '../sync/scheduler';
import { returnedToPlace } from '../ui/scrollMemory';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/page-header';
import { Checkbox } from '@/components/ui/checkbox';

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
  const gameCount = useGamesCount();
  const reviewCount = useLiveQuery(() => db.reviews.count(), []);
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
      'Delete all games, reviews, annotations, stars, lessons, puzzles made from your games and import history from this browser? Export a backup first if you want to keep them.';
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
      if (where === 'here') await forgetSynced(db, ['game', 'review', 'annotation', 'gameMark', 'puzzleCard']);
      await deleteLibrary(db);
      setMsg('All games deleted.');
    } catch (e) {
      setMsg(`Nothing was deleted: ${(e as Error).message}`);
    }
  }
  /** What is deleted here goes everywhere, unless this browser doesn't sync it. */
  const elsewhere = (kind: SyncKind) => (account && !kindsOff().has(kind) ? ELSEWHERE : '');
  async function clearAllReviews() {
    const n = await db.reviews.count();
    if (!n) {
      setMsg('There are no saved reviews.');
      return;
    }
    // the account can only give back what it has: not what this browser doesn't sync or hasn't uploaded yet
    const kept = !!account && (await inAccount(db, account.userId, 'review', { off: kindsOff() }));
    if (
      !window.confirm(
        `Delete ${n === 1 ? 'the one saved engine review' : `all ${n.toLocaleString()} saved engine reviews`} from this browser${elsewhere('review')}? Your games, annotations and lessons stay. Reviewed games go back to unreviewed and need a new analysis. ${kept ? 'Your account keeps them for 30 days, in case you want them back.' : 'Export a backup first if you want to keep them.'}`,
      )
    )
      return;
    if (!account) await forgetSynced(db, ['review']);
    await clearReviews(db);
    setMsg(`Deleted ${count_(n, 'review')}.`);
  }
  async function resetPuzzles() {
    if (
      !window.confirm(
        `Delete your puzzle rating, history, sets and Storm/Streak/Rush scores from this browser${elsewhere('puzzleRun')}? Export a backup first if you want to keep them.`,
      )
    )
      return;
    if (!account) await forgetSynced(db, PUZZLE_KINDS);
    await puzzleStore.clear();
    setMsg('Puzzle progress reset.');
  }
  async function clearPuzzleFiles() {
    const n = await clearPuzzleCache();
    setMsg(
      n ? `Deleted ${n} puzzle ${n === 1 ? 'file' : 'files'}. Your progress is kept.` : 'No puzzles are downloaded.',
    );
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
          <UsernamesCard />

          <NewGamesCard />

          <AccountCard />

          <Card id="data">
            <h2>Your data</h2>
            <p className="mb-2.5 text-sm text-muted-foreground">
              {account ? (
                <>
                  Everything is stored in this browser ({gameCount === undefined ? '…' : games_(gameCount)}) and synced
                  to your account. A backup file is still a good idea.
                </>
              ) : (
                <>
                  Everything is stored only in this browser ({gameCount === undefined ? '…' : games_(gameCount)}
                  ). Clearing site data or switching browsers loses it, so keep a backup or sign in above to sync.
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
              <Button
                variant="outline"
                onClick={() => void clearPuzzleFiles()}
                title="Frees the space the puzzle files take. They download again when you train."
              >
                Clear downloaded puzzles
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
                {ui.safeColors
                  ? 'Blue is the best move, black is the only good move, grey is a close alternative and orange is a threat.'
                  : 'Green is the best move, blue is the only good move, grey is a close alternative and red is a threat.'}
              </p>
              <label className="flex flex-nowrap items-start gap-2.5">
                <Checkbox checked={ui.badges} onCheckedChange={(v) => setUi({ badges: v === true })} /> Show move
                classification badges on the board
              </label>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Optional online lookups. Both are off until you turn them on. They send the board position (FEN) to
                lichess.org, and the explorer also which ratings and speeds to count; never your games or usernames. If
                the explorer asks for a Lichess API token, add it in the Lichess sync card on the Import page.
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
            <div className="setting">
              <div>
                <b>Board</b>
                <small>Used on every board.</small>
              </div>
              <ButtonGroup aria-label="Board colour">
                {BOARD_COLORS.map((c) => (
                  <ButtonGroupItem
                    key={c}
                    active={ui.boardColor === c}
                    onClick={() => setUi({ boardColor: c })}
                    className="max-sm:gap-1 max-sm:px-2"
                  >
                    <span data-board={c} aria-hidden className="flex overflow-hidden rounded-sm">
                      <i className="size-3 bg-board-light max-sm:size-2" />
                      <i className="size-3 bg-board-dark max-sm:size-2" />
                    </span>
                    {c[0].toUpperCase() + c.slice(1)}
                  </ButtonGroupItem>
                ))}
              </ButtonGroup>
            </div>
            <div className="grid gap-2">
              <label className="flex flex-nowrap items-start gap-2.5">
                <Checkbox checked={ui.coordinates} onCheckedChange={(v) => setUi({ coordinates: v === true })} /> Show
                coordinates on the board
              </label>
              <label className="flex flex-nowrap items-start gap-2.5">
                <Checkbox checked={ui.safeColors} onCheckedChange={(v) => setUi({ safeColors: v === true })} />{' '}
                Colour-blind safe arrows and badges
              </label>
            </div>
          </Card>

          <InstallCard />
        </div>
      </div>
    </>
  );
}
