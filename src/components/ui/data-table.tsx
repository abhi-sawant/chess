import { flexRender, type RowData, type RowSelectionState } from '@tanstack/react-table';
import { getCoreRowModel, useLegacyTable, type LegacyColumnDef } from '@tanstack/react-table/legacy';
import { cn } from '@/lib/utils';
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
  /** Extra classes on the `<table>`; the phone card layout comes from `cards` + `c-*` cell classes. */
  className?: string;
};

/** shadcn data table over TanStack Table. The rows are already one page, sorted and filtered by the caller. */
export function DataTable<TData extends RowData>({
  columns,
  data,
  getRowId,
  rowSelection = {},
  onRowSelectionChange,
  rowClassName,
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
    state: { rowSelection },
    onRowSelectionChange: (updater) =>
      onRowSelectionChange?.(typeof updater === 'function' ? updater(rowSelection) : updater),
  });
  const meta = (c: { columnDef: { meta?: unknown } }) => (c.columnDef.meta ?? {}) as DataTableMeta;

  return (
    <Table className={className}>
      <TableHeader>
        {table.getHeaderGroups().map((group) => (
          <TableRow key={group.id} className="hover:bg-transparent">
            {group.headers.map((header) => (
              <TableHead key={header.id} className={meta(header.column).className}>
                {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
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
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
