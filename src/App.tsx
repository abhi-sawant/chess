import { useEffect, useState } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import Dashboard from './views/Dashboard';
import Games from './views/Games';
import Openings from './views/Openings';
import Insights from './views/Insights';
import Analysis from './views/Analysis';
import OpeningCourse from './views/OpeningCourse';
import OpeningTrainer from './views/OpeningTrainer';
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
import ErrorBoundary from './ui/ErrorBoundary';
import { promptInstall, usePwa } from './pwa/pwa';
import { useAccount } from './sync/account';
import { useGamesCount, useOpeningCount, useReviewQueueCount } from './gamesQuery';
import { setThemePref, useTheme } from './theme';
import { useNarrow } from './ui/useNarrow';
import { Button } from '@/components/ui/button';
import { Tile } from '@/components/ui/tile';
import { cn } from '@/lib/utils';

const TITLES: Record<string, string> = {
  '/': 'Overview',
  '/games': 'Games',
  '/openings': 'Openings',
  '/insights': 'Insights',
  '/analysis': 'Analysis board',
  '/openings/learn': 'Opening trainer',
  '/import': 'Import',
  '/settings': 'Settings',
  '/puzzles': 'Puzzles',
  '/puzzles/train': 'Training',
  '/puzzles/themes': 'Themes',
  '/puzzles/openings': 'Openings',
  '/puzzles/storm': 'Storm',
  '/puzzles/streak': 'Streak',
  '/puzzles/rush': 'Rush',
  '/puzzles/daily': 'Daily puzzle',
  '/puzzles/history': 'History',
};

const NAV =
  'group flex w-full cursor-pointer items-center justify-start gap-3 rounded-xl border-0 bg-transparent px-2 py-1.5 min-[961px]:[@media(max-height:780px)]:py-0.5 text-left text-[length:inherit] leading-[inherit] font-medium text-fg-2 no-underline transition-colors hover:bg-muted data-[active=true]:bg-card data-[active=true]:font-semibold data-[active=true]:text-foreground data-[active=true]:shadow-[0_4px_14px_rgba(17,24,22,0.08)] dark:data-[active=true]:bg-muted dark:data-[active=true]:shadow-none';
const NAV_TILE =
  'size-8 rounded-[9px] group-data-[active=true]:bg-primary group-data-[active=true]:text-primary-foreground';
const NAV_GROUP = 'px-2.5 pt-3 pb-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase';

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
  const { pathname } = useLocation();
  const on = active ?? (end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`));
  return (
    <Link to={to} className={NAV} data-active={on} aria-current={on ? 'page' : undefined}>
      <Tile className={NAV_TILE}>
        <Icon name={icon} />
      </Tile>
      {label}
      {extra}
    </Link>
  );
}

export default function App() {
  const gameCount = useGamesCount();
  const puzzleRating = usePuzzleProfile();
  const theme = useTheme();
  const account = useAccount();
  const pwa = usePwa();
  const loc = useLocation();
  const narrow = useNarrow();
  const [menu, setMenu] = useState(false);
  const [searching, setSearching] = useState(false); // small screens: the search is open over the page title
  useEffect(() => {
    setMenu(false);
    setSearching(false);
  }, [loc.pathname, loc.search]);

  const queueCount = useReviewQueueCount() ?? 0;
  const openingCount = useOpeningCount() ?? 0;
  const inReview = /^\/game\/[^/]+\/review\/?$/.test(loc.pathname);
  const inPuzzles = loc.pathname.startsWith('/puzzles');
  const title = inReview
    ? 'Game review'
    : loc.pathname === '/games' && loc.search.includes('review=todo')
      ? 'To review'
      : (TITLES[loc.pathname] ??
        (loc.pathname.startsWith('/puzzles/train/')
          ? 'Training'
          : loc.pathname.startsWith('/puzzles/p/')
            ? 'Puzzle'
            : loc.pathname.startsWith('/openings/learn/')
              ? 'Opening trainer'
              : ''));
  const n = (v: number) => (
    <span className="ml-auto text-xs font-medium text-muted-foreground">{v.toLocaleString()}</span>
  );
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);
  // The search itself handles Ctrl K while it is on screen; on small screens it has to be opened first.
  useEffect(() => {
    if (!narrow) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearching(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [narrow]);
  const known = inReview || title !== '';

  useEffect(() => {
    document.title = known ? `${title} · Chess Stats` : 'Page not found · Chess Stats';
  }, [title, known]);
  // A new page starts at the top; a #fragment (e.g. /settings#account) is scrolled to by the page itself.
  useEffect(() => {
    if (!loc.hash) window.scrollTo(0, 0);
  }, [loc.pathname, loc.hash]);

  return (
    <div className="mx-auto grid max-w-420 grid-cols-[236px_minmax(0,1fr)] gap-6 pt-4 pr-7 pb-4 pl-4 max-[960px]:grid-cols-[minmax(0,1fr)] max-[960px]:gap-3.5 max-[960px]:px-3 max-[960px]:pt-2.5 max-[960px]:pb-8">
      {menu && (
        <div
          className="fixed inset-0 z-40 hidden bg-black/35 max-[960px]:block"
          aria-hidden="true"
          onClick={() => setMenu(false)}
        />
      )}
      <aside
        id="sidebar"
        className={cn(
          'sticky top-4 flex h-[calc(100vh-32px)] min-h-130 flex-col gap-0.75 overflow-y-auto rounded-[20px] border border-border bg-card px-3 pt-4.5 pb-3 shadow-card',
          'max-[960px]:fixed max-[960px]:top-[calc(10px+env(safe-area-inset-top))] max-[960px]:bottom-[calc(10px+env(safe-area-inset-bottom))] max-[960px]:left-[calc(10px+env(safe-area-inset-left))] max-[960px]:z-50 max-[960px]:h-auto max-[960px]:w-65 max-[960px]:shadow-pop max-[960px]:transition-transform max-[960px]:duration-200 max-[960px]:ease-[cubic-bezier(0.2,0.8,0.2,1)]',
          menu ? 'max-[960px]:translate-x-0' : 'max-[960px]:-translate-x-[110%]',
        )}
        aria-label="Main"
      >
        <Link
          to="/"
          className="mb-3 flex items-center gap-2.5 border-b border-border px-1.5 pb-3.5 text-base font-bold tracking-[-0.01em] text-foreground no-underline"
        >
          <span
            className="grid size-7.5 shrink-0 grid-cols-3 overflow-hidden rounded-lg [&>i]:bg-primary [&>i:nth-child(even)]:bg-accent"
            aria-hidden="true"
          >
            {Array.from({ length: 9 }, (_, i) => (
              <i key={i} />
            ))}
          </span>
          Chess Stats
        </Link>
        {!narrow && (
          <div className="mb-2 flex">
            <Search />
          </div>
        )}
        <nav className="grid gap-0.75">
          <NavItem to="/" end icon="overview" label="Overview" />
          <NavItem
            to="/games"
            icon="games"
            label="Games"
            extra={gameCount !== undefined ? n(gameCount) : null}
            active={loc.pathname === '/games' && !loc.search.includes('review=todo')}
          />
          <NavItem to="/openings" end icon="openings" label="Openings" extra={openingCount ? n(openingCount) : null} />
          <NavItem to="/insights" icon="insights" label="Insights" />
          <NavItem
            to="/games?review=todo"
            icon="review"
            label="To review"
            active={loc.pathname === '/games' && loc.search.includes('review=todo')}
            extra={
              queueCount > 0 ? (
                <span className="ml-auto rounded-full bg-destructive px-1.75 text-xs leading-4.5 font-bold text-white">
                  {queueCount}
                </span>
              ) : null
            }
          />
        </nav>
        <div className={NAV_GROUP}>Train</div>
        <nav className="grid gap-0.75">
          <NavItem
            to="/puzzles"
            icon="puzzle"
            label="Puzzles"
            active={inPuzzles}
            extra={puzzleRating?.games ? n(Math.round(puzzleRating.rating)) : null}
          />
          <NavItem to="/openings/learn" icon="book" label="Opening trainer" />
          <NavItem to="/analysis" icon="analysis" label="Analysis board" />
        </nav>
        <div className={NAV_GROUP}>Data</div>
        <nav className="grid gap-0.75">
          <NavItem to="/import" icon="import" label="Import" />
          <NavItem to="/settings" icon="settings" label="Settings" />
          {pwa.canInstall && (
            <button className={NAV} onClick={() => void promptInstall()}>
              <Tile className={NAV_TILE}>
                <Icon name="down" />
              </Tile>
              Install app
            </button>
          )}
        </nav>
        <div className="mt-auto grid gap-2 pt-3">
          {!narrow && <BulkReviewStatus />}
          <div className="rounded-xl bg-hero px-3 py-2.5 text-xs leading-normal text-hero-muted">
            <b className="block text-sm font-semibold text-hero-foreground">Private by design</b>
            {gameCount !== undefined
              ? `${gameCount.toLocaleString()} game${gameCount === 1 ? '' : 's'}`
              : 'Your games'}{' '}
            live {account ? 'in this browser and are backed up to your account.' : 'only in this browser.'}{' '}
            <Link
              to={account ? '/settings#account' : '/settings#data'}
              className="font-semibold text-hero-foreground underline underline-offset-2"
            >
              {account ? 'Account and sync' : 'Back up games'}
            </Link>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="icon"
              className="text-fg-2"
              onClick={() => setThemePref(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title="Toggle theme"
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
            </Button>
            {!narrow && <SyncStatus />}
            <span className="ml-auto px-1 text-xs text-muted-foreground tabular-nums">v{__APP_VERSION__}</span>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col gap-4">
        {narrow && (
          <header className="flex h-10 items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              className="text-fg-2"
              onClick={() => setMenu(true)}
              aria-label="Open menu"
              aria-expanded={menu}
              aria-controls="sidebar"
            >
              <Icon name="menu" />
            </Button>
            {searching ? (
              <Search onClose={() => setSearching(false)} />
            ) : (
              <>
                {/* the page's own h1 is for screen readers at this width */}
                <span className="min-w-0 flex-1 truncate px-1 text-xl font-bold tracking-tight" aria-hidden="true">
                  {!known ? 'Not found' : inPuzzles ? 'Puzzles' : title}
                </span>
                <BulkReviewStatus compact />
                <SyncStatus />
                <Button
                  variant="outline"
                  size="icon"
                  className="text-fg-2"
                  onClick={() => setSearching(true)}
                  aria-label="Search"
                >
                  <Icon name="search" />
                </Button>
              </>
            )}
          </header>
        )}
        <ErrorBoundary level="page" resetKey={loc.key}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/games" element={<Games />} />
            <Route path="/game/:id/review" element={<Review />} />
            <Route path="/analysis" element={<Analysis />} />
            <Route path="/openings" element={<Openings />} />
            <Route path="/openings/learn" element={<OpeningTrainer />} />
            <Route path="/openings/learn/:slug" element={<OpeningCourse />} />
            <Route path="/insights" element={<Insights />} />
            <Route path="/import" element={<ImportView />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/puzzles" element={<PuzzleDashboard />} />
            <Route path="/puzzles/train" element={<Puzzles />} />
            <Route path="/puzzles/train/:angle" element={<PuzzleTrain />} />
            <Route path="/puzzles/p/:id" element={<PuzzleSingle />} />
            <Route path="/puzzles/daily" element={<PuzzleDaily />} />
            <Route path="/puzzles/themes" element={<PuzzleThemes />} />
            <Route path="/puzzles/openings" element={<PuzzleOpenings />} />
            <Route path="/puzzles/storm" element={<PuzzleRun kind="storm" />} />
            <Route path="/puzzles/streak" element={<PuzzleRun kind="streak" />} />
            <Route path="/puzzles/rush" element={<PuzzleRun kind="rush" />} />
            {/* <Route path="/puzzles/dashboard" element={<PuzzleDashboard />} /> */}
            <Route path="/puzzles/history" element={<PuzzleHistory />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </ErrorBoundary>
      </div>
      <PwaPrompt />
      <FirstSyncDialog />
    </div>
  );
}
