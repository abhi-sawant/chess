import type { GameFact } from '../db/gameFacts';
import { foldText, hasWords, searchWords } from '../searchText';

export interface Hit {
  kind: 'page' | 'opening' | 'opponent';
  label: string;
  /** games behind it; a page has none */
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
  ['Analysis board', '/analysis'],
  ['Import', '/import', 'sync chess.com lichess pgn'],
  ['Settings', '/settings', 'backup account theme username'],
];

type Row = Pick<GameFact, 'opponent' | 'opening'>;
type Counts = Map<string, number>;
const top = (m: Counts, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);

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

  /** Whole openings come before their variations, with the games of all of them. */
  hits(): Hit[] {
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
      ...PAGES.filter(([label, , also]) => hasWords(foldText(`${label} ${also ?? ''}`), this.words))
        .slice(0, 3)
        .map(([label, to]) => ({ kind: 'page' as const, label, to })),
    ];
  }
}
