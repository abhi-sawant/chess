import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../db/schema';
import { foldText, hasWords, searchWords } from '../searchText';
import Icon from './Icon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';

interface Hit {
  kind: 'opening' | 'opponent';
  label: string;
  count: number;
  to: string;
}

/**
 * Global search: jumps to an opponent's games or an opening in the explorer. Ctrl/⌘ K focuses it. It sits in the sidebar;
 * below 960px the top bar opens it over the page title, and then `onClose` is given.
 */
export default function Search({ onClose }: { onClose?: () => void }) {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ref.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Scanned on demand (debounced) over the slim facts rows (no PGN or moves are read), so the search never keeps the
  // whole library in memory and a keystroke costs a cursor walk over small rows.
  // null while the search for the current text runs, so an old result can't be opened
  const [found, setFound] = useState<{ q: string; hits: Hit[] } | null>(null);
  const hits = found?.q === q ? found.hits : null;
  const go = (h: Hit) => {
    void nav(h.to);
    setQ('');
    setOpen(false);
    ref.current?.blur();
  };

  /** Enter was pressed before the results arrived: open the first one when they do */
  const pending = useRef(false);
  const show = useEffectEvent((next: Hit[]) => {
    setFound({ q, hits: next });
    if (pending.current && next.length) go(next[0]);
    pending.current = false;
  });
  useEffect(() => {
    const words = searchWords(q);
    pending.current = false;
    if (q.trim().length < 2) return;
    if (!words.length) {
      show([]);
      return;
    }
    let stale = false;
    const t = setTimeout(() => void run(), 200);
    const run = async () => {
      const opp = new Map<string, number>();
      const ops = new Map<string, number>();
      // each name is compared once, however many games it has
      const known = new Map<string, boolean>();
      const matches = (name: string) => {
        let hit = known.get(name);
        if (hit === undefined) known.set(name, (hit = hasWords(foldText(name), words)));
        return hit;
      };
      await db.gameFacts.each((g) => {
        if (g.opponent && matches(g.opponent)) opp.set(g.opponent, (opp.get(g.opponent) ?? 0) + 1);
        const { name, eco } = g.opening;
        if (matches(`${name} ${eco}`)) ops.set(name, (ops.get(name) ?? 0) + 1);
      });
      if (stale) return;
      const top = (m: Map<string, number>, n: number) => [...m].sort((x, y) => y[1] - x[1]).slice(0, n);
      show([
        ...top(opp, 4).map(([label, count]) => ({
          kind: 'opponent' as const,
          label,
          count,
          to: `/games?vs=${encodeURIComponent(label)}`,
        })),
        ...top(ops, 5).map(([label, count]) => ({
          kind: 'opening' as const,
          label,
          count,
          to: `/openings?sel=${encodeURIComponent(label)}`,
        })),
      ]);
    };
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q]);

  const close = () => {
    pending.current = false;
    setOpen(false);
    ref.current?.blur();
    onClose?.();
  };

  return (
    // The results are portalled: the sidebar scrolls, so it would clip them. The input keeps the focus throughout.
    <Popover open={open && q.trim().length >= 2}>
      <PopoverAnchor asChild>
        <div className="relative flex min-w-0 flex-1 items-center">
          <Icon name="search" className="pointer-events-none absolute left-3 text-muted-foreground" />
          <Input
            className="w-full pr-14 pl-9 max-[960px]:h-10"
            ref={ref}
            value={q}
            autoFocus={!!onClose}
            placeholder={onClose ? 'Search opponents or openings' : 'Search'}
            aria-label="Search opponents or openings"
            title="Search opponents or openings"
            onChange={(e) => {
              setQ(e.target.value);
              setIdx(0);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => {
              pending.current = false;
              setTimeout(() => setOpen(false), 120);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIdx((i) => Math.max(0, Math.min(i + 1, (hits?.length ?? 0) - 1)));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIdx((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Enter') {
                if (hits?.[idx]) go(hits[idx]);
                else if (!hits) pending.current = true;
              } else if (e.key === 'Escape') close();
            }}
          />
          {onClose ? (
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-1 size-8 text-muted-foreground"
              aria-label="Close search"
              onClick={close}
            >
              <Icon name="x" />
            </Button>
          ) : (
            <kbd className="pointer-events-none absolute right-2">Ctrl K</kbd>
          )}
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={12}
        className="w-90 max-w-[calc(100vw-24px)] rounded-xl p-1.5 shadow-pop"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <div className="grid max-h-[min(60dvh,360px)] overflow-auto" role="listbox" aria-label="Search results">
          {!hits && <p className="p-3.5 text-center text-sm text-muted-foreground">Searching…</p>}
          {hits?.length === 0 && (
            <p className="p-3.5 text-center text-sm text-muted-foreground">
              No opponent or opening matches “{q.trim()}”.
            </p>
          )}
          {hits?.map((h, i) => (
            <Link
              key={h.kind + h.label}
              to={h.to}
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-foreground no-underline hover:bg-muted aria-selected:bg-muted max-[960px]:min-h-11"
              role="option"
              aria-selected={i === idx}
              onMouseDown={(e) => {
                e.preventDefault();
                go(h);
              }}
            >
              <Icon name={h.kind === 'opening' ? 'openings' : 'games'} size="sm" />
              {h.label}
              <small className="ml-auto text-xs whitespace-nowrap text-muted-foreground">
                {h.kind === 'opening' ? 'Opening' : 'Opponent'} · {h.count.toLocaleString()} games
              </small>
            </Link>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
