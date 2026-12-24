import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useDueDrills } from '../openings/useDue';
import { useCardCounts, useDailyAttempt, usePuzzleProfile } from '../puzzles/store';
import { promptInstall, usePwa } from '../pwa/pwa';
import { useAccount } from '../sync/account';
import { useGamesCount, useOpeningCount, useReviewQueueCount } from '../gamesQuery';
import { setThemePref, useTheme } from '../theme';
import BulkReviewStatus from './BulkReviewStatus';
import ImportStatus from './ImportStatus';
import Icon, { type IconName } from './Icon';
import Search from './Search';
import { cleanPath } from './pageTitle';
import { INSIGHT_TABS, insightSearch, insightTab, PUZZLE_GROUPS, puzzlePage } from './subPages';
import SyncStatus from './SyncStatus';
import { Button } from '@/components/ui/button';
import { DialogOverlay } from '@/components/ui/dialog';
import { Tile } from '@/components/ui/tile';
import { cn } from '@/lib/utils';

const NAV =
  'group flex w-full cursor-pointer items-center justify-start gap-3 rounded-xl border-0 bg-transparent px-2 py-1.5 min-[961px]:[@media(max-height:780px)]:py-0.5 text-left text-[length:inherit] leading-[inherit] font-medium text-fg-2 no-underline transition-colors hover:bg-muted data-[active=true]:bg-card data-[active=true]:font-semibold data-[active=true]:text-foreground data-[active=true]:shadow-[0_4px_14px_rgba(17,24,22,0.08)] dark:data-[active=true]:bg-muted dark:data-[active=true]:shadow-none';
const NAV_TILE =
  'size-8 min-[961px]:[@media(max-height:780px)]:size-7 rounded-[9px] group-data-[active=true]:bg-primary group-data-[active=true]:text-primary-foreground';
const NAV_GROUP =
  'px-2.5 pt-3 pb-1 min-[961px]:[@media(max-height:780px)]:pt-1.5 min-[961px]:[@media(max-height:780px)]:pb-0.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase';
const PANEL =
  'flex flex-col gap-0.75 overflow-y-auto rounded-[20px] border border-border bg-card px-3 pt-4.5 pb-3 min-[961px]:[@media(max-height:780px)]:gap-0.5 min-[961px]:[@media(max-height:780px)]:pt-3 min-[961px]:[@media(max-height:780px)]:pb-2';

function NavItem({
  to,
  icon,
  label,
  end,
  extra,
  active,
  open,
}: {
  to: string;
  icon: IconName;
  label: string;
  end?: boolean;
  extra?: React.ReactNode;
  active?: boolean;
  /** its pages are listed under it, and the current one is marked there */
  open?: boolean;
}) {
  const pathname = cleanPath(useLocation().pathname);
  const on = active ?? (end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`));
  return (
    <Link to={to} className={NAV} data-active={on} aria-current={on && !open ? 'page' : undefined}>
      <Tile className={NAV_TILE}>
        <Icon name={icon} />
      </Tile>
      {label}
      {extra}
    </Link>
  );
}

const SUB =
  'flex items-center gap-2 rounded-lg px-2.5 py-1.5 min-[961px]:[@media(max-height:780px)]:py-1 font-medium text-fg-2 no-underline transition-colors hover:bg-muted data-[active=true]:bg-accent data-[active=true]:font-semibold data-[active=true]:text-primary';
const BADGE = 'ml-auto rounded-full bg-primary px-1.75 text-xs leading-4.5 font-bold text-primary-foreground';

/** A page inside a section. The current one is scrolled into the panel's view: a long list can put it below the fold. */
function SubItem({ to, on, children }: { to: string; on: boolean; children: React.ReactNode }) {
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const el = link.current;
    const panel = el?.closest('[data-panel]');
    if (!on || !el || !panel) return;
    const box = panel.getBoundingClientRect();
    const at = el.getBoundingClientRect();
    // only the panel scrolls, never the page
    if (at.bottom > box.bottom) panel.scrollTop += at.bottom - box.bottom + 8;
    else if (at.top < box.top) panel.scrollTop -= box.top - at.top + 8;
  }, [on]);
  return (
    <Link ref={link} to={to} className={SUB} data-active={on} aria-current={on ? 'page' : undefined}>
      {children}
    </Link>
  );
}

const SubList = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="mt-0.5 mb-1.5 ml-6 grid gap-0.5 border-l border-border pl-2" role="group" aria-label={label}>
    {children}
  </div>
);

function InsightPages() {
  const { search } = useLocation();
  const current = insightTab(search);
  return (
    <SubList label="Insights">
      {INSIGHT_TABS.map(([tab, label]) => (
        <SubItem key={tab} to={`/insights${insightSearch(search, tab)}`} on={tab === current}>
          {label}
        </SubItem>
      ))}
    </SubList>
  );
}

function PuzzlePages({ due }: { due: number }) {
  const { pathname } = useLocation();
  const daily = useDailyAttempt();
  const current = puzzlePage(decodeURIComponent(pathname));
  return (
    <SubList label="Puzzles">
      {PUZZLE_GROUPS.map((group) => (
        <div key={group.name} className="grid gap-0.5" role="group" aria-label={group.name}>
          <span className="px-2.5 pt-1.5 text-xs text-muted-foreground" aria-hidden="true">
            {group.name}
          </span>
          {group.pages.map(([to, label]) => (
            <SubItem key={to} to={to} on={to === current}>
              {label}
              {to === '/puzzles/review' && due > 0 && (
                <span className={BADGE}>
                  {due}
                  <span className="sr-only"> due</span>
                </span>
              )}
              {to === '/puzzles/daily' && daily && (
                <>
                  <Icon name="check" size="sm" className="ml-auto text-ok" />
                  <span className="sr-only">done today</span>
                </>
              )}
            </SubItem>
          ))}
        </div>
      ))}
    </SubList>
  );
}

/** What the sidebar and the drawer both hold. */
function Content({ narrow }: { narrow: boolean }) {
  const gameCount = useGamesCount();
  const puzzleRating = usePuzzleProfile();
  const theme = useTheme();
  const account = useAccount();
  const pwa = usePwa();
  const loc = useLocation();
  const path = cleanPath(loc.pathname);
  const onGames = path === '/games';
  // playing against the engine belongs to the page it starts from; a position of a game has no page of its own
  const playing =
    path !== '/play' || /[?&]game=/.test(loc.search) ? null : /[?&]drill=/.test(loc.search) ? 'endgame' : 'position';
  const queueCount = useReviewQueueCount() ?? 0;
  const openingCount = useOpeningCount() ?? 0;
  const linesDue = useDueDrills()?.count ?? 0;
  const puzzlesDue = useCardCounts()?.due ?? 0;
  const toReview = onGames && loc.search.includes('review=todo');
  const inInsights = path === '/insights';
  const inPuzzles = path === '/puzzles' || path.startsWith('/puzzles/');
  const n = (v: number) => (
    <span className="ml-auto text-xs font-medium text-muted-foreground">{v.toLocaleString()}</span>
  );
  return (
    <>
      <Link
        to="/"
        className="mb-3 flex items-center gap-2.5 border-b border-border px-1.5 pb-3.5 min-[961px]:[@media(max-height:780px)]:mb-1.5 min-[961px]:[@media(max-height:780px)]:pb-2 text-base font-bold tracking-[-0.01em] text-foreground no-underline"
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
      <nav className="grid gap-0.75" aria-label="Main">
        <NavItem to="/" end icon="overview" label="Overview" />
        <NavItem
          to="/games"
          icon="games"
          label="Games"
          extra={gameCount !== undefined ? n(gameCount) : null}
          active={onGames && !toReview}
        />
        <NavItem to="/openings" end icon="openings" label="Openings" extra={openingCount ? n(openingCount) : null} />
        <NavItem to="/insights" icon="insights" label="Insights" open={inInsights} />
        {inInsights && <InsightPages />}
        <NavItem
          to="/games?review=todo"
          icon="review"
          label="To review"
          active={toReview}
          extra={
            queueCount > 0 ? (
              <span className="ml-auto rounded-full bg-destructive px-1.75 text-xs leading-4.5 font-bold text-destructive-foreground">
                {queueCount}
              </span>
            ) : null
          }
        />
      </nav>
      <div className={NAV_GROUP} id="nav-train">
        Train
      </div>
      <nav className="grid gap-0.75" aria-labelledby="nav-train">
        <NavItem
          to="/puzzles"
          icon="puzzle"
          label="Puzzles"
          open={inPuzzles}
          extra={
            <>
              {puzzleRating?.games ? n(Math.round(puzzleRating.rating)) : null}
              {puzzlesDue > 0 && !inPuzzles && (
                <span
                  className={cn(
                    'rounded-full bg-primary px-1.75 text-xs leading-4.5 font-bold text-primary-foreground',
                    puzzleRating?.games ? '-ml-1' : 'ml-auto',
                  )}
                  title={`${puzzlesDue} missed ${puzzlesDue === 1 ? 'puzzle' : 'puzzles'} due for review`}
                >
                  {puzzlesDue}
                  <span className="sr-only"> due for review</span>
                </span>
              )}
            </>
          }
        />
        {inPuzzles && <PuzzlePages due={puzzlesDue} />}
        <NavItem
          to="/openings/learn"
          icon="book"
          label="Opening trainer"
          active={/^\/openings\/(learn|repertoire)(\/|$)/.test(path)}
          extra={
            linesDue > 0 ? (
              <span
                className="ml-auto rounded-full bg-primary px-1.75 text-xs leading-4.5 font-bold text-primary-foreground"
                title={`${linesDue} ${linesDue === 1 ? 'line' : 'lines'} due for review`}
              >
                {linesDue}
                <span className="sr-only"> due for review</span>
              </span>
            ) : null
          }
        />
        <NavItem
          to="/endgames"
          icon="endgame"
          label="Endgames"
          active={path === '/endgames' || playing === 'endgame'}
        />
        <NavItem
          to="/analysis"
          icon="analysis"
          label="Analysis board"
          active={path === '/analysis' || playing === 'position'}
        />
      </nav>
      <div className={NAV_GROUP} id="nav-data">
        Data
      </div>
      <nav className="grid gap-0.75" aria-labelledby="nav-data">
        <NavItem to="/import" icon="import" label="Import" active={/^\/(import|scout)$/.test(path)} />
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
        {!narrow && <ImportStatus />}
        {!narrow && <BulkReviewStatus />}
        <div className="rounded-xl bg-hero px-3 py-2.5 text-xs leading-normal text-hero-muted">
          <b className="block text-sm font-semibold text-hero-foreground">Private by design</b>
          {gameCount ? `${gameCount.toLocaleString()} game${gameCount === 1 ? '' : 's'}` : 'Your games'}{' '}
          {gameCount === 0 ? 'will live' : 'live'}{' '}
          {account ? 'in this browser and are backed up to your account.' : 'only in this browser.'}{' '}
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
    </>
  );
}

/** Above 960px: the column beside the page. */
export default function Sidebar() {
  return (
    <aside
      data-panel
      className={cn(PANEL, 'sticky top-4 h-[calc(100vh-32px)] min-h-130 shadow-card')}
      aria-label="Menu"
    >
      <Content narrow={false} />
    </aside>
  );
}

/** At 960px and below: the button in the top bar and the drawer it opens, a dialog that holds the focus. */
export function MenuDrawer() {
  const { pathname, search } = useLocation();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  /** a link closed it, so the focus belongs in the page and not back on the button */
  const left = useRef(false);
  useEffect(() => setOpen(false), [pathname, search]);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <Button ref={button} variant="outline" size="icon" className="text-fg-2" aria-label="Open menu">
          <Icon name="menu" />
        </Button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogOverlay className="z-40 bg-black/35" />
        <DialogPrimitive.Content
          data-panel
          aria-describedby={undefined}
          className={cn(
            PANEL,
            'fixed top-[calc(10px+env(safe-area-inset-top))] bottom-[calc(10px+env(safe-area-inset-bottom))] left-[calc(10px+env(safe-area-inset-left))] z-50 w-65 shadow-pop outline-none',
            'duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left-[110%] data-[state=open]:animate-in data-[state=open]:slide-in-from-left-[110%] motion-reduce:animate-none',
          )}
          // the button is at the top of the page: a plain focus() would undo the scroll of a link to a section
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            (left.current ? document.querySelector('main') : button.current)?.focus({ preventScroll: true });
            left.current = false;
          }}
          // a link to the page that is already open changes nothing else
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest('a')) return;
            left.current = true;
            setOpen(false);
          }}
        >
          <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
          <Content narrow />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
