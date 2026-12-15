import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../db/schema';
import Icon from './Icon';
import { Input } from '@/components/ui/input';

interface Hit {
  kind: 'opening' | 'opponent';
  label: string;
  count: number;
  to: string;
}

/** Header search: jumps to an opponent's games or an opening in the explorer. Ctrl/⌘ K focuses it. */
export default function Search() {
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

  // Scanned on demand (debounced) over the slim facts rows (no PGN or moves are read), so the header never keeps the
  // whole library in memory and a keystroke costs a cursor walk over small rows.
  const [hits, setHits] = useState<Hit[]>([]);
  useEffect(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) {
      setHits([]);
      return;
    }
    let stale = false;
    const t = setTimeout(() => void run(), 200);
    const run = async () => {
      const opp = new Map<string, number>();
      const ops = new Map<string, number>();
      await db.gameFacts.each((g) => {
        if (g.opponent?.toLowerCase().includes(needle)) opp.set(g.opponent, (opp.get(g.opponent) ?? 0) + 1);
        if (g.opening.name.toLowerCase().includes(needle)) ops.set(g.opening.name, (ops.get(g.opening.name) ?? 0) + 1);
      });
      if (stale) return;
      const top = (m: Map<string, number>, n: number) => [...m].sort((x, y) => y[1] - x[1]).slice(0, n);
      setHits([
        ...top(opp, 4).map(([label, count]) => ({
          kind: 'opponent' as const,
          label,
          count,
          to: `/games?q=${encodeURIComponent(label)}`,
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

  const go = (h: Hit) => {
    void nav(h.to);
    setQ('');
    setOpen(false);
    ref.current?.blur();
  };

  return (
    <div className="relative ml-auto flex w-80 items-center max-[960px]:w-auto max-[960px]:min-w-0 max-[960px]:flex-1">
      <Icon name="search" className="pointer-events-none absolute left-3 text-muted-foreground" />
      <Input
        className="h-10 w-full rounded-xl pr-14 pl-9"
        ref={ref}
        value={q}
        placeholder="Search opponents or openings"
        aria-label="Search opponents or openings"
        onChange={(e) => {
          setQ(e.target.value);
          setIdx(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setIdx((i) => Math.min(i + 1, hits.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setIdx((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter' && hits[idx]) go(hits[idx]);
          else if (e.key === 'Escape') {
            setOpen(false);
            ref.current?.blur();
          }
        }}
      />
      <kbd className="absolute right-2.5 max-[960px]:hidden">Ctrl K</kbd>
      {open && q.trim().length >= 2 && (
        <div
          className="absolute inset-x-0 top-11.5 z-30 grid max-h-90 overflow-auto rounded-xl border border-border bg-card p-1.5 shadow-pop max-[960px]:fixed max-[960px]:inset-x-3 max-[960px]:top-[calc(66px+env(safe-area-inset-top))] max-[960px]:max-h-[min(60dvh,440px)]"
          role="listbox"
        >
          {hits.length === 0 && (
            <p className="p-3.5 text-center text-sm text-muted-foreground">
              No opponent or opening matches “{q.trim()}”.
            </p>
          )}
          {hits.map((h, i) => (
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
      )}
    </div>
  );
}
