import { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import Dashboard from './views/Dashboard';
import Games from './views/Games';
import Openings from './views/Openings';
import Review from './views/Review';
import ImportView from './views/Import';
import Settings from './views/Settings';
import Puzzles, { PuzzleDaily, PuzzleRun, PuzzleSingle, PuzzleTrain } from './views/Puzzles';
import PuzzleThemes, { PuzzleOpenings } from './views/PuzzleThemes';
import PuzzleDashboard, { PuzzleHistory } from './views/PuzzleDashboard';
import NotFound from './views/NotFound';
import { usePuzzleProfile } from './puzzles/store';
import Icon, { type IconName } from './ui/Icon';
import Search from './ui/Search';
import BulkReviewStatus from './ui/BulkReviewStatus';
import SyncStatus from './ui/SyncStatus';
import PwaPrompt from './ui/PwaPrompt';
import FirstSyncDialog from './ui/FirstSyncDialog';
import { promptInstall, usePwa } from './pwa/pwa';
import { useAccount } from './sync/account';
import { reviewQueue, useReviewedIds } from './ui/reviewQueue';
import { useGames } from './useGames';
import { setThemePref, useTheme } from './theme';
import { openingTree } from './stats';

const TITLES: Record<string, string> = {
  '/': 'Overview',
  '/games': 'Games',
  '/openings': 'Openings',
  '/import': 'Import',
  '/settings': 'Settings',
  '/puzzles': 'Puzzles',
  '/puzzles/themes': 'Themes',
  '/puzzles/openings': 'Openings',
  '/puzzles/storm': 'Storm',
  '/puzzles/streak': 'Streak',
  '/puzzles/rush': 'Rush',
  '/puzzles/daily': 'Daily puzzle',
  '/puzzles/dashboard': 'Dashboard',
  '/puzzles/history': 'History',
};

function NavItem({
  to,
  icon,
  label,
  end,
  extra,
  active,
}: {
  to: string;
  icon: IconName;
  label: string;
  end?: boolean;
  extra?: React.ReactNode;
  active?: boolean;
}) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `nav${(active ?? isActive) ? ' active' : ''}`}>
      <span className="tile">
        <Icon name={icon} />
      </span>
      {label}
      {extra}
    </NavLink>
  );
}

export default function App() {
  const games = useGames();
  const reviewed = useReviewedIds();
  const puzzleRating = usePuzzleProfile();
  const theme = useTheme();
  const account = useAccount();
  const pwa = usePwa();
  const loc = useLocation();
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [loc.pathname, loc.search]);

  const mine = useMemo(() => (games ?? []).filter((g) => g.myResult), [games]);
  const queue = useMemo(() => (reviewed ? reviewQueue(mine, reviewed) : []), [mine, reviewed]);
  const openingCount = useMemo(() => openingTree(mine).length, [mine]);
  const inReview = /^\/game\/[^/]+\/review\/?$/.test(loc.pathname);
  const inPuzzles = loc.pathname.startsWith('/puzzles');
  const title = inReview
    ? 'Game review'
    : (TITLES[loc.pathname] ??
      (loc.pathname.startsWith('/puzzles/train/')
        ? 'Training'
        : loc.pathname.startsWith('/puzzles/p/')
          ? 'Puzzle'
          : ''));
  const n = (v: number) => <span className="n">{v.toLocaleString()}</span>;
  const known = inReview || title !== '';

  useEffect(() => {
    document.title = known ? `${title} · Chess Stats` : 'Page not found · Chess Stats';
  }, [title, known]);
  // A new page starts at the top; a #fragment (e.g. /settings#account) is scrolled to by the page itself.
  useEffect(() => {
    if (!loc.hash) window.scrollTo(0, 0);
  }, [loc.pathname, loc.hash]);

  return (
    <div className="shell">
      {menu && <div className="scrim" onClick={() => setMenu(false)} />}
      <aside className={`sidebar${menu ? ' open' : ''}`} aria-label="Main">
        <Link to="/" className="brand">
          <span className="logo" aria-hidden="true">
            {Array.from({ length: 9 }, (_, i) => (
              <i key={i} />
            ))}
          </span>
          Chess Stats
        </Link>
        <nav style={{ display: 'grid', gap: 3 }}>
          <NavItem to="/" end icon="overview" label="Overview" />
          <NavItem
            to="/games"
            icon="games"
            label="Games"
            extra={games ? n(games.length) : null}
            active={loc.pathname === '/games' && !loc.search.includes('review=todo')}
          />
          <NavItem to="/openings" icon="openings" label="Openings" extra={mine.length ? n(openingCount) : null} />
          <NavLink
            to="/games?review=todo"
            className={() => `nav${loc.pathname === '/games' && loc.search.includes('review=todo') ? ' active' : ''}`}
          >
            <span className="tile">
              <Icon name="review" />
            </span>
            To review{queue.length > 0 && <span className="badge">{queue.length}</span>}
          </NavLink>
        </nav>
        <div className="navgrp">Train</div>
        <nav style={{ display: 'grid', gap: 3 }}>
          <NavItem
            to="/puzzles"
            icon="puzzle"
            label="Puzzles"
            active={inPuzzles}
            extra={puzzleRating?.games ? n(Math.round(puzzleRating.rating)) : null}
          />
        </nav>
        <div className="navgrp">Data</div>
        <nav style={{ display: 'grid', gap: 3 }}>
          <NavItem to="/import" icon="import" label="Import" />
          <NavItem to="/settings" icon="settings" label="Settings" />
          {pwa.canInstall && (
            <button className="nav" onClick={() => void promptInstall()}>
              <span className="tile">
                <Icon name="down" />
              </span>
              Install app
            </button>
          )}
        </nav>
        <div className="privacy">
          <span className="t">
            <Icon name="lock" />
          </span>
          <b>Private by design</b>
          {account ? (
            <>
              <p>
                {games ? `${games.length.toLocaleString()} game${games.length === 1 ? '' : 's'}` : 'Your games'} live in
                this browser and are backed up to your account.
              </p>
              <Link to="/settings#account">Account and sync</Link>
            </>
          ) : (
            <>
              <p>
                {games ? `${games.length.toLocaleString()} game${games.length === 1 ? '' : 's'}` : 'Your games'} live
                only in this browser. Keep a backup before clearing site data.
              </p>
              <Link to="/settings#data">Back up games</Link>
            </>
          )}
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button className="iconbtn menubtn" onClick={() => setMenu(true)} aria-label="Open menu">
            <Icon name="menu" />
          </button>
          <div className="crumb">
            {inReview ? (
              <>
                <Link to="/games">Games</Link>
                <Icon name="chevron" size="sm" />
                <b>Review</b>
              </>
            ) : inPuzzles && loc.pathname !== '/puzzles' ? (
              <>
                <Link to="/puzzles">Puzzles</Link>
                <Icon name="chevron" size="sm" />
                <b>{title}</b>
              </>
            ) : (
              <b>{known ? title : 'Not found'}</b>
            )}
          </div>
          <Search />
          <BulkReviewStatus />
          <SyncStatus />
          <button
            className="iconbtn"
            onClick={() => setThemePref(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title="Toggle theme"
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
          <Link to="/import" className="btnlink primary hide-sm" style={{ height: 40, borderRadius: 12 }}>
            <Icon name="import" />
            Import games
          </Link>
        </header>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/games" element={<Games />} />
          <Route path="/game/:id/review" element={<Review />} />
          <Route path="/openings" element={<Openings />} />
          <Route path="/import" element={<ImportView />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/puzzles" element={<Puzzles />} />
          <Route path="/puzzles/train/:angle" element={<PuzzleTrain />} />
          <Route path="/puzzles/p/:id" element={<PuzzleSingle />} />
          <Route path="/puzzles/daily" element={<PuzzleDaily />} />
          <Route path="/puzzles/themes" element={<PuzzleThemes />} />
          <Route path="/puzzles/openings" element={<PuzzleOpenings />} />
          <Route path="/puzzles/storm" element={<PuzzleRun kind="storm" />} />
          <Route path="/puzzles/streak" element={<PuzzleRun kind="streak" />} />
          <Route path="/puzzles/rush" element={<PuzzleRun kind="rush" />} />
          <Route path="/puzzles/dashboard" element={<PuzzleDashboard />} />
          <Route path="/puzzles/history" element={<PuzzleHistory />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </div>
      <PwaPrompt />
      <FirstSyncDialog />
    </div>
  );
}
