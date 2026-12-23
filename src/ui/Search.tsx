import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../db/schema';
import { searchWords } from '../searchText';
import Icon, { type IconName } from './Icon';
import { SearchHits, showHits, type Hit } from './searchHits';
import { games_ } from './format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);
const OPTION = 'search-option-';
const KIND: Record<Hit['kind'], [icon: IconName, label: string]> = {
  opponent: ['games', 'Opponent'],
  opening: ['openings', 'Opening'],
  course: ['book', 'Course'],
  theme: ['puzzle', 'Puzzle theme'],
  page: ['chevron', 'Page'],
};

/**
 * Global search: jumps to an opponent's games, an opening, a course, a puzzle theme or a page. Ctrl/⌘ K focuses it. It sits in the sidebar;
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
  const showing = open && q.trim().length >= 2;
  const go = (h: Hit) => {
    void nav(h.to);
    setQ('');
    setOpen(false);
    ref.current?.blur();
  };

  /** Enter was pressed before the results arrived: open the first one when they do */
  const pending = useRef(false);
  const show = useEffectEvent((next: Hit[]) => {
    // courses that arrive later move the pages down: the one selected stays selected
    const selected = hits?.[idx];
    if (selected)
      setIdx(
        Math.max(
          0,
          next.findIndex((h) => h.kind === selected.kind && h.to === selected.to),
        ),
      );
    setFound({ q, hits: next });
    if (pending.current && next.length) go(next[0]);
    pending.current = false;
  });
  useEffect(() => {
    pending.current = false;
    if (q.trim().length < 2) return;
    if (!searchWords(q).length) {
      show([]);
      return;
    }
    let stale = false;
    const t = setTimeout(() => void run(), 200);
    const run = async () => {
      const search = new SearchHits(q);
      const training = import('./searchTraining').then((m) => m.findTraining(q)).catch(() => []);
      await db.gameFacts.each((g) => search.add(g));
      await showHits(search, training, (next) => {
        if (!stale) show(next);
      });
    };
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q]);

  const pick = (i: number) => {
    setIdx(i);
    document.getElementById(OPTION + i)?.scrollIntoView({ block: 'nearest' });
  };

  const close = () => {
    pending.current = false;
    setOpen(false);
    ref.current?.blur();
    onClose?.();
  };

  return (
    // The results are portalled: the sidebar scrolls, so it would clip them. The input keeps the focus throughout.
    <Popover open={showing}>
      <PopoverAnchor asChild>
        <div className="relative flex min-w-0 flex-1 items-center">
          <Icon name="search" className="pointer-events-none absolute left-3 text-muted-foreground" />
          <Input
            className="w-full pr-14 pl-9 max-[960px]:h-10"
            ref={ref}
            value={q}
            autoFocus={!!onClose}
            placeholder={onClose ? 'Search games, openings, puzzles' : 'Search'}
            aria-label="Search opponents, openings, courses, puzzle themes or pages"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showing}
            aria-controls={showing ? 'search-results' : undefined}
            aria-activedescendant={showing && hits?.[idx] ? OPTION + idx : undefined}
            autoComplete="off"
            title="Search opponents, openings, courses, puzzle themes or pages"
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
                pick(Math.max(0, Math.min(idx + 1, (hits?.length ?? 0) - 1)));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                pick(Math.max(idx - 1, 0));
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
              className="absolute right-0 text-muted-foreground"
              aria-label="Close search"
              onClick={close}
            >
              <Icon name="x" />
            </Button>
          ) : (
            <kbd className="pointer-events-none absolute right-2">{isMac ? '⌘ K' : 'Ctrl K'}</kbd>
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
        <p
          role="status"
          className={hits?.length ? 'sr-only' : 'p-3.5 text-center text-sm break-words text-muted-foreground'}
        >
          {!hits
            ? 'Searching…'
            : hits.length
              ? `${hits.length} ${hits.length === 1 ? 'result' : 'results'}`
              : `Nothing matches “${q.trim()}”.`}
        </p>
        <div
          id="search-results"
          className="grid max-h-[min(60dvh,360px)] overflow-auto"
          role="listbox"
          aria-label="Search results"
        >
          {hits?.map((h, i) => (
            <Link
              key={h.kind + h.label}
              id={OPTION + i}
              tabIndex={-1}
              to={h.to}
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-foreground no-underline hover:bg-muted aria-selected:bg-muted max-[960px]:min-h-11"
              role="option"
              aria-selected={i === idx}
              onMouseDown={(e) => {
                e.preventDefault();
                go(h);
              }}
            >
              <Icon name={KIND[h.kind][0]} size="sm" />
              <span className="min-w-0 break-words">{h.label}</span>
              <small className="ml-auto text-xs whitespace-nowrap text-muted-foreground">
                {KIND[h.kind][1]}
                {h.count !== undefined && ` · ${games_(h.count)}`}
              </small>
            </Link>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
