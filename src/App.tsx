import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Dashboard from './views/Dashboard';
import NotFound from './views/NotFound';
import Icon from './ui/Icon';
import Search from './ui/Search';
import Sidebar, { MenuDrawer } from './ui/Sidebar';
import BulkReviewStatus from './ui/BulkReviewStatus';
import ImportStatus from './ui/ImportStatus';
import SyncStatus from './ui/SyncStatus';
import PwaPrompt from './ui/PwaPrompt';
import UndoRemoved from './ui/UndoRemoved';
import DownloadNote from './ui/DownloadNote';
import FirstSyncDialog from './ui/FirstSyncDialog';
import ErrorBoundary from './ui/ErrorBoundary';
import { forgetFailedPages, lazyPage } from './ui/lazyPage';
import PageProgress from './ui/PageProgress';
import { cleanPath, pageTitle, useOwnTitle } from './ui/pageTitle';
import { sectionPage } from './ui/subPages';
import Status from './ui/Status';
import { announce } from './ui/announce';
import { useNarrow } from './ui/useNarrow';
import { useScrollMemory } from './ui/scrollMemory';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';

// Every page but the first screen is a chunk of its own, loaded when it is opened.
const Games = lazyPage(() => import('./views/Games').then((m) => m.default));
const Review = lazyPage(() => import('./views/Review').then((m) => m.default));
const Openings = lazyPage(() => import('./views/Openings').then((m) => m.default));
const Insights = lazyPage(() => import('./views/Insights').then((m) => m.default));
const PlayPage = lazyPage(() => import('./play/PlayPage').then((m) => m.default));
const EndgamesPage = lazyPage(() => import('./play/EndgamesPage').then((m) => m.default));
const Analysis = lazyPage(() => import('./views/Analysis').then((m) => m.default));
const OpeningTrainer = lazyPage(() => import('./views/OpeningTrainer').then((m) => m.default));
const OpeningCourse = lazyPage(() => import('./views/OpeningCourse').then((m) => m.default));
const Repertoire = lazyPage(() => import('./views/Repertoire').then((m) => m.default));
const ImportView = lazyPage(() => import('./views/Import').then((m) => m.default));
const Scout = lazyPage(() => import('./views/Scout').then((m) => m.default));
const Settings = lazyPage(() => import('./views/Settings').then((m) => m.default));
const Puzzles = lazyPage(() => import('./views/Puzzles').then((m) => m.default));
const PuzzleTrain = lazyPage(() => import('./views/Puzzles').then((m) => m.PuzzleTrain));
const PuzzleSingle = lazyPage(() => import('./views/Puzzles').then((m) => m.PuzzleSingle));
const PuzzleDaily = lazyPage(() => import('./views/Puzzles').then((m) => m.PuzzleDaily));
const PuzzleReview = lazyPage(() => import('./views/PuzzleReview').then((m) => m.default));
const PuzzleRun = lazyPage(() => import('./views/Puzzles').then((m) => m.PuzzleRun));
const PuzzleRunPage = lazyPage(() => import('./views/Puzzles').then((m) => m.PuzzleRunPage));
const PuzzleThemes = lazyPage(() => import('./views/PuzzleThemes').then((m) => m.default));
const PuzzleOpenings = lazyPage(() => import('./views/PuzzleThemes').then((m) => m.PuzzleOpenings));
const PuzzleDashboard = lazyPage(() => import('./views/PuzzleDashboard').then((m) => m.default));
const PuzzleHistory = lazyPage(() => import('./views/PuzzleDashboard').then((m) => m.PuzzleHistory));
const PuzzleGuess = lazyPage(() => import('./views/PuzzleGuess').then((m) => m.default));
const PuzzleGuessGame = lazyPage(() => import('./views/PuzzleGuess').then((m) => m.PuzzleGuessGame));
const PuzzleSpot = lazyPage(() => import('./views/PuzzleSpot').then((m) => m.default));
const PuzzleSets = lazyPage(() => import('./views/PuzzleSets').then((m) => m.default));
const PuzzleSetPage = lazyPage(() => import('./views/PuzzleSets').then((m) => m.PuzzleSetPage));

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
  const searchButton = useRef<HTMLButtonElement>(null);
  useEffect(() => setSearching(false), [loc.pathname, loc.search]);

  const path = cleanPath(loc.pathname);
  const title = pageTitle(loc.pathname, loc.search);
  const own = useOwnTitle();
  const inSection = sectionPage(loc.pathname, loc.search);
  // the review page shows the players under the bar as well
  const barOwn = path.startsWith('/game/') ? undefined : own;
  // In a very low window these have the menu button in their own header (review/ui/ShortMenu.tsx).
  const boardPage = /^\/game\/[^/]+\/review$|^\/analysis$|^\/play$|^\/openings\/learn\/[^/]+$/.test(path);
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

  useEffect(() => {
    document.title = `${own ?? title ?? 'Page not found'} · Chess Stats`;
  }, [own, title]);
  useScrollMemory();
  useLayoutEffect(() => forgetFailedPages(), [loc.pathname]);

  const main = useRef<HTMLElement>(null);
  // A new page: say its name, and put the focus in it unless the page took it. The first page needs neither.
  const page = `${path} ${title}`;
  const shown = useRef(page);
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    announce(title ?? 'Page not found');
    if (!main.current?.contains(document.activeElement)) main.current?.focus({ preventScroll: true });
  }, [page, title]);

  return (
    <div
      className={cn(
        'mx-auto grid max-w-420 grid-cols-[min(14.75rem,30vw)_minmax(0,1fr)] gap-6 pt-4 pr-7 pb-4 pl-4 max-[960px]:grid-cols-[minmax(0,1fr)] max-[960px]:gap-3.5 max-[960px]:px-3 max-[960px]:pt-2.5 max-[960px]:pb-8',
        boardPage && 'review-short:py-1.5',
      )}
    >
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
      <Status />
      {!narrow && <Sidebar />}

      <div className="flex min-w-0 flex-col gap-4">
        {narrow && (
          <header className={cn('flex h-10 items-center gap-2', boardPage && 'review-short:hidden')}>
            <MenuDrawer />
            {searching ? (
              <Search
                onClose={() => {
                  flushSync(() => setSearching(false));
                  searchButton.current?.focus();
                }}
              />
            ) : (
              <>
                {/* the page's own h1 is for screen readers at this width */}
                <span
                  className={cn(
                    'min-w-0 flex-1 px-1 font-bold tracking-tight',
                    // an opening's name can be long: two lines rather than half of it
                    barOwn ? 'line-clamp-2 text-base leading-5' : 'truncate text-xl',
                  )}
                  aria-hidden="true"
                >
                  {!title ? (
                    'Not found'
                  ) : inSection ? (
                    <>
                      {inSection.section}
                      {inSection.page && <span className="font-medium text-muted-foreground"> / {inSection.page}</span>}
                    </>
                  ) : (
                    (barOwn ?? title)
                  )}
                </span>
                <ImportStatus compact />
                <BulkReviewStatus compact />
                <SyncStatus />
                <Button
                  ref={searchButton}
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
          <DownloadNote />
          <ErrorBoundary level="page" resetKey={loc.key}>
            <Suspense fallback={<PageSkeleton />}>
              <Routes>
                <Route path="/" element={<Dashboard />} />
                <Route path="/games" element={<Games />} />
                <Route path="/game/:id/review" element={<Review />} />
                <Route path="/analysis" element={<Analysis />} />
                <Route path="/play" element={<PlayPage />} />
                <Route path="/endgames" element={<EndgamesPage />} />
                <Route path="/openings" element={<Openings />} />
                <Route path="/openings/learn" element={<OpeningTrainer />} />
                <Route path="/openings/learn/:slug" element={<OpeningCourse />} />
                <Route path="/openings/repertoire" element={<Repertoire />} />
                <Route path="/insights" element={<Insights />} />
                <Route path="/import" element={<ImportView />} />
                <Route path="/scout" element={<Scout />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/puzzles" element={<PuzzleDashboard />} />
                <Route path="/puzzles/train" element={<Puzzles />} />
                <Route path="/puzzles/train/:angle" element={<PuzzleTrain />} />
                <Route path="/puzzles/p/:id" element={<PuzzleSingle />} />
                <Route path="/puzzles/daily" element={<PuzzleDaily />} />
                <Route path="/puzzles/review" element={<PuzzleReview />} />
                <Route path="/puzzles/themes" element={<PuzzleThemes />} />
                <Route path="/puzzles/openings" element={<PuzzleOpenings />} />
                <Route path="/puzzles/storm" element={<PuzzleRun kind="storm" />} />
                <Route path="/puzzles/streak" element={<PuzzleRun kind="streak" />} />
                <Route path="/puzzles/rush" element={<PuzzleRun kind="rush" />} />
                <Route path="/puzzles/runs/:run" element={<PuzzleRunPage />} />
                <Route path="/puzzles/history" element={<PuzzleHistory />} />
                {/* the exercises and the offline download once had a page of their own */}
                <Route path="/puzzles/more" element={<Navigate to="/puzzles" replace />} />
                <Route path="/puzzles/guess" element={<PuzzleGuess />} />
                <Route path="/puzzles/guess/:id" element={<PuzzleGuessGame />} />
                <Route path="/puzzles/spot" element={<PuzzleSpot />} />
                <Route path="/puzzles/sets" element={<PuzzleSets />} />
                <Route path="/puzzles/sets/:id" element={<PuzzleSetPage />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      <PwaPrompt />
      <UndoRemoved />
      <FirstSyncDialog />
    </div>
  );
}
