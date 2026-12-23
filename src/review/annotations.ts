import type { Annotation, Shape } from '../db/schema';
import type { MoveTree } from './tree';

/** The user's notes on a game: the move tree (variations and comments) and the drawings per tree node. */
export type Notes = Pick<Annotation, 'tree' | 'shapes'>;

export type NoteChange = { type: 'put'; row: Annotation } | { type: 'delete' };

/** Is there anything of the user's in here? A bare game (its own moves, nothing written or drawn) has no saved row. */
export function hasNotes({ tree, shapes }: Notes): boolean {
  return Object.values(tree.nodes).some((n) => !n.game || n.comment) || Object.values(shapes).some((s) => s.length > 0);
}

/** The same moves, comments and drawings; an empty list of drawings is no drawing. */
export function sameNotes(a: Notes, b: Notes): boolean {
  if (a.tree === b.tree && a.shapes === b.shapes) return true;
  const drawn = (shapes: Record<string, Shape[]>) =>
    Object.keys(shapes)
      .filter((k) => shapes[k].length)
      .sort()
      .map((k) => [k, shapes[k].map((s) => [s.from, s.to, s.brush])]);
  const written = ({ nodes }: MoveTree) =>
    Object.keys(nodes)
      .sort()
      .map((k) => [k, nodes[k].uci, nodes[k].parent, nodes[k].children, nodes[k].comment]);
  return JSON.stringify([written(a.tree), drawn(a.shapes)]) === JSON.stringify([written(b.tree), drawn(b.shapes)]);
}

/**
 * Is there anything to save? Only a real difference from what is stored is written, so opening a game never does.
 * `fromPgn`: the game's PGN brings notes of its own, shown while there is no saved row. Removing them all then has to be
 * saved as an empty row, or they would be back the next time.
 */
export function noteChange(gameId: string, saved: Notes, now: Notes, at: string, fromPgn = false): NoteChange | null {
  if (sameNotes(saved, now)) return null;
  if (fromPgn || hasNotes(now))
    return { type: 'put', row: { gameId, tree: now.tree, shapes: now.shapes, updatedAt: at } };
  return hasNotes(saved) ? { type: 'delete' } : null;
}

/** How long to wait after an edit before saving, so a burst of moves is one write. */
export const SAVE_DELAY_MS = 500;

/**
 * Saves one game's notes. It knows what is stored (`saved`), so it writes only after an edit; `flush` writes a waiting
 * edit now (leaving the page). `adopt` takes over a newer stored copy (an account sync) unless an edit is waiting.
 */
export class NotesSaver {
  private now: Notes;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly gameId: string,
    private saved: Notes,
    /** `updatedAt` of the stored row, '' without one */
    private stamp: string,
    private readonly write: (change: NoteChange) => void,
    /** see `noteChange` */
    private readonly fromPgn = false,
  ) {
    this.now = saved;
  }

  /** the notes as edited so far */
  get current(): Notes {
    return this.now;
  }

  update(now: Notes) {
    this.now = now;
    clearTimeout(this.timer);
    this.timer = sameNotes(this.saved, now) ? undefined : setTimeout(() => this.flush(), SAVE_DELAY_MS);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const at = new Date().toISOString();
    const change = noteChange(this.gameId, this.saved, this.now, at, this.fromPgn);
    if (!change) return;
    this.saved = this.now;
    this.stamp = at;
    this.write(change);
  }

  adopt(row: Annotation): Notes | null {
    if (row.updatedAt <= this.stamp || !sameNotes(this.saved, this.now)) return null;
    this.stamp = row.updatedAt;
    const next = { tree: row.tree, shapes: row.shapes ?? {} };
    if (sameNotes(this.saved, next)) return null;
    this.saved = next;
    this.now = next;
    return next;
  }
}
