import type { Game } from '../db/schema';
import type { GameFact } from '../db/gameFacts';
import type { ImportItem } from './detect';
import { moveText } from './gameTags';

/** What a second copy of a stored game may bring that the first did not have. */
export type Extras = Pick<Game, 'rated' | 'endedAt' | 'whiteElo' | 'blackElo' | 'pgn'>;

const elo = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : undefined);

/** Read from the tags alone, so a game that is already stored is never replayed. */
export function extrasOf({ pgn, api, rated, endedAt }: ImportItem, h: Record<string, string>): Extras {
  return {
    // only "casual" is worth a write: a game that says nothing counts as rated
    rated: (api?.rated ?? rated) === false ? false : undefined,
    endedAt,
    whiteElo: api?.white?.rating ?? elo(h.WhiteElo),
    blackElo: api?.black?.rating ?? elo(h.BlackElo),
    pgn,
  };
}

const hasClocks = (pgn: string) => pgn.includes('[%clk');

/** False when the stored game's fact shows there is nothing to add, which spares loading the game. */
export function mayFill(fact: GameFact, x: Extras): boolean {
  return (
    (fact.rated !== false && x.rated === false) ||
    (fact.timeClass === 'daily' && !fact.endedAt && !!x.endedAt) ||
    // the fact has no clock summary for a correspondence game, whatever its PGN holds
    (!fact.clk && fact.timeClass !== 'daily' && hasClocks(x.pgn)) ||
    // the facts keep the ratings of your own games only
    ((!fact.myColor || !fact.myRating || !fact.oppRating) && !!(x.whiteElo ?? x.blackElo))
  );
}

/** Comments, variations or move marks someone added, apart from the sites' own "[%clk ...]" and "[%eval ...]". */
const hasNotes = (pgn: string) =>
  /[();$!?]/.test(moveText(pgn)) ||
  [...pgn.matchAll(/\{([^}]*)\}/g)].some((m) => m[1].replace(/\[%[^\]]*\]/g, '').trim() !== '');

/** The stored game with the fields it lacks taken from the new copy, or undefined when there are none. */
export function fillGame(old: Game, x: Extras): Game | undefined {
  const g = { ...old };
  g.rated ??= x.rated;
  g.endedAt ??= x.endedAt;
  g.whiteElo ??= x.whiteElo;
  g.blackElo ??= x.blackElo;
  if (!hasClocks(old.pgn) && hasClocks(x.pgn) && !hasNotes(old.pgn)) g.pgn = x.pgn;
  const changed = (['rated', 'endedAt', 'whiteElo', 'blackElo', 'pgn'] as const).some((k) => g[k] !== old[k]);
  return changed ? g : undefined;
}
