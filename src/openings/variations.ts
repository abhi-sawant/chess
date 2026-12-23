import type { BookNode, OpeningLine } from './courses';

/** The named lines of a course as a list that folds: every line belongs to the last named line before it. */

export interface VariationRow {
  /** its moves, which name it: several lines share a name */
  key: string;
  line: OpeningLine;
  /** the rows it is inside of, outermost first */
  inside: readonly string[];
  /** the moves that take it there from the row it is inside of (or from the start) */
  moves: string[];
  /** other rows are inside it */
  branches: boolean;
}

/** In book order: the main line first, then each branch. */
export function variationRows(book: BookNode): VariationRow[] {
  const out: VariationRow[] = [];
  const walk = (n: BookNode, parent: VariationRow | undefined) => {
    let at = parent;
    if (n.line) {
      const { line } = n;
      at = {
        key: line.sans.join(' '),
        line,
        inside: parent ? [...parent.inside, parent.key] : [],
        moves: line.sans.slice(parent?.line.sans.length ?? 0),
        branches: false,
      };
      if (parent) parent.branches = true;
      out.push(at);
    }
    for (const c of n.children) walk(c, at);
  };
  walk(book, undefined);
  return out;
}

/** The row the moves `sans` are in: the last named line they went through. */
export function rowAt(rows: readonly VariationRow[], sans: readonly string[]): VariationRow | undefined {
  let best: VariationRow | undefined;
  for (const r of rows) {
    const s = r.line.sans;
    if (s.length <= sans.length && s.length > (best?.line.sans.length ?? -1) && s.every((x, i) => x === sans[i]))
      best = r;
  }
  return best;
}

/**
 * Whether a row's branches are shown: as the user left them (`folds`), else only on the way to the current row, and
 * below a row that holds the whole course.
 */
export const isOpen = (
  row: VariationRow,
  rows: readonly VariationRow[],
  current: VariationRow | undefined,
  folds: ReadonlyMap<string, boolean>,
) =>
  folds.get(row.key) ??
  (row.key === current?.key || !!current?.inside.includes(row.key) || row.key === rows[1]?.inside[0]);
