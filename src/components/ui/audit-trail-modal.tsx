import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { History, Search, RefreshCw, X } from 'lucide-react'
import DataTable, { type DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDateTime } from '@/lib/date'

// ── Types ────────────────────────────────────────────────────────────────────

interface AuditRow {
  audt_username: string
  audt_activity: string
  audt_modul:    string
  audt_datetime: string
  audt_cabang:   string
}

const BASE_COLUMNS: DataTableColumn<AuditRow>[] = [
  { key: 'audt_datetime', header: 'Waktu',    className: 'w-[140px]', sortable: true, cell: (r) => formatDateTime(r.audt_datetime) },
  { key: 'audt_username', header: 'User',      className: 'w-[110px]', sortable: true },
  { key: 'audt_cabang',   header: 'Cabang',    className: 'w-[80px]',  sortable: true },
  { key: 'audt_activity', header: 'Aktivitas', nowrap: false },
]

const COLUMNS_WITH_MODUL: DataTableColumn<AuditRow>[] = [
  { key: 'audt_datetime', header: 'Waktu',    className: 'w-[140px]', sortable: true, cell: (r) => formatDateTime(r.audt_datetime) },
  { key: 'audt_username', header: 'User',     className: 'w-[110px]', sortable: true },
  { key: 'audt_cabang',   header: 'Cabang',   className: 'w-[80px]',  sortable: true },
  {
    key: 'audt_modul', header: 'Modul', className: 'w-[100px]', sortable: true,
    cell: (r) => (
      <span className={cn(
        'inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold',
        r.audt_modul === 'FollowUp'    ? 'bg-blue-100 text-blue-700'
        : r.audt_modul === 'Appointment' ? 'bg-purple-100 text-purple-700'
        : r.audt_modul === 'Customer'    ? 'bg-teal-100 text-teal-700'
        : r.audt_modul === 'Events'      ? 'bg-pink-100 text-pink-700'
        : r.audt_modul === 'Schedule'    ? 'bg-orange-100 text-orange-700'
        : 'bg-gray-100 text-gray-600'
      )}>{r.audt_modul}</span>
    ),
  },
  { key: 'audt_activity', header: 'Aktivitas', nowrap: false },
]

// ── Trigger button ────────────────────────────────────────────────────────────

interface AuditIconButtonProps { onClick: () => void; title?: string }
export function AuditIconButton({ onClick, title = 'Riwayat perubahan' }: AuditIconButtonProps) {
  return (
    <button
      onClick={onClick}
      title={title}
      className="h-7 w-7 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors flex-shrink-0"
    >
      <History className="w-4 h-4" />
    </button>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

interface AuditTrailModalProps {
  open:       boolean
  onClose:    () => void
  /** Judul modal */
  title?:     string
  /** Ditampilkan di baris kedua header (subtitle) */
  refLabel:   string
  /**
   * URL endpoint dengan query param utama sudah ada,
   * mis. `${API.appointmentAuditTrail}?app_number=APP-001`
   * Modal otomatis tambahkan &page=&limit=&search=
   */
  endpoint:   string
  /**
   * true → dua search box (Username + Konten) + kolom Modul.
   * Cocok untuk global audit trail (Schedule, AllResources).
   * false (default) → satu search box.
   */
  dualSearch?: boolean
  limit?:     number
}

export default function AuditTrailModal({
  open, onClose, refLabel, endpoint,
  title      = 'Riwayat Perubahan',
  dualSearch = false,
  limit      = 20,
}: AuditTrailModalProps) {
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(false)

  const [rows,    setRows]    = useState<AuditRow[]>([])
  const [total,   setTotal]   = useState(0)
  const [page,    setPage]    = useState(1)
  const [loading, setLoading] = useState(false)

  // single search
  const [searchInput, setSearchInput] = useState('')
  const [search,      setSearch]      = useState('')

  // dual search
  const [usernameInput, setUsernameInput] = useState('')
  const [contentInput,  setContentInput]  = useState('')
  const [username,      setUsername]      = useState('')
  const [content,       setContent]       = useState('')

  const firstInputRef = useRef<HTMLInputElement>(null)

  // mount/unmount with fade
  useEffect(() => {
    if (open) {
      setMounted(true)
      requestAnimationFrame(() => setVisible(true))
    } else {
      setVisible(false)
      const t = setTimeout(() => setMounted(false), 200)
      return () => clearTimeout(t)
    }
  }, [open])

  // Escape key
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const load = useCallback(async (p: number, sq: string, uq: string, cq: string) => {
    if (!endpoint) return
    setLoading(true)
    try {
      const sep   = endpoint.includes('?') ? '&' : '?'
      const extra = dualSearch
        ? `username=${encodeURIComponent(uq)}&content=${encodeURIComponent(cq)}`
        : `search=${encodeURIComponent(sq)}`
      const res = await apiFetch<{ success: boolean; data: AuditRow[]; total?: number }>(
        `${endpoint}${sep}page=${p}&limit=${limit}&${extra}`
      )
      setRows(res.data ?? [])
      setTotal(res.total ?? res.data?.length ?? 0)
    } catch {
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [endpoint, dualSearch, limit])

  // Reset & load on open
  useEffect(() => {
    if (!open) return
    setPage(1)
    setSearch('');      setSearchInput('')
    setUsername('');    setUsernameInput('')
    setContent('');     setContentInput('')
    setRows([]);        setTotal(0)
    if (!dualSearch) load(1, '', '', '')
    setTimeout(() => firstInputRef.current?.focus(), 150)
  }, [open, load, dualSearch])

  function handleSearch() {
    setPage(1)
    if (dualSearch) {
      setUsername(usernameInput)
      setContent(contentInput)
      load(1, '', usernameInput, contentInput)
    } else {
      setSearch(searchInput)
      load(1, searchInput, '', '')
    }
  }

  function handleReset() {
    setPage(1)
    setSearch('');   setSearchInput('')
    setUsername(''); setUsernameInput('')
    setContent('');  setContentInput('')
    setRows([]);     setTotal(0)
    if (!dualSearch) load(1, '', '', '')
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter') handleSearch()
  }

  function handlePageChange(p: number) {
    setPage(p)
    load(p, search, username, content)
  }

  const hasActiveSearch = dualSearch ? !!(username || content) : !!search
  const columns = dualSearch ? COLUMNS_WITH_MODUL : BASE_COLUMNS
  const emptyMsg = dualSearch
    ? (hasActiveSearch ? 'Tidak ada data ditemukan.' : 'Masukkan username atau konten lalu tekan Cari.')
    : 'Belum ada riwayat perubahan.'
  const modalWidth = dualSearch ? 900 : 780

  if (!mounted) return null

  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-[100000] flex items-center justify-center',
        'bg-black/40 transition-opacity duration-200',
        visible ? 'opacity-100' : 'opacity-0'
      )}
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className={cn(
          'bg-white rounded-lg shadow-2xl flex flex-col overflow-hidden',
          'transition-all duration-200',
          visible ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
        )}
        style={{ width: modalWidth, maxWidth: 'calc(100vw - 48px)', maxHeight: '85vh', zoom: '90%' }}
      >
        {/* ── Dark header ── */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#4a5568] text-white flex-shrink-0">
          <div className="min-w-0">
            <p className="text-[14px] font-semibold leading-tight">{title}</p>
            {refLabel && (
              <p className="text-[12px] text-gray-300 mt-0.5 truncate">{refLabel}</p>
            )}
          </div>
          <button
            onClick={onClose}
            className="ml-3 flex-shrink-0 text-white/70 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ── Search bar ── */}
        <div className="flex items-center gap-2 px-4 py-2 border-b border-gray-200 bg-gray-50 flex-shrink-0 flex-wrap">
          {dualSearch ? (
            <>
              {/* Username */}
              <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                <span className="text-[13px] text-gray-500 whitespace-nowrap flex-shrink-0">Username:</span>
                <div className="relative flex-1">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
                  <input
                    ref={firstInputRef}
                    type="text"
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Cari username..."
                    className="w-full h-7 pl-7 pr-3 text-[13px] border border-gray-300 rounded-sm bg-white outline-none focus:border-blue-400 placeholder:text-gray-400"
                  />
                </div>
              </div>
              {/* Konten */}
              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                <span className="text-[13px] text-gray-500 whitespace-nowrap flex-shrink-0">Konten:</span>
                <div className="relative flex-1">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
                  <input
                    type="text"
                    value={contentInput}
                    onChange={(e) => setContentInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Cari aktivitas, modul, cabang..."
                    className="w-full h-7 pl-7 pr-3 text-[13px] border border-gray-300 rounded-sm bg-white outline-none focus:border-blue-400 placeholder:text-gray-400"
                  />
                </div>
              </div>
            </>
          ) : (
            /* Single search */
            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
              <span className="text-[13px] text-gray-500 whitespace-nowrap flex-shrink-0">Cari:</span>
              <div className="relative flex-1">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
                <input
                  ref={firstInputRef}
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Aktivitas, user, cabang..."
                  className="w-full h-7 pl-7 pr-3 text-[13px] border border-gray-300 rounded-sm bg-white outline-none focus:border-blue-400 placeholder:text-gray-400"
                />
              </div>
            </div>
          )}

          {/* Tombol aksi */}
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              onClick={handleSearch}
              disabled={loading}
              className="h-7 px-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[12px] font-medium rounded-sm transition-colors"
            >
              Cari
            </button>
            {hasActiveSearch && (
              <button
                onClick={handleReset}
                title="Reset"
                className="h-7 px-2 text-[12px] text-gray-500 hover:text-gray-700 border border-gray-300 rounded-sm transition-colors"
              >
                Reset
              </button>
            )}
            <button
              onClick={() => load(page, search, username, content)}
              disabled={loading}
              title="Refresh"
              className="h-7 w-7 flex items-center justify-center border border-gray-300 rounded-sm text-gray-500 hover:bg-gray-100 hover:text-gray-700 transition-colors"
            >
              <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            </button>
          </div>
        </div>

        {/* ── Table ── */}
        <div className="flex-1 overflow-y-auto">
          <DataTable<AuditRow>
            columns={columns}
            data={rows}
            rowKey={(r, i) => `${r.audt_datetime}-${i}`}
            loading={loading}
            emptyMessage={emptyMsg}
            stickyHeader={false}
            rowHeight={32}
            fontSize={13}
            className="border-0 rounded-none"
          />
        </div>

        {/* ── Pagination ── */}
        <div className="border-t border-gray-200 flex-shrink-0">
          <Pagination
            page={page}
            total={total}
            limit={limit}
            loading={loading}
            onPageChange={handlePageChange}
            onRefresh={() => load(page, search, username, content)}
            className="rounded-none border-0"
          />
        </div>
      </div>
    </div>,
    document.body
  )
}
