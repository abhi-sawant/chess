import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import Icon from '../ui/Icon';
import { formatSans, type BookNode, type OpeningLine } from './courses';
import { plain } from './search';
import { isOpen, rowAt, variationRows } from './variations';

/** The Variations tab: every named line of the course, folded into its branches, with the one on the board marked. */
export default function VariationsPanel({
  book,
  sans,
  hrefOf,
}: {
  book: BookNode;
  /** the moves on the board */
  sans: string[];
  hrefOf: (l: OpeningLine) => string;
}) {
  const rows = useMemo(() => variationRows(book), [book]);
  const current = rowAt(rows, sans);
  const [filter, setFilter] = useState('');
  const words = plain(filter).split(' ').filter(Boolean);
  /** rows folded or unfolded by hand */
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(new Map());
  // another line on the board: whatever hides it unfolds
  const [at, setAt] = useState(current?.key);
  if (at !== current?.key) {
    setAt(current?.key);
    if (current?.inside.some((k) => folds.get(k) === false))
      setFolds(new Map([...folds].filter(([k]) => !current.inside.includes(k))));
  }

  const open = new Set(rows.filter((r) => isOpen(r, rows, current, folds)).map((r) => r.key));
  const shown = words.length
    ? rows.filter((r) => words.every((w) => plain(`${r.line.eco} ${r.line.name}`).includes(w)))
    : rows.filter((r) => r.inside.every((k) => open.has(k)));

  // keep the current line in view inside the tab; the page itself doesn't move
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = box.current?.querySelector('[aria-current]')?.closest('li');
    if (!box.current || !row) return;
    const b = box.current.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) box.current.scrollTop += r.top - b.top - b.height / 3;
  }, [current?.key, filter]);

  return (
    <div className="flex h-full flex-col gap-1">
      <Input
        type="search"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Filter variations"
        aria-label="Filter variations"
        className="shrink-0"
      />
      <div ref={box} className="min-h-0 flex-1 overflow-y-auto">
        <ul>
          {shown.map((r) => {
            const here = r.key === current?.key;
            const depth = words.length ? 0 : Math.min(r.inside.length, 6);
            const from = r.line.sans.length - r.moves.length;
            const name = r.line.variation || r.line.name;
            return (
              <li
                key={r.key}
                className={cn('flex items-start rounded-md hover:bg-muted', here && 'bg-accent')}
                style={{ paddingLeft: `${depth * 0.75}rem` }}
              >
                {r.branches && !words.length ? (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="mt-1 size-6 shrink-0 rounded-sm"
                    aria-label={`Lines inside ${name}`}
                    aria-expanded={open.has(r.key)}
                    onClick={() => setFolds((m) => new Map(m).set(r.key, !open.has(r.key)))}
                  >
                    <Icon name="chevron" size="sm" className={open.has(r.key) ? 'rot' : undefined} />
                  </Button>
                ) : (
                  <span className="w-6 shrink-0" />
                )}
                <Link
                  to={hrefOf(r.line)}
                  aria-current={here || undefined}
                  className="min-w-0 flex-1 rounded-md px-1 py-1 text-sm text-foreground no-underline"
                >
                  <span className="flex items-baseline gap-2">
                    <span className={cn('min-w-0 flex-1', here && 'font-semibold')}>{name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{r.line.eco}</span>
                  </span>
                  <span className="block truncate text-xs text-muted-foreground" title={formatSans(r.line.sans)}>
                    {words.length ? formatSans(r.line.sans) : formatSans(r.moves, from)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        {shown.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">No variation matches.</p>}
      </div>
    </div>
  );
}
