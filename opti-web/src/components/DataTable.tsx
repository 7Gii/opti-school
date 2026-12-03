import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  type ColumnDef,
  type PaginationState,
  type RowData,
  rowPaginationFeature,
  rowSortingFeature,
  type SortingState,
  tableFeatures,
  useTable,
} from '@tanstack/react-table';
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  CardsViewIcon,
  ExportIcon,
  NextIcon,
  PreviousIcon,
  SearchIcon,
  SortAscIcon,
  SortDescIcon,
  SortIcon,
  TableViewIcon,
} from '../icons';
import { EXPORT_FORMATS, type ExportCell, type ExportFormat, exportSheet } from '../lib/export';
import { useDebounced } from '../lib/use-debounced';
import { EmptyState, ErrorState } from './States';

const features = tableFeatures({ rowSortingFeature, rowPaginationFeature });
const PAGE_SIZES = [10, 25, 50, 100];

export interface DataColumn<T> {
  /** Sent to the server as the sort key when the column sorts. */
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  sortable?: boolean;
  align?: 'right';
  /** Value of the cell in an export; a column without it stays on the screen (actions). */
  exportValue?: (row: T) => ExportCell;
  /** A column of the exports only: what an action shows as an icon still leaves in a file. */
  exportOnly?: boolean;
}

export interface ListQuery {
  search: string;
  sort: string | null;
  direction: 'asc' | 'desc';
  page: number;
  pageSize: number;
  /** Set for an export: the server answers every filtered row and audits the export. */
  exportFormat?: ExportFormat;
}

interface DataTableProps<T extends RowData> {
  /** Name of the list: caption of the table and title of its exports. */
  title: string;
  /** Changes with the filters around the table (school year, section): a new key, a new list. */
  queryKey: readonly unknown[];
  fetchPage: (query: ListQuery) => Promise<{ items: T[]; total: number }>;
  columns: DataColumn<T>[];
  rowId: (row: T) => string;
  searchPlaceholder?: string;
  /** Filters shown next to the search (a SearchableSelect, for example). */
  filters?: ReactNode;
  /** Main action of the list, such as its "add" button. */
  actions?: ReactNode;
  emptyTitle: string;
  emptyHelp?: ReactNode;
  /**
   * The same page drawn as cards (photos, for example). Given, the list offers the choice
   * between the table and the cards; search, filters, pagination and exports stay the same.
   */
  renderCards?: (rows: T[]) => ReactNode;
}

const VIEWS = [
  { value: 'table', icon: TableViewIcon },
  { value: 'cards', icon: CardsViewIcon },
] as const;

/**
 * The common list (US-04): search, sort and pagination done by the server, and exports (copy,
 * CSV, Excel, PDF, print) of every filtered row, not of the page on screen.
 */
export function DataTable<T extends RowData>({
  title,
  queryKey,
  fetchPage,
  columns: allColumns,
  rowId,
  searchPlaceholder,
  filters,
  actions,
  emptyTitle,
  emptyHelp,
  renderCards,
}: DataTableProps<T>) {
  // What the screen shows; the export-only columns join the exports alone.
  const columns = useMemo(() => allColumns.filter((column) => !column.exportOnly), [allColumns]);
  const { t, i18n } = useTranslation();
  const captionId = useId();
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 25 });
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [view, setView] = useState<'table' | 'cards'>('table');
  const [exportState, setExportState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  const typed = useDebounced(search.trim(), 300);
  const filterKey = JSON.stringify(queryKey);

  // A new search, filter or sort starts again from the first page (state derived in render,
  // not in an effect, so the stale page is never asked for).
  const resetKey = `${typed}|${filterKey}|${JSON.stringify(sorting)}`;
  const [seenKey, setSeenKey] = useState(resetKey);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setPagination({ ...pagination, pageIndex: 0 });
  }

  const listQuery: ListQuery = {
    search: typed,
    sort: sorting[0]?.id ?? null,
    direction: sorting[0]?.desc ? 'desc' : 'asc',
    page: pagination.pageIndex + 1,
    pageSize: pagination.pageSize,
  };
  const list = useQuery({
    queryKey: [...queryKey, listQuery],
    queryFn: () => fetchPage(listQuery),
    placeholderData: keepPreviousData,
  });
  const items = list.data?.items;
  const total = list.data?.total ?? 0;

  const definitions = useMemo<ColumnDef<typeof features, T>[]>(
    () =>
      columns.map((column) => ({
        id: column.id,
        // The server sorts; the accessor only tells the table the column can be sorted.
        accessorFn: (row) => column.exportValue?.(row) ?? null,
        header: column.header,
        enableSorting: column.sortable ?? false,
        sortDescFirst: false,
        cell: (context) => column.cell(context.row.original),
      })),
    [columns],
  );
  const data = useMemo(() => items ?? [], [items]);
  const table = useTable({
    features,
    columns: definitions,
    data,
    getRowId: rowId,
    manualSorting: true,
    manualPagination: true,
    enableSortingRemoval: true,
    rowCount: total,
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
  });

  useEffect(() => {
    if (!isMenuOpen) return undefined;
    const close = (event: PointerEvent | KeyboardEvent): void => {
      if (
        event instanceof KeyboardEvent
          ? event.key === 'Escape'
          : !menuRef.current?.contains(event.target as Node)
      )
        setIsMenuOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [isMenuOpen]);

  async function runExport(format: ExportFormat): Promise<void> {
    setIsMenuOpen(false);
    setExportState('busy');
    try {
      const exported = allColumns.filter((column) => column.exportValue);
      const all = await fetchPage({ ...listQuery, page: 1, exportFormat: format });
      await exportSheet(format, {
        title,
        locale: i18n.language,
        headers: exported.map((column) => column.header),
        rows: all.items.map((row) => exported.map((column) => column.exportValue?.(row) ?? null)),
      });
      setExportState('done');
    } catch {
      setExportState('failed');
    }
  }

  const first = total === 0 ? 0 : pagination.pageIndex * pagination.pageSize + 1;
  const last = Math.min(total, (pagination.pageIndex + 1) * pagination.pageSize);
  const pageCount = Math.max(1, Math.ceil(total / pagination.pageSize));

  return (
    <div className="card flex flex-col">
      <div className="flex flex-wrap items-end gap-3 p-4">
        <div className="relative min-w-48 flex-1">
          <SearchIcon
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-muted"
            aria-hidden
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label={searchPlaceholder ?? t('table.search')}
            placeholder={searchPlaceholder ?? t('table.search')}
            maxLength={100}
            className="w-full rounded-xl border-[1.5px] border-input-border bg-surface py-2.5 pl-9 pr-3.5 text-fg placeholder:text-fg-muted"
          />
        </div>
        {filters}
        {renderCards ? (
          <div
            role="radiogroup"
            aria-label={t('table.view.label')}
            className="flex rounded-xl border-[1.5px] border-input-border bg-surface p-0.5"
          >
            {VIEWS.map(({ value, icon: Icon }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={view === value}
                aria-label={t(`table.view.${value}`)}
                title={t(`table.view.${value}`)}
                onClick={() => setView(value)}
                className={`rounded-[10px] p-2 ${view === value ? 'bg-pastel text-pastel-fg' : 'text-fg-muted hover:bg-surface-2 hover:text-fg'}`}
              >
                <Icon className="size-4" aria-hidden />
              </button>
            ))}
          </div>
        ) : null}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            aria-expanded={isMenuOpen}
            aria-controls={menuId}
            disabled={total === 0 || exportState === 'busy'}
            onClick={() => setIsMenuOpen(!isMenuOpen)}
            className="inline-flex items-center gap-2 rounded-xl border-[1.5px] border-input-border bg-surface px-3.5 py-2.5 text-sm font-medium hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ExportIcon className="size-4" aria-hidden />
            {t('table.export')}
          </button>
          {isMenuOpen ? (
            <ul
              id={menuId}
              className="card absolute right-0 z-20 mt-1 flex w-44 flex-col p-1 shadow-[3px_3px_0_var(--fg)]"
            >
              {EXPORT_FORMATS.map((format) => (
                <li key={format}>
                  <button
                    type="button"
                    onClick={() => void runExport(format)}
                    className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-pastel hover:text-pastel-fg"
                  >
                    {t(`table.formats.${format}`)}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {actions}
      </div>
      {exportState !== 'idle' ? (
        <p
          role="status"
          className={`px-4 pb-2 text-sm ${exportState === 'failed' ? 'font-medium text-danger' : 'text-fg-muted'}`}
        >
          {t(`table.exportState.${exportState}`)}
        </p>
      ) : null}

      {list.error ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items && items.length === 0 ? (
        <EmptyState title={typed ? t('table.noMatch') : emptyTitle}>
          {typed ? null : emptyHelp}
        </EmptyState>
      ) : renderCards && view === 'cards' ? (
        <div className="border-t border-border p-4" aria-busy={list.isFetching}>
          {items ? (
            renderCards(items)
          ) : (
            <p className="py-8 text-center text-sm text-fg-muted">{t('app.loading')}</p>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto border-t border-border" aria-busy={list.isFetching}>
          <table aria-labelledby={captionId} className="w-full text-left text-sm">
            <caption id={captionId} className="sr-only">
              {title}
            </caption>
            <thead>
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id} className="border-b border-border bg-surface-2">
                  {group.headers.map((header) => {
                    const column = columns.find((item) => item.id === header.column.id);
                    const sorted = header.column.getIsSorted();
                    const Icon =
                      sorted === 'asc' ? SortAscIcon : sorted === 'desc' ? SortDescIcon : SortIcon;
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        aria-sort={
                          sorted === 'asc'
                            ? 'ascending'
                            : sorted === 'desc'
                              ? 'descending'
                              : undefined
                        }
                        className={`whitespace-nowrap px-4 py-2.5 font-semibold ${column?.align === 'right' ? 'text-right' : ''}`}
                      >
                        {header.column.getCanSort() ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            title={t('table.sortBy', { column: column?.header })}
                            className="inline-flex items-center gap-1.5 rounded hover:text-primary"
                          >
                            {column?.header}
                            <Icon
                              className={`size-3.5 ${sorted ? '' : 'text-fg-muted'}`}
                              aria-hidden
                            />
                          </button>
                        ) : (
                          column?.header
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="border-b border-border last:border-b-0">
                  {row.getAllCells().map((cell) => (
                    <td
                      key={cell.id}
                      className={`px-4 py-2.5 ${columns.find((item) => item.id === cell.column.id)?.align === 'right' ? 'text-right' : ''}`}
                    >
                      <table.FlexRender cell={cell} />
                    </td>
                  ))}
                </tr>
              ))}
              {!items ? (
                <tr>
                  <td colSpan={columns.length} className="px-4 py-8 text-center text-fg-muted">
                    {t('app.loading')}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
        <label className="flex items-center gap-2 text-fg-muted">
          {t('table.pageSize')}
          <select
            value={pagination.pageSize}
            onChange={(event) =>
              setPagination({ pageIndex: 0, pageSize: Number(event.target.value) })
            }
            className="rounded-lg border-[1.5px] border-input-border bg-surface px-2 py-1 text-fg"
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-2">
          <span role="status" className="text-fg-muted">
            {t('table.range', { first, last, total })}
          </span>
          <button
            type="button"
            onClick={() => table.previousPage()}
            disabled={pagination.pageIndex === 0}
            aria-label={t('table.previous')}
            title={t('table.previous')}
            className="rounded-full border border-border p-1.5 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <PreviousIcon className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => table.nextPage()}
            disabled={pagination.pageIndex + 1 >= pageCount}
            aria-label={t('table.next')}
            title={t('table.next')}
            className="rounded-full border border-border p-1.5 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <NextIcon className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
