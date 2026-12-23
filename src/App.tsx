import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import Dashboard from './views/Dashboard';
import NotFound from './views/NotFound';
import Icon from './ui/Icon';
import Search from './ui/Search';
import Sidebar, { MenuDrawer } from './ui/Sidebar';
import BulkReviewStatus from './ui/BulkReviewStatus';
import ImportStatus from './ui/ImportStatus';
import SyncStatus from './ui/SyncStatus';
import PwaPrompt from './ui/PwaPrompt';
import FirstSyncDialog from './ui/FirstSyncDialog';
import ErrorBoundary from './ui/ErrorBoundary';
import { forgetFailedPages, lazyPage } from './ui/lazyPage';
import PageProgress from './ui/PageProgress';
import { useNarrow } from './ui/useNarrow';
import { useScrollMemory } from './ui/scrollMemory';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

// Every page but the first screen is a chunk of its own, loaded when it is opened.
const Games = lazyPage(() => import('./views/Games').then((m) => m.default));
const Review = lazyPage(() => import('./views/Review').then((m) => m.default));
const Openings = lazyPage(() => import('./views/Openings').then((m) => m.default));
const Insights = lazyPage(() => import('./views/Insights').then((m) => m.default));
const Analysis = lazyPage(() => import('./views/Analysis').then((m) => m.default));
const OpeningTrainer = lazyPage(() => import('./views/OpeningTrainer').then((m) => m.default));
const OpeningCourse = lazyPage(() => import('./views/OpeningCourse').then((m) => m.default));
const ImportView = lazyPage(() => import('./views/Import').then((m) => m.default));
const Settings = lazyPage(() => import('./views/Settings').then((m) => m.default));
const Puzzles = lazyPage(() => import('./views/Puzzles').then((m) => m.default));
const PuzzleTrain = lazyPage(() => import('./views/Puzzles').then((m) => m.PuzzleTrain));
const PuzzleSingle = lazyPage(() => import('./views/Puzzles').then((m) => m.PuzzleSingle));
const PuzzleDaily = lazyPage(() => import('./views/Puzzles').then((m) => m.PuzzleDaily));
const PuzzleRun = lazyPage(() => import('./views/Puzzles').then((m) => m.PuzzleRun));
const PuzzleRunPage = lazyPage(() => import('./views/Puzzles').then((m) => m.PuzzleRunPage));
const PuzzleThemes = lazyPage(() => import('./views/PuzzleThemes').then((m) => m.default));
const PuzzleOpenings = lazyPage(() => import('./views/PuzzleThemes').then((m) => m.PuzzleOpenings));
const PuzzleDashboard = lazyPage(() => import('./views/PuzzleDashboard').then((m) => m.default));
const PuzzleHistory = lazyPage(() => import('./views/PuzzleDashboard').then((m) => m.PuzzleHistory));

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

/** Only for the first page of a visit: after that the page before stays up (ui/lazyPage.tsx). */
function PageSkeleton() {
  return (
    <div className="grid gap-4" aria-busy="true">
      <Skeleton className="h-10 w-48" />
      <Skeleton className="h-72 rounded-2xl" />
    </div>
  );
}

export default function App() {
  const loc = useLocation();
  const narrow = useNarrow();
  const [searching, setSearching] = useState(false); // small screens: the search is open over the page title
  useEffect(() => setSearching(false), [loc.pathname, loc.search]);

  const inReview = /^\/game\/[^/]+\/review\/?$/.test(loc.pathname);
  const title = inReview
    ? 'Game review'
    : loc.pathname === '/games' && loc.search.includes('review=todo')
      ? 'To review'
      : (TITLES[loc.pathname] ??
        (loc.pathname.startsWith('/puzzles/train/')
          ? 'Training'
          : loc.pathname.startsWith('/puzzles/p/')
            ? 'Puzzle'
            : loc.pathname.startsWith('/puzzles/runs/')
              ? 'Puzzle run'
              : loc.pathname.startsWith('/openings/learn/')
                ? 'Opening trainer'
                : ''));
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
  useScrollMemory();
  useLayoutEffect(() => forgetFailedPages(), [loc.pathname]);

  const main = useRef<HTMLElement>(null);
  return (
    <div className="mx-auto grid max-w-420 grid-cols-[236px_minmax(0,1fr)] gap-6 pt-4 pr-7 pb-4 pl-4 max-[960px]:grid-cols-[minmax(0,1fr)] max-[960px]:gap-3.5 max-[960px]:px-3 max-[960px]:pt-2.5 max-[960px]:pb-8">
      {/* a button, because a #fragment link would add a history entry */}
      <Button
        className="fixed top-3 left-3 z-70 not-focus-visible:sr-only"
        onClick={() => {
          main.current?.focus();
          main.current?.scrollIntoView();
        }}
      >
        Skip to content
      </Button>
      <PageProgress />
      {!narrow && <Sidebar />}

      <div className="flex min-w-0 flex-col gap-4">
        {narrow && (
          <header className="flex h-10 items-center gap-2">
            <MenuDrawer />
            {searching ? (
              <Search onClose={() => setSearching(false)} />
            ) : (
              <>
                {/* the page's own h1 is for screen readers at this width */}
                <span className="min-w-0 flex-1 truncate px-1 text-xl font-bold tracking-tight" aria-hidden="true">
                  {!known ? 'Not found' : loc.pathname.startsWith('/puzzles') ? 'Puzzles' : title}
                </span>
                <ImportStatus compact />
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
        <main ref={main} tabIndex={-1} className="flex min-w-0 flex-1 flex-col gap-4 outline-none">
          <ErrorBoundary level="page" resetKey={loc.key}>
            <Suspense fallback={<PageSkeleton />}>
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
                <Route path="/puzzles/runs/:run" element={<PuzzleRunPage />} />
                <Route path="/puzzles/history" element={<PuzzleHistory />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      <PwaPrompt />
      <FirstSyncDialog />
    </div>
  );
}
