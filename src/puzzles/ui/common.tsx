import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Tile } from '@/components/ui/tile';
import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/page-header';
import { cn } from '@/lib/utils';
import { pieceUrl } from '../../review/pieces';
import Icon, { type IconName } from '../../ui/Icon';
import { parseRunId, runHome } from '../run';
import { metaProblem } from '../source';
import { useCardCounts, useDailyAttempt } from '../store';
import { retryMeta } from './hooks';

/** The king of the side to move, on a board square so that both colours show in both themes. */
export function SideKing({ side, className }: { side: 'w' | 'b'; className?: string }) {
  return (
    <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl bg-board-dark', className)}>
      <img src={pieceUrl(side === 'w' ? 'K' : 'k')} alt="" className="size-[85%]" />
    </span>
  );
}

/** In place of a page that needs the lichess puzzles, when `usePuzzleMeta` is null. */
export function NotInstalled() {
  const reach = metaProblem() !== 'missing';
  return (
    <Card className="px-4 py-14 text-center">
      <Tile size="lg" className="mx-auto mb-2.5">
        <Icon name="database" />
      </Tile>
      <h2 className="text-lg">
        {!navigator.onLine ? 'You are offline' : reach ? "Couldn't load the puzzles" : 'No puzzle database here'}
      </h2>
      <p className="mx-auto max-w-130 text-sm text-muted-foreground">
        {reach ? (
          'No puzzles are saved on this device yet. Check your connection, then try again. Puzzles from your own reviewed games work offline.'
        ) : !import.meta.env.DEV ? (
          'This site has no puzzles from lichess. Puzzles from your own reviewed games work without them.'
        ) : (
          <>
            The puzzles come from the open lichess puzzle database (about 6.2 million puzzles). Build it once with{' '}
            <code>npm run puzzles</code> and reload this page. Puzzles from your own reviewed games work without it.
          </>
        )}
      </p>
      <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">
        {reach && (
          <Button onClick={retryMeta}>
            <Icon name="retry" />
            Try again
          </Button>
        )}
        <Button asChild variant="outline">
          <Link to="/puzzles/train/mine">Puzzles from my games</Link>
        </Button>
      </div>
    </Card>
  );
}

const LINKS: [string, string][] = [
  ['/puzzles', 'Dashboard'],
  ['/puzzles/train', 'Train'],
  ['/puzzles/daily', 'Daily'],
  ['/puzzles/review', 'Review'],
  ['/puzzles/train/mine', 'My games'],
  ['/puzzles/themes', 'Themes'],
  ['/puzzles/openings', 'Openings'],
  ['/puzzles/storm', 'Storm'],
  ['/puzzles/streak', 'Streak'],
  ['/puzzles/rush', 'Rush'],
  ['/puzzles/history', 'History'],
  ['/puzzles/more', 'More'],
];

/** The tab a path belongs to: training one theme or opening counts as its list. */
function tabOf(pathname: string): string {
  if (LINKS.some(([to]) => to === pathname)) return pathname;
  if (pathname.startsWith('/puzzles/train/opening:')) return '/puzzles/openings';
  if (pathname === '/puzzles/train/mix') return '/puzzles/train';
  if (/^\/puzzles\/(guess|spot|sets)/.test(pathname)) return '/puzzles/more';
  if (pathname.startsWith('/puzzles/runs/')) {
    const run = parseRunId(pathname.slice(14));
    return run ? runHome(run.mode) : '';
  }
  return pathname.startsWith('/puzzles/train/') ? '/puzzles/themes' : '';
}

/** For the header row of every puzzle page: on a small desktop the title gives its room to the tabs and the filters. */
export const PUZZLE_HEADER = 'min-[961px]:max-[1500px]:[&>h1]:sr-only';

/** Sub-navigation shared by the puzzle pages; it sits in the page header, after the title. */
export function PuzzleNav() {
  const nav = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const daily = useDailyAttempt();
  const due = useCardCounts()?.due;
  const current = tabOf(decodeURIComponent(pathname));
  // The strip scrolls sideways when it runs out of room: bring the current page's chip into view.
  useEffect(() => {
    const box = nav.current;
    const on = box?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!box || !on) return;
    const show = () => {
      const b = box.getBoundingClientRect();
      const c = on.getBoundingClientRect();
      box.scrollLeft += c.left - b.left - (b.width - c.width) / 2;
    };
    // again when either changes width: the font arrives late, and the controls beside the strip come and go
    const seen = new ResizeObserver(show);
    seen.observe(box);
    seen.observe(on);
    return () => seen.disconnect();
  }, [pathname]);
  return (
    <nav
      className="-my-1 flex min-w-0 flex-1 items-center overflow-x-auto py-1 [scrollbar-width:none] max-sm:-mx-3 max-sm:basis-[calc(100%+1.5rem)] max-sm:px-3 [&::-webkit-scrollbar]:hidden"
      aria-label="Puzzles"
      ref={nav}
    >
      <ButtonGroup className="w-max max-w-none flex-nowrap">
        {LINKS.map(([to, label]) => (
          <ButtonGroupItem key={to} asChild active={to === current} className="min-[961px]:max-[1500px]:px-2.5">
            <Link to={to} aria-current={to === current ? 'page' : undefined}>
              {label}
              {to === '/puzzles/review' && !!due && (
                <span className="rounded-full bg-primary px-1.75 text-xs leading-4.5 font-bold text-primary-foreground">
                  {due}
                  <span className="sr-only"> due</span>
                </span>
              )}
              {to === '/puzzles/daily' && daily && (
                <>
                  <Icon name="check" size="sm" className="text-ok" />
                  <span className="sr-only">done today</span>
                </>
              )}
            </Link>
          </ButtonGroupItem>
        ))}
      </ButtonGroup>
    </nav>
  );
}

/** The puzzle header row. `sub` names what is being played when the tabs alone don't say it. */
export function PuzzleHead({ title, sub }: { title?: string; sub?: string }) {
  return (
    <>
      <PageHeader title="Puzzles" className={PUZZLE_HEADER}>
        <PuzzleNav />
      </PageHeader>
      {title && (
        <p className="text-sm text-muted-foreground">
          <b className="font-semibold text-foreground">{title}</b>
          {sub && ` · ${sub}`}
        </p>
      )}
    </>
  );
}

/** A way into one kind of puzzle, with a word on where you are with it. */
export function StartCard({ to, icon, title, note }: { to: string; icon: IconName; title: string; note?: string }) {
  return (
    <Link
      to={to}
      className="flex min-w-0 items-center gap-3 rounded-2xl border border-border bg-card p-3.5 text-foreground no-underline shadow-card transition-colors hover:border-primary hover:bg-muted max-sm:p-3"
    >
      <Tile tone="soft">
        <Icon name={icon} />
      </Tile>
      <span className="min-w-0">
        <b className="block font-semibold">{title}</b>
        <small className="block text-xs text-muted-foreground">{note ?? '\u00a0'}</small>
      </span>
    </Link>
  );
}
