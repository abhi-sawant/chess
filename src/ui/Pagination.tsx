import { SelectItem } from '@/components/ui/select';
import { SimpleSelect } from '@/components/ui/simple-select';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import Icon from './Icon';
import { PAGE_SIZES } from './pageSize';

const PG = 'h-8.5 min-w-8.5 px-3 text-sm font-medium max-sm:h-9.5 max-sm:min-w-9.5';

/** Page numbers to show (1-based); `null` is an ellipsis. Always includes first, last and the current neighbours. */
function pageItems(page: number, pages: number): Array<number | null> {
  if (pages <= 8) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: Array<number | null> = [];
  const start = page <= 4 ? 1 : page >= pages - 3 ? pages - 6 : page - 2;
  const end = page <= 4 ? 7 : page >= pages - 3 ? pages : page + 2;
  if (start > 1) out.push(1, null);
  for (let i = Math.max(start, 1); i <= Math.min(end, pages); i++) out.push(i);
  if (end < pages) out.push(null, pages);
  return out;
}

export default function Pagination({
  page,
  pageSize,
  total,
  onPage,
  onPageSize,
}: {
  /** 1-based current page */
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav className="grid gap-2.5 border-t border-border p-3.5" aria-label="Pagination">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <div className="flex flex-wrap items-center gap-1.5 max-sm:gap-1">
          <Button variant="outline" className={PG} disabled={page <= 1} onClick={() => onPage(page - 1)}>
            <Icon name="chevron" className="-scale-x-100" />
            Back
          </Button>
          {pageItems(page, pages).map((p, i) =>
            p === null ? (
              <span
                key={`e${i}`}
                className="px-1.5 tracking-wide text-muted-foreground select-none max-sm:hidden"
                aria-hidden="true"
              >
                …
              </span>
            ) : (
              <Button
                key={p}
                variant={p === page ? 'default' : 'outline'}
                className={cn(
                  PG,
                  'px-1.5',
                  p === page ? 'border-foreground bg-foreground text-card hover:bg-foreground' : 'max-sm:hidden',
                )}
                aria-current={p === page ? 'page' : undefined}
                aria-label={`Page ${p}`}
                onClick={() => onPage(p)}
              >
                {p}
              </Button>
            ),
          )}
          <Button variant="outline" className={PG} disabled={page >= pages} onClick={() => onPage(page + 1)}>
            Next
            <Icon name="chevron" />
          </Button>
        </div>
        <label className="inline-flex items-center gap-2.5 text-sm text-fg-2">
          <span>Results per page</span>
          <SimpleSelect
            className="h-8.5 font-medium"
            value={String(pageSize)}
            onValueChange={(v) => onPageSize(Number(v))}
          >
            {PAGE_SIZES.map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n}
              </SelectItem>
            ))}
          </SimpleSelect>
        </label>
      </div>
      <div className="text-xs text-muted-foreground">
        {from.toLocaleString()}-{to.toLocaleString()} of {total.toLocaleString()}
      </div>
    </nav>
  );
}
