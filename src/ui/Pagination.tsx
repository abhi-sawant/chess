import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import Icon from './Icon';
import { PAGE_SIZES } from './pageSize';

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
    <nav className="pager" aria-label="Pagination">
      <div className="pager-main">
        <div className="pager-pages">
          <button className="pg" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            <Icon name="chevron" className="flip" />
            Back
          </button>
          {pageItems(page, pages).map((p, i) =>
            p === null ? (
              <span key={`e${i}`} className="pg gap" aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={p}
                className={`pg num${p === page ? ' on' : ''}`}
                aria-current={p === page ? 'page' : undefined}
                aria-label={`Page ${p}`}
                onClick={() => onPage(p)}
              >
                {p}
              </button>
            ),
          )}
          <button className="pg" disabled={page >= pages} onClick={() => onPage(page + 1)}>
            Next
            <Icon name="chevron" />
          </button>
        </div>
        <label className="pager-size">
          <span>Results per page</span>
          <NativeSelect
            className="h-8.5 font-medium"
            value={pageSize}
            onChange={(e) => onPageSize(Number(e.target.value))}
          >
            {PAGE_SIZES.map((n) => (
              <NativeSelectOption key={n} value={n}>
                {n}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      </div>
      <div className="text-xs text-muted-foreground">
        {from.toLocaleString()}-{to.toLocaleString()} of {total.toLocaleString()}
      </div>
    </nav>
  );
}
