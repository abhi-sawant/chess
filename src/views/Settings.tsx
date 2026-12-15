import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { db, getUsernames, type Game, type Platform, type UsernameEntry } from '../db/schema';
import { clearPuzzleCache } from '../puzzles/source';
import { puzzleStore } from '../puzzles/store';
import type { Glicko, PuzzleAttempt, PuzzleRun } from '../puzzles/types';
import { rederiveAll } from '../import/importer';
import { useUiPrefs } from '../review/uiPrefs';
import { useGames, useUsernames } from '../useGames';
import { getThemePref, setThemePref, useTheme, type ThemePref } from '../theme';
import Icon from '../ui/Icon';
import AccountCard from '../ui/AccountCard';
import InstallCard from '../ui/InstallCard';
import { useAccount } from '../sync/account';
import { PLATFORM_LABEL } from '../ui/reviewQueue';

const PLATFORMS: Platform[] = ['chesscom', 'lichess', 'other'];

export default function Settings() {
  const usernames = useUsernames();
  const games = useGames();
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<Platform>('chesscom');
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [ui, setUi] = useUiPrefs();
  useTheme();
  const account = useAccount();
  const loc = useLocation();
  useEffect(() => {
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
    const data = {
      version: 2,
      exportedAt: new Date().toISOString(),
      usernames: await getUsernames(),
      games: await db.games.toArray(),
      puzzleRating: await puzzleStore.profile(),
      puzzleAttempts: await db.puzzleAttempts.toArray(),
      puzzleRuns: await db.puzzleRuns.toArray(),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess-stats-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
  async function restore(file: File) {
    try {
      const data = JSON.parse(await file.text()) as {
        version?: number;
        usernames?: UsernameEntry[];
        games?: Game[];
        puzzleRating?: Glicko;
        puzzleAttempts?: PuzzleAttempt[];
        puzzleRuns?: PuzzleRun[];
      };
      if ((data.version !== 1 && data.version !== 2) || !Array.isArray(data.games))
        throw new Error('Not a Chess Stats backup file.');
      for (let i = 0; i < data.games.length; i += 500) await db.games.bulkPut(data.games.slice(i, i + 500));
      if (data.usernames?.length) await db.settings.put({ key: 'usernames', value: data.usernames });
      // puzzle progress (version 2): replaces what is here, ids included
      if (data.puzzleAttempts?.length) {
        await db.puzzleAttempts.clear();
        await db.puzzleAttempts.bulkPut(data.puzzleAttempts);
      }
      if (data.puzzleRuns?.length) {
        await db.puzzleRuns.clear();
        await db.puzzleRuns.bulkPut(data.puzzleRuns);
      }
      if (data.puzzleRating?.games) await puzzleStore.saveProfile(data.puzzleRating);
      setMsg(
        `Restored ${data.games.length.toLocaleString()} games${data.puzzleAttempts?.length ? ` and ${data.puzzleAttempts.length.toLocaleString()} puzzle results` : ''}.`,
      );
    } catch (e) {
      setMsg(`Restore failed: ${(e as Error).message}`);
    }
  }
  async function clearAll() {
    const msg = account
      ? "Delete all games, reviews and annotations from this browser AND from your account's cloud copy? Export a backup first if you want to keep them."
      : 'Delete all games and import history from this browser? Export a backup first if you want to keep them.';
    if (!window.confirm(msg)) return;
    await db.games.clear();
    await db.imports.clear();
    await db.reviews.clear();
    await db.annotations.clear();
    setMsg('All games deleted.');
  }
  async function resetPuzzles() {
    if (
      !window.confirm(
        `Delete your puzzle rating, history and Storm/Streak/Rush scores from this browser${account ? " and from your account's cloud copy" : ''}? Export a backup first if you want to keep them.`,
      )
    )
      return;
    await puzzleStore.clear();
    await clearPuzzleCache();
    setMsg('Puzzle progress reset.');
  }

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Settings</h1>
          <p className="sub">
            {account ? 'Stored in this browser and synced to your account' : 'Stored in this browser only'}
          </p>
        </div>
      </div>
      <section className="card">
        <h2>Your usernames</h2>
        <p className="muted" style={{ marginBottom: 10 }}>
          Games are matched to you by these names, which decides your colour and result. Add one per platform you play
          on. Changing the list updates every stored game.
        </p>
        {usernames?.length === 0 && <p className="muted">None yet. Add your Chess.com or Lichess username below.</p>}
        <div className="row" style={{ marginBottom: 10 }}>
          {usernames?.map((u) => (
            <span key={`${u.platform}:${u.name}`} className="userchip">
              {u.name} <span className="muted">{PLATFORM_LABEL[u.platform]}</span>
              <button aria-label={`Remove ${u.name}`} onClick={() => void save(usernames.filter((x) => x !== u))}>
                <Icon name="x" size="sm" />
              </button>
            </span>
          ))}
        </div>
        <div className="row">
          <select value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {PLATFORM_LABEL[p]}
              </option>
            ))}
          </select>
          <input
            placeholder="Username"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void add()}
          />
          <button className="primary" onClick={() => void add()} disabled={!name.trim()}>
            Add
          </button>
        </div>
      </section>

      <AccountCard />

      <InstallCard />

      <section className="card">
        <h2>Appearance</h2>
        <div className="setting">
          <div>
            <b>Theme</b>
            <small>System follows your device's light or dark setting.</small>
          </div>
          <div className="seg" role="group" aria-label="Theme">
            {(['system', 'light', 'dark'] as ThemePref[]).map((t) => (
              <button key={t} className={themePref === t ? 'on' : ''} onClick={() => setThemePref(t)}>
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="card">
        <h2>Game review</h2>
        <div style={{ display: 'grid', gap: 8 }}>
          <label className="row">
            <input type="checkbox" checked={ui.sounds} onChange={(e) => setUi({ sounds: e.target.checked })} /> Move
            sounds
          </label>
          <label className="row">
            <input type="checkbox" checked={ui.arrows} onChange={(e) => setUi({ arrows: e.target.checked })} /> Show
            best-move arrows on the board
          </label>
          <label className="row">
            <input type="checkbox" checked={ui.badges} onChange={(e) => setUi({ badges: e.target.checked })} /> Show
            move classification badges on the board
          </label>
          <p className="muted" style={{ marginTop: 6 }}>
            Optional online lookups. Both are off until you turn them on and send only the board position (FEN) to
            lichess.org, never your games or usernames. If the explorer asks for a Lichess API token, add it in the
            Lichess sync card on the Import page.
          </p>
          <label className="row">
            <input type="checkbox" checked={ui.explorer} onChange={(e) => setUi({ explorer: e.target.checked })} />{' '}
            Opening explorer (Masters and Lichess databases)
          </label>
          <label className="row">
            <input type="checkbox" checked={ui.tablebase} onChange={(e) => setUi({ tablebase: e.target.checked })} />{' '}
            Endgame tablebase (7 pieces or fewer)
          </label>
        </div>
      </section>

      <section className="card">
        <h2>Engine and licenses</h2>
        <p className="muted">
          Game review runs <strong>Stockfish 19</strong> on your device through WebAssembly; no game data leaves your
          browser. Stockfish is free software under the GNU General Public License v3. Source:{' '}
          <a href="https://github.com/official-stockfish/Stockfish/releases/tag/sf_19" target="_blank" rel="noreferrer">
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
          . Board pieces use standard Unicode chess symbols. Puzzles come from the{' '}
          <a href="https://database.lichess.org/#puzzles" target="_blank" rel="noreferrer">
            lichess.org open puzzle database
          </a>
          , released under CC0 (public domain).
        </p>
      </section>

      <section className="card" id="data">
        <h2>Your data</h2>
        <p className="muted" style={{ marginBottom: 10 }}>
          {account ? (
            <>
              Everything is stored in this browser ({games ? games.length.toLocaleString() : '…'} games) and synced to
              your account. A backup file is still a good idea.
            </>
          ) : (
            <>
              Everything is stored only in this browser ({games ? games.length.toLocaleString() : '…'} games). Clearing
              site data or switching browsers loses it, so keep a backup or sign in above to sync.
            </>
          )}
        </p>
        <div className="row">
          <button className="primary" onClick={() => void exportAll()} disabled={!games}>
            <Icon name="database" />
            Export backup
          </button>
          <button onClick={() => fileRef.current?.click()}>Restore from backup</button>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            hidden
            onChange={(e) => e.target.files?.[0] && void restore(e.target.files[0])}
          />
          <button className="danger" onClick={() => void clearAll()} disabled={!games?.length}>
            Delete all games
          </button>
          <button className="danger" onClick={() => void resetPuzzles()}>
            Reset puzzle progress
          </button>
        </div>
        {msg && (
          <p className="muted" style={{ marginTop: 8 }}>
            {msg}
          </p>
        )}
      </section>
    </>
  );
}
