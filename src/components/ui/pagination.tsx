import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'

interface PaginationProps {
  page: number
  total: number
  limit: number
  loading?: boolean
  onPageChange: (page: number) => void
  onRefresh?: () => void
  /** Show "Menampilkan X - Y dari Z" text */
  showInfo?: boolean
  className?: string
}

export default function Pagination({
  page, total, limit, loading = false,
  onPageChange, onRefresh,
  showInfo = true, className,
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / limit))
  const fromRow = total === 0 ? 0 : (page - 1) * limit + 1
  const toRow = Math.min(page * limit, total)

  return (
    <div className={cn(
      'flex items-center justify-between bg-gray-50 border border-t-0 border-gray-200 rounded-b-lg px-3 py-1.5 text-theme-sm text-gray-700 flex-shrink-0',
      className
    )} style={{zoom: "85%"}}>
      <div className="flex items-center gap-1">
        <button
          onClick={() => onPageChange(1)}
          disabled={page === 1 || loading}
          className="h-6 w-6 flex items-center justify-center hover:bg-gray-200 rounded disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <ChevronsLeft className="w-4 h-4" />
        </button>
        <button
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page === 1 || loading}
          className="h-6 w-6 flex items-center justify-center hover:bg-gray-200 rounded disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="ml-2">Hal</span>
        <input
          type="number"
          min={1}
          max={totalPages}
          value={page}
          onChange={(e) => {
            const v = parseInt(e.target.value)
            if (!isNaN(v) && v >= 1 && v <= totalPages) onPageChange(v)
          }}
          className="h-6 w-12 px-1 text-center border border-gray-300 bg-white rounded-sm outline-none focus:border-brand-400"
        />
        <span>dari {totalPages.toLocaleString('id-ID')}</span>
        <button
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page === totalPages || loading}
          className="h-6 w-6 ml-1 flex items-center justify-center hover:bg-gray-200 rounded disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <button
          onClick={() => onPageChange(totalPages)}
          disabled={page === totalPages || loading}
          className="h-6 w-6 flex items-center justify-center hover:bg-gray-200 rounded disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <ChevronsRight className="w-4 h-4" />
        </button>
        {onRefresh && (
          <button
            onClick={onRefresh}
            disabled={loading}
            className="h-6 w-6 ml-1 flex items-center justify-center hover:bg-gray-200 rounded transition-colors"
            title="Refresh"
          >
            <RefreshCw className={cn('w-3.5 h-3.5 text-blue-500', loading && 'animate-spin')} />
          </button>
        )}
      </div>
      {showInfo && (
        <div>
          Menampilkan {fromRow.toLocaleString('id-ID')} - {toRow.toLocaleString('id-ID')} dari {total.toLocaleString('id-ID')}
        </div>
      )}
    </div>
  )
}
