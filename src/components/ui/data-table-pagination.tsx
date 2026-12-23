import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type Props = {
  /** 0-based */
  pageIndex: number;
  pageCount: number;
  pageSize: number;
  pageSizes: readonly number[];
  total: number;
  /** Selected rows across every page. */
  selectedCount?: number;
  onPageIndex: (index: number) => void;
  onPageSize: (size: number) => void;
};

/** shadcn data-table footer: selection count, rows per page, "Page x of y" and first/previous/next/last buttons. */
export function DataTablePagination({
  pageIndex,
  pageCount,
  pageSize,
  pageSizes,
  total,
  selectedCount = 0,
  onPageIndex,
  onPageSize,
}: Props) {
  const last = Math.max(0, pageCount - 1);
  const from = total === 0 ? 0 : pageIndex * pageSize + 1;
  const to = Math.min(total, (pageIndex + 1) * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t px-5 py-3 max-sm:px-4">
      <div className="text-sm text-muted-foreground">
        {selectedCount > 0
          ? `${selectedCount.toLocaleString()} of ${total.toLocaleString()} selected`
          : `${from.toLocaleString()}-${to.toLocaleString()} of ${total.toLocaleString()}`}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 max-sm:w-full max-sm:justify-between max-sm:gap-x-3">
        <label className="flex items-center gap-2 text-sm font-medium">
          <span className="max-sm:hidden">Rows per page</span>
          <Select value={String(pageSize)} onValueChange={(v) => onPageSize(Number(v))}>
            <SelectTrigger size="sm" className="w-18 max-sm:data-[size=sm]:h-11" aria-label="Rows per page">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {pageSizes.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <div className="flex min-w-24 items-center justify-center text-sm font-medium">
          Page {pageIndex + 1} of {Math.max(1, pageCount)}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className="size-8 max-sm:hidden"
            aria-label="Go to first page"
            disabled={pageIndex <= 0}
            onClick={() => onPageIndex(0)}
          >
            <ChevronsLeft />
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="size-8 max-sm:size-11"
            aria-label="Go to previous page"
            disabled={pageIndex <= 0}
            onClick={() => onPageIndex(pageIndex - 1)}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="size-8 max-sm:size-11"
            aria-label="Go to next page"
            disabled={pageIndex >= last}
            onClick={() => onPageIndex(pageIndex + 1)}
          >
            <ChevronRight />
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="size-8 max-sm:hidden"
            aria-label="Go to last page"
            disabled={pageIndex >= last}
            onClick={() => onPageIndex(last)}
          >
            <ChevronsRight />
          </Button>
        </div>
      </div>
    </div>
  );
}
