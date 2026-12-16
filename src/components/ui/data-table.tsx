import { type RowData, type RowSelectionState } from '@tanstack/react-table';
import { getCoreRowModel, useLegacyTable, type LegacyColumnDef } from '@tanstack/react-table/legacy';
import { cn } from '@/lib/utils';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

/** What a column adds to its header and body cells (`label` is the phone card's `data-label`). */
export type DataTableMeta = { className?: string; label?: string };

type DataTableProps<TData extends RowData> = {
  columns: LegacyColumnDef<TData, never>[];
  data: TData[];
  getRowId: (row: TData) => string;
  /** Selected row ids on this page. The table never holds a selection of its own. */
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: (next: RowSelectionState) => void;
  rowClassName?: (row: TData) => string | undefined;
  /** Server-side paging: the caller holds the page and fetches that page of rows. */
  pagination?: {
    pageIndex: number;
    pageSize: number;
    /** Rows across all pages. */
    total: number;
    pageSizes: readonly number[];
    /** Selected rows across all pages. */
    selectedCount?: number;
    onChange: (next: { pageIndex: number; pageSize: number }) => void;
  };
  /** Extra classes on the `<table>`; the phone card layout comes from `cards` + `c-*` cell classes. */
  className?: string;
};

/**
 * Like TanStack's flexRender, but calls the cell function instead of mounting it as a component. Columns are rebuilt
 * whenever their data changes (several times a second during a bulk review), and a new function would be a new
 * component type: every cell would remount and lose its state. So cell functions must not use hooks themselves.
 */
function renderCell<P>(def: unknown, ctx: P): React.ReactNode {
  return typeof def === 'function' ? (def as (c: P) => React.ReactNode)(ctx) : (def as React.ReactNode);
}

/** shadcn data table over TanStack Table. The rows are already one page, sorted and filtered by the caller. */
export function DataTable<TData extends RowData>({
  columns,
  data,
  getRowId,
  rowSelection = {},
  onRowSelectionChange,
  rowClassName,
  pagination,
  className,
}: DataTableProps<TData>) {
  const table = useLegacyTable<TData>({
    data,
    columns: columns as LegacyColumnDef<TData>[],
    getRowId,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    manualFiltering: true,
    rowCount: pagination?.total,
    state: {
      rowSelection,
      pagination: pagination && { pageIndex: pagination.pageIndex, pageSize: pagination.pageSize },
    },
    onPaginationChange: (updater) => {
      if (!pagination) return;
      const cur = { pageIndex: pagination.pageIndex, pageSize: pagination.pageSize };
      pagination.onChange(typeof updater === 'function' ? updater(cur) : updater);
    },
    onRowSelectionChange: (updater) =>
      onRowSelectionChange?.(typeof updater === 'function' ? updater(rowSelection) : updater),
  });
  const meta = (c: { columnDef: { meta?: unknown } }) => (c.columnDef.meta ?? {}) as DataTableMeta;

  return (
    <>
      <Table className={className}>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id} className="hover:bg-transparent">
              {group.headers.map((header) => (
                <TableHead key={header.id} className={meta(header.column).className}>
                  {header.isPlaceholder ? null : renderCell(header.column.columnDef.header, header.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow
              key={row.id}
              data-state={row.getIsSelected() ? 'selected' : undefined}
              className={cn(rowClassName?.(row.original))}
            >
              {row.getVisibleCells().map((cell) => (
                <TableCell key={cell.id} className={meta(cell.column).className} data-label={meta(cell.column).label}>
                  {renderCell(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {pagination && (
        <DataTablePagination
          pageIndex={pagination.pageIndex}
          pageCount={table.getPageCount()}
          pageSize={pagination.pageSize}
          pageSizes={pagination.pageSizes}
          total={pagination.total}
          selectedCount={pagination.selectedCount}
          onPageIndex={(i) => table.setPageIndex(i)}
          onPageSize={(n) => table.setPageSize(n)}
        />
      )}
    </>
  );
}
