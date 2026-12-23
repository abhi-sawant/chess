import type { Game } from '../db/schema';
import { dayLabel } from '../import/dates';
import { PLATFORM_LABEL } from '../ui/reviewQueue';
import { formatTimeControl } from './clocks';

/** "vs Ann" for your own game; both names when neither player is you. */
export const gameTitle = (g: Pick<Game, 'white' | 'black' | 'myColor'>): string =>
  g.myColor ? `vs ${g.myColor === 'white' ? g.black : g.white}` : `${g.white} vs ${g.black}`;

/** "Blitz 3+2, 12 Mar 2026, Chess.com" */
export function gameInfo(g: Pick<Game, 'timeClass' | 'timeControl' | 'playedAt' | 'partialDate' | 'platform'>): string {
  const kind = g.timeClass === 'other' ? '' : g.timeClass[0].toUpperCase() + g.timeClass.slice(1);
  const speed = [kind, formatTimeControl(g.timeControl)].filter(Boolean).join(' ');
  return [speed, dayLabel(g), PLATFORM_LABEL[g.platform]].filter(Boolean).join(', ');
}
