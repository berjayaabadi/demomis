import React, { useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export type SortDir = 'asc' | 'desc'

// ── Default table metrics — import these in page components instead of
//    defining local constants, so all main-page tables stay consistent.
export const TABLE_ROW_HEIGHT    = 28  // px
export const TABLE_HEADER_HEIGHT = 33  // px  (thead row: py-1.5 + font)
export const TABLE_FONT_SIZE     = 14  // px
export const TABLE_PAGE_LIMIT_MIN = 5  // minimum rows before resize kicks in

/**
 * How many rows fit in a resize-observed table container.
 *
 * Centralises the `Math.floor((height - header) / rowHeight)` math every page
 * used to inline. Subtracts 1 from the fitted count so the last row never gets
 * clipped/left blank by sub-pixel rounding (a container "tall enough" for N
 * rows commonly only paints N-1 cleanly). Pass `extra` to add rows back for a
 * specific table (e.g. Produk wants a denser page).
 *
 * @param containerHeight  measured height of the scroll container (px)
 * @param opts.rowHeight   per-row height used for the fit math (default TABLE_ROW_HEIGHT)
 * @param opts.headerHeight sticky header height to subtract (default TABLE_HEADER_HEIGHT)
 * @param opts.minRows     floor so a short viewport still fetches something (default TABLE_PAGE_LIMIT_MIN)
 * @param opts.extra       rows to add on top of the (fitted − 1) result (default 0)
 */
export function calcPageLimit(
  containerHeight: number,
  opts?: { rowHeight?: number; headerHeight?: number; minRows?: number; extra?: number },
): number {
  const rowHeight   = opts?.rowHeight   ?? TABLE_ROW_HEIGHT
  const headerHeight = opts?.headerHeight ?? TABLE_HEADER_HEIGHT
  const minRows     = opts?.minRows     ?? TABLE_PAGE_LIMIT_MIN
  const extra       = opts?.extra       ?? 0
  const fitted = Math.floor((containerHeight - headerHeight) / rowHeight)
  return Math.max(minRows, fitted - 1 + extra)
}

export interface DataTableColumn<T> {
  key: string
  header: ReactNode
  /** Render cell value. If omitted, falls back to `row[key]` */
  cell?: (row: T, rowIndex: number) => ReactNode
  /** Enable sort on this column. Defaults to false. */
  sortable?: boolean
  /** Custom sort accessor. Defaults to row[key]. */
  sortAccessor?: (row: T) => string | number | null | undefined
  /** Column width / className passthrough */
  className?: string
  headerClassName?: string
  align?: 'left' | 'center' | 'right'
  /** Set true to keep nowrap; default true */
  nowrap?: boolean
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[]
  data: T[]
  rowKey: (row: T, index: number) => string | number
  /** Row height in px (legacy style ~28px) */
  rowHeight?: number
  /** Override font size; default 14px */
  fontSize?: number
  loading?: boolean
  error?: string | null
  emptyMessage?: string
  /** Controlled sort. If omitted, table manages its own sort state. */
  sort?: { field: string; dir: SortDir } | null
  onSortChange?: (s: { field: string; dir: SortDir } | null) => void
  /**
   * Apakah data sudah di-sort di luar (mis. server-side).
   * Default false → DataTable sort sendiri di memory walau sort state dipegang parent.
   */
  externallySorted?: boolean
  /** Left-click handler for a row */
  onRowClick?: (row: T) => void
  /** Right-click handler for a row */
  onRowContextMenu?: (e: React.MouseEvent, row: T) => void
  /** Row className builder (e.g. highlight active row) */
  rowClassName?: (row: T, index: number) => string | undefined
  /** Use sticky header (for full-page tables); default true */
  stickyHeader?: boolean
  /** Container className */
  className?: string
  /** Render an expanded panel below a row. Called for every row; use isRowExpanded to know open/close state. */
  expandedRowRender?: (row: T, index: number) => ReactNode
  /** Return true for rows that should be expanded. Required when expandedRowRender is set. */
  isRowExpanded?: (row: T, index: number) => boolean
  /** Scroll handler on the scroll container — enables infinite/lazy loading. */
  onScroll?: (e: React.UIEvent<HTMLDivElement>) => void
}

function defaultCompare(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0
  if (a == null) return -1
  if (b == null) return 1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

export default function DataTable<T>({
  columns,
  data,
  rowKey,
  rowHeight = 28,
  fontSize = 14,
  loading = false,
  error = null,
  emptyMessage = 'Tidak ada data ditemukan',
  sort,
  onSortChange,
  externallySorted = false,
  onRowClick,
  onRowContextMenu,
  rowClassName,
  stickyHeader = true,
  className,
  expandedRowRender,
  isRowExpanded,
  onScroll,
}: DataTableProps<T>) {
  // Uncontrolled sort fallback
  const [localSort, setLocalSort] = useState<{ field: string; dir: SortDir } | null>(null)
  const activeSort = sort !== undefined ? sort : localSort

  function handleHeaderClick(col: DataTableColumn<T>) {
    if (!col.sortable) return
    let next: { field: string; dir: SortDir } | null
    if (!activeSort || activeSort.field !== col.key) {
      next = { field: col.key, dir: 'asc' }
    } else if (activeSort.dir === 'asc') {
      next = { field: col.key, dir: 'desc' }
    } else {
      next = null // tri-state: asc → desc → none
    }
    if (onSortChange) onSortChange(next)
    else setLocalSort(next)
  }

  // Apply in-memory sort unless caller says data is already sorted externally
  const displayData = useMemo(() => {
    if (externallySorted) return data
    if (!activeSort) return data
    const col = columns.find((c) => c.key === activeSort.field)
    if (!col) return data
    const acc = col.sortAccessor ?? ((r: T) => (r as Record<string, unknown>)[col.key] as string | number | null | undefined)
    const sorted = [...data].sort((a, b) => defaultCompare(acc(a), acc(b)))
    return activeSort.dir === 'desc' ? sorted.reverse() : sorted
  }, [data, activeSort, externallySorted, columns])

  const colCount = columns.length

  return (
    <div className={cn('flex-1 border border-gray-300 bg-white overflow-auto scrollbar-thin min-h-0', className)} onScroll={onScroll}>
      <table className="w-full border-collapse" style={{ fontSize, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
        <thead className={cn(stickyHeader && 'sticky top-0 z-10')}>
          <tr className="bg-white border-b border-gray-200">
            {columns.map((col) => {
              const isSorted = activeSort?.field === col.key
              const Icon = !isSorted ? ChevronsUpDown : activeSort.dir === 'asc' ? ArrowUp : ArrowDown
              return (
                <th
                  key={col.key}
                  onClick={() => handleHeaderClick(col)}
                  className={cn(
                    'px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white select-none',
                    col.align === 'center' && 'text-center',
                    col.align === 'right' && 'text-right',
                    (!col.align || col.align === 'left') && 'text-left',
                    col.sortable && 'cursor-pointer hover:text-gray-900 transition-colors',
                    col.headerClassName,
                  )}
                >
                  <div className={cn(
                    'flex items-center gap-1',
                    col.align === 'center' && 'justify-center',
                    col.align === 'right' && 'justify-end',
                  )}>
                    <span>{col.header}</span>
                    {col.sortable && (
                      <Icon className={cn('w-3 h-3 flex-shrink-0', isSorted ? 'text-brand-600' : 'text-gray-300')} />
                    )}
                  </div>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody style={{ color: 'black' }}>
          {loading && (
            <tr>
              <td colSpan={colCount} className="px-3 py-10 text-center text-gray-400">
                <div className="inline-flex items-center gap-2">
                  <div className="w-4 h-4 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
                  Memuat data...
                </div>
              </td>
            </tr>
          )}
          {!loading && error && (
            <tr>
              <td colSpan={colCount} className="px-3 py-10 text-center text-red-500">{error}</td>
            </tr>
          )}
          {!loading && !error && displayData.length === 0 && (
            <tr>
              <td colSpan={colCount} className="px-3 py-10 text-center text-gray-400">{emptyMessage}</td>
            </tr>
          )}
          {!loading && !error && displayData.map((row, idx) => {
            const isOpen = isRowExpanded?.(row, idx) ?? false
            const expandContent = expandedRowRender?.(row, idx)
            return (
              <React.Fragment key={rowKey(row, idx)}>
                <tr
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onContextMenu={onRowContextMenu ? (e) => onRowContextMenu(e, row) : undefined}
                  className={cn(
                    'border-b border-gray-100 hover:bg-gray-50/70 transition-colors',
                    onRowClick && 'cursor-pointer',
                    rowClassName?.(row, idx),
                  )}
                  style={{ height: rowHeight }}
                >
                  {columns.map((col) => {
                    const value = col.cell
                      ? col.cell(row, idx)
                      : ((row as Record<string, unknown>)[col.key] as ReactNode) ?? '-'
                    return (
                      <td
                        key={col.key}
                        className={cn(
                          'px-3 py-1 text-gray-700',
                          col.nowrap !== false && 'whitespace-nowrap',
                          col.align === 'center' && 'text-center',
                          col.align === 'right' && 'text-right',
                          col.className,
                        )}
                      >
                        {value}
                      </td>
                    )
                  })}
                </tr>
                <tr key={`${rowKey(row, idx)}_expand`}>
                  <td colSpan={colCount} className="p-0 border-b border-gray-100">
                    <div
                      className="grid transition-[grid-template-rows] duration-300 ease-in-out"
                      style={{ gridTemplateRows: isOpen ? '1fr' : '0fr' }}
                    >
                      <div className="overflow-hidden">
                        {expandContent}
                      </div>
                    </div>
                  </td>
                </tr>
              </React.Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
