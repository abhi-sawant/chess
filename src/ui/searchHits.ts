import type { GameFact } from '../db/gameFacts';
import { foldText, hasWords, searchWords } from '../searchText';

export interface Hit {
  kind: 'page' | 'opening' | 'opponent' | 'course' | 'theme';
  label: string;
  /** games behind it; only an opponent and an opening have them */
  count?: number;
  to: string;
}

const PAGES: [label: string, to: string, also?: string][] = [
  ['Overview', '/', 'dashboard ratings'],
  ['Games', '/games'],
  ['Openings', '/openings'],
  ['Insights', '/insights', 'statistics'],
  ['To review', '/games?review=todo'],
  ['Puzzles', '/puzzles', 'tactics'],
  ['Opening trainer', '/openings/learn', 'practice learn'],
  ['Repertoire', '/openings/repertoire', 'openings practice'],
  ['Endgames', '/endgames', 'practice play'],
  ['Analysis board', '/analysis'],
  ['Scout an opponent', '/scout', 'prepare player'],
  ['Import', '/import', 'sync chess.com lichess pgn'],
  ['Settings', '/settings', 'backup account theme username'],
];

type Row = Pick<GameFact, 'opponent' | 'opening'>;
type Counts = Map<string, number>;
const top = (m: Counts, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);

/**
 * Shows what was found in your games without waiting for a slow download of the courses, which are added when they
 * arrive. With nothing found yet it waits: "nothing matches" would be wrong.
 */
export async function showHits(
  search: Pick<SearchHits, 'hits'>,
  training: Promise<Hit[]>,
  show: (hits: Hit[]) => void,
  wait = 300,
) {
  const soon = await Promise.race([training, new Promise<undefined>((r) => setTimeout(r, wait))]);
  const own = search.hits(soon);
  if (soon || own.length) show(own);
  if (!soon) show(search.hits(await training));
}

/** Collects what a search finds, one game at a time, so the library is never held in memory. */
export class SearchHits {
  private words: string[];
  private opponents: Counts = new Map();
  private families: Counts = new Map();
  private variations: Counts = new Map();
  // each name is compared once, however many games it has
  private known = new Map<string, boolean>();

  constructor(query: string) {
    this.words = searchWords(query);
  }

  private matches(name: string): boolean {
    let hit = this.known.get(name);
    if (hit === undefined) this.known.set(name, (hit = hasWords(foldText(name), this.words)));
    return hit;
  }

  add({ opponent, opening: { name, family, eco } }: Row) {
    const count = (m: Counts, key: string) => m.set(key, (m.get(key) ?? 0) + 1);
    if (opponent && this.matches(opponent)) count(this.opponents, opponent);
    if (this.matches(family)) count(this.families, family);
    if (name !== family && this.matches(`${name} ${eco}`)) count(this.variations, name);
  }

  /**
   * Whole openings come before their variations, with the games of all of them. `training` (searchTraining.ts) goes
   * between your own openings and the pages.
   */
  hits(training: Hit[] = []): Hit[] {
    if (!this.words.length) return [];
    const families = top(this.families, 3);
    const opening = ([label, count]: [string, number]): Hit => ({
      kind: 'opening',
      label,
      count,
      to: `/openings?sel=${encodeURIComponent(label)}`,
    });
    return [
      ...top(this.opponents, 4).map(([label, count]) => ({
        kind: 'opponent' as const,
        label,
        count,
        to: `/games?vs=${encodeURIComponent(label)}`,
      })),
      ...families.map(opening),
      ...top(this.variations, 5 - families.length).map(opening),
      ...training,
      ...PAGES.filter(([label, , also]) => hasWords(foldText(`${label} ${also ?? ''}`), this.words))
        .slice(0, 3)
        .map(([label, to]) => ({ kind: 'page' as const, label, to })),
    ];
  }
}
