import { useEffect, useRef } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import Icon from '../../ui/Icon';

export function NotInstalled() {
  return (
    <Card className="px-4 py-14 text-center">
      <span className="tile mx-auto mb-2.5 size-11">
        <Icon name="database" />
      </span>
      <h2 className="text-lg">Puzzle database not installed</h2>
      <p className="mx-auto max-w-130 text-sm text-muted-foreground">
        The puzzles come from the open lichess puzzle database (about 5.6 million puzzles). Build it once with{' '}
        <code>npm run puzzles</code> and reload this page. Puzzles from your own reviewed games work without it.
      </p>
      <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">
        <Button asChild variant="outline">
          <Link to="/puzzles/train/mine">Puzzles from my games</Link>
        </Button>
      </div>
    </Card>
  );
}

/** Sub-navigation shared by the puzzle pages. */
export function PuzzleNav() {
  const links: [string, string][] = [
    ['/puzzles', 'Train'],
    ['/puzzles/themes', 'Themes'],
    ['/puzzles/openings', 'Openings'],
    ['/puzzles/storm', 'Storm'],
    ['/puzzles/streak', 'Streak'],
    ['/puzzles/rush', 'Rush'],
    ['/puzzles/dashboard', 'Dashboard'],
    ['/puzzles/history', 'History'],
  ];
  const nav = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  // On a phone the strip scrolls sideways: bring the current page's chip into view.
  useEffect(() => {
    const box = nav.current;
    const on = box?.querySelector<HTMLElement>('.chip.on');
    if (box && on && box.scrollWidth > box.clientWidth)
      box.scrollLeft = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2;
  }, [pathname]);
  return (
    <nav className="chips pz-nav" aria-label="Puzzles" ref={nav}>
      {links.map(([to, label]) => (
        <NavLink key={to} to={to} end className={({ isActive }) => `chip${isActive ? ' on' : ''}`}>
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
