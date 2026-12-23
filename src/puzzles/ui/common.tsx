import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Tile } from '@/components/ui/tile';
import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import Icon from '../../ui/Icon';
import { parseRunId, runHome } from '../run';
import { useDailyAttempt } from '../store';

export function NotInstalled() {
  const offline = !navigator.onLine;
  return (
    <Card className="px-4 py-14 text-center">
      <Tile size="lg" className="mx-auto mb-2.5">
        <Icon name="database" />
      </Tile>
      <h2 className="text-lg">{offline ? 'You are offline' : 'Puzzle database not installed'}</h2>
      <p className="mx-auto max-w-130 text-sm text-muted-foreground">
        {offline ? (
          'No puzzles are saved on this device yet. Connect to the internet and reload this page. Puzzles from your own reviewed games work offline.'
        ) : (
          <>
            The puzzles come from the open lichess puzzle database (about 6.2 million puzzles). Build it once with{' '}
            <code>npm run puzzles</code> and reload this page. Puzzles from your own reviewed games work without it.
          </>
        )}
      </p>
      <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">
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
  ['/puzzles/train/mine', 'My games'],
  ['/puzzles/themes', 'Themes'],
  ['/puzzles/openings', 'Openings'],
  ['/puzzles/storm', 'Storm'],
  ['/puzzles/streak', 'Streak'],
  ['/puzzles/rush', 'Rush'],
  ['/puzzles/history', 'History'],
];

/** The tab a path belongs to: training one theme or opening counts as its list. */
function tabOf(pathname: string): string {
  if (LINKS.some(([to]) => to === pathname)) return pathname;
  if (pathname.startsWith('/puzzles/train/opening:')) return '/puzzles/openings';
  if (pathname === '/puzzles/train/mix') return '/puzzles/train';
  if (pathname.startsWith('/puzzles/runs/')) {
    const run = parseRunId(pathname.slice(14));
    return run ? runHome(run.mode) : '';
  }
  return pathname.startsWith('/puzzles/train/') ? '/puzzles/themes' : '';
}

/** For the header row of every puzzle page: on a small desktop the title gives its room to the tabs and the filters. */
export const PUZZLE_HEADER = 'min-[961px]:max-[1400px]:[&>h1]:sr-only';

/** Sub-navigation shared by the puzzle pages; it sits in the page header, after the title. */
export function PuzzleNav() {
  const nav = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const daily = useDailyAttempt();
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
      <ButtonGroup className="w-max">
        {LINKS.map(([to, label]) => (
          <ButtonGroupItem key={to} asChild active={to === current} className="min-[961px]:max-[1400px]:px-2.5">
            <Link to={to} aria-current={to === current ? 'page' : undefined}>
              {label}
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
