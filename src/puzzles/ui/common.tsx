import { Tile } from '@/components/ui/tile';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/page-header';
import { cn } from '@/lib/utils';
import { pieceUrl } from '../../review/pieces';
import Icon, { type IconName } from '../../ui/Icon';
import { metaProblem } from '../source';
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

/** The puzzle header row. `sub` names what is being played when the page's name doesn't say it. */
export function PuzzleHead({ title, sub }: { title?: string; sub?: string }) {
  return (
    <>
      <PageHeader title="Puzzles" />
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
