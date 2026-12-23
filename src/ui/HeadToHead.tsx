import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { headToHead, type GamesFilter } from '../gamesQuery';
import { gamesHref } from '../gamesFilter';
import { dayLabel } from '../import/dates';
import type { Summary } from '../stats';
import { WdlLinks } from './GamesLink';
import { games_ } from './format';
import { scoutHref } from './scoutHref';

/** Above the games against one opponent: your results over all of them, whatever else the list is filtered by. */
export default function HeadToHead({ opponent, platform }: Pick<GamesFilter, 'opponent' | 'platform'>) {
  const h = useLiveQuery(() => headToHead(opponent, platform), [opponent, platform]);
  if (!h) return null;
  const { last } = h;
  const side = (label: string, s: Summary, color?: 'white' | 'black') =>
    s.games > 0 && (
      <span className="whitespace-nowrap">
        {label}{' '}
        <span className="font-semibold text-foreground tabular-nums">
          <WdlLinks of={s} hrefOf={(result) => gamesHref({ opponent, platform, mine: 'yes', color, result })} />
        </span>
      </span>
    );
  return (
    <p className="-mt-1 flex shrink-0 flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
      {side(games_(h.all.games), h.all)}
      {side('As White', h.white, 'white')}
      {side('As Black', h.black, 'black')}
      <span className="whitespace-nowrap">Last played {dayLabel(last)}</span>
      {last.platform !== 'other' && <Link to={scoutHref(last.platform, opponent)}>Scout {opponent}</Link>}
    </p>
  );
}
