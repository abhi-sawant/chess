import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** A number that opens the games it counts: `to` from `useGamesHref`. Plain text when there are none. */
export function GamesLink({
  n,
  to,
  title = 'See these games',
  className,
  children,
}: {
  n: number;
  to: string;
  title?: string;
  className?: string;
  /** what to show instead of the number */
  children?: ReactNode;
}) {
  const text = children ?? n.toLocaleString();
  if (!n) return <>{text}</>;
  return (
    <Link
      to={to}
      title={title}
      className={cn(
        'text-inherit underline decoration-muted-foreground/40 decoration-1 underline-offset-3 hover:decoration-current',
        className,
      )}
    >
      {text}
    </Link>
  );
}

/** "12W · 3D · 9L", each opening its games. `hrefOf` adds the result to the filters the games were counted with. */
export function WdlLinks({
  of: { wins, draws, losses },
  hrefOf,
  letters = true,
}: {
  of: { wins: number; draws: number; losses: number };
  hrefOf: (result: 'win' | 'draw' | 'loss') => string;
  letters?: boolean;
}) {
  return (
    <>
      {(
        [
          ['win', wins, 'W', 'won'],
          ['draw', draws, 'D', 'drawn'],
          ['loss', losses, 'L', 'lost'],
        ] as const
      ).map(([result, n, letter, word], i) => (
        <span key={result}>
          {i > 0 && ' · '}
          <GamesLink n={n} to={hrefOf(result)} title={`See the games you ${word === 'drawn' ? 'drew' : word}`}>
            {n.toLocaleString()}
            {letters && letter}
          </GamesLink>
        </span>
      ))}
    </>
  );
}
