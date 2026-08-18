import { useState, useEffect, useCallback, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Search, RefreshCw, X } from 'lucide-react'
import DataTable, { type DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'

// ── Types ────────────────────────────────────────────────────────────────────

export type DrilldownMode = 'opening' | 'debit' | 'kredit' | 'all'

interface DetailRow {
  buku_id:         number
  buku_tanggal:    string
  buku_ref:        string
  buku_ref2:       string
  buku_akun_kode:  string
  buku_keterangan: string
  buku_debet:      number | string
  buku_kredit:     number | string
  buku_jenis:      string
  buku_cabang:     string
  akun_nama:       string
}

interface DetailResponse {
  success: boolean
  message?: string
  results: DetailRow[]
  total_debet?: number
  total_kredit?: number
}

function fmtRp(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n) || n === 0) return '-'
  return n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const LIMIT = 20

const MODE_LABEL: Record<DrilldownMode, string> = {
  opening: 'Opening Balance',
  debit:   'Debit',
  kredit:  'Credit',
  all:     'Seluruh Transaksi',
}

// ── Props ────────────────────────────────────────────────────────────────────

interface TrialBalanceDetailModalProps {
  open:      boolean
  onClose:   () => void
  dateFrom:  string
  dateTo:    string
  cabang:    string
  akunKode:  string
  akunNama:  string
  mode:      DrilldownMode
}

export default function TrialBalanceDetailModal({
  open, onClose, dateFrom, dateTo, cabang, akunKode, akunNama, mode,
}: TrialBalanceDetailModalProps) {
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(false)

  const [rows, setRows]       = useState<DetailRow[]>([])
  const [totals, setTotals]   = useState<{ debet: number; kredit: number } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const [page, setPage]               = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch]           = useState('')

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

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const load = useCallback(async () => {
    if (!akunKode || !cabang || !dateFrom || !dateTo) return
    setLoading(true); setError(null)
    try {
      const body: Record<string, string> = { date_from: dateFrom, date_to: dateTo, cabang, akun_kode: akunKode, mode }
      const r = await apiFetch<DetailResponse>(API.trialBalanceDetail, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError(r.message || 'Gagal memuat detail transaksi.'); setRows([]); setTotals(null) }
      else {
        setRows(r.results ?? [])
        setTotals({ debet: r.total_debet ?? 0, kredit: r.total_kredit ?? 0 })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setRows([]); setTotals(null)
    } finally { setLoading(false) }
  }, [akunKode, cabang, dateFrom, dateTo, mode])

  useEffect(() => {
    if (!open) return
    setPage(1); setSearch(''); setSearchInput('')
    load()
  }, [open, load])

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((r) =>
      r.buku_ref?.toLowerCase().includes(q) ||
      r.buku_keterangan?.toLowerCase().includes(q) ||
      r.buku_jenis?.toLowerCase().includes(q)
    )
  }, [rows, search])

  const pagedRows = useMemo(() => {
    const start = (page - 1) * LIMIT
    return filteredRows.slice(start, start + LIMIT)
  }, [filteredRows, page])

  function handleSearch() {
    setPage(1)
    setSearch(searchInput)
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter') handleSearch()
  }

  function handleReset() {
    setPage(1); setSearch(''); setSearchInput('')
  }

  const columns: DataTableColumn<DetailRow>[] = [
    { key: 'buku_tanggal',    header: 'Tanggal',    className: 'w-[100px]', sortable: true, cell: (r) => formatDate(r.buku_tanggal) },
    { key: 'buku_ref',        header: 'No. Ref',     className: 'w-[140px]', sortable: true, cell: (r) => <span className="font-mono">{r.buku_ref}</span> },
    { key: 'buku_jenis',      header: 'Jenis',       className: 'w-[130px]', sortable: true },
    { key: 'buku_keterangan', header: 'Keterangan',  nowrap: false },
    { key: 'buku_debet',      header: 'Debit',       className: 'w-[130px] text-right', align: 'right', cell: (r) => <span className="tabular-nums">{fmtRp(r.buku_debet)}</span> },
    { key: 'buku_kredit',     header: 'Credit',      className: 'w-[130px] text-right', align: 'right', cell: (r) => <span className="tabular-nums">{fmtRp(r.buku_kredit)}</span> },
  ]

  if (!mounted) return null

  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-[100010] flex items-center justify-center',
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
        style={{ width: 980, maxWidth: 'calc(100vw - 48px)', maxHeight: '85vh', zoom: '90%' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#4a5568] text-white flex-shrink-0">
          <div className="min-w-0">
            <p className="text-[14px] font-semibold leading-tight">
              Detail Transaksi &mdash; {MODE_LABEL[mode]}
            </p>
            <p className="text-[12px] text-gray-300 mt-0.5 truncate">
              {akunKode} - {akunNama} &middot; {formatDate(dateFrom)} - {formatDate(dateTo)}
            </p>
          </div>
          <button onClick={onClose} className="ml-3 flex-shrink-0 text-white/70 hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search bar */}
        <div className="flex items-center gap-2 px-4 py-2 border-b border-gray-200 bg-gray-50 flex-shrink-0 flex-wrap">
          <div className="flex items-center gap-2 flex-1 min-w-[200px]">
            <span className="text-[13px] text-gray-500 whitespace-nowrap flex-shrink-0">Cari:</span>
            <div className="relative flex-1">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="No. ref, keterangan, jenis..."
                className="w-full h-7 pl-7 pr-3 text-[13px] border border-gray-300 rounded-sm bg-white outline-none focus:border-blue-400 placeholder:text-gray-400"
              />
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              onClick={handleSearch}
              disabled={loading}
              className="h-7 px-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[12px] font-medium rounded-sm transition-colors"
            >
              Cari
            </button>
            {search && (
              <button
                onClick={handleReset}
                title="Reset"
                className="h-7 px-2 text-[12px] text-gray-500 hover:text-gray-700 border border-gray-300 rounded-sm transition-colors"
              >
                Reset
              </button>
            )}
            <button
              onClick={load}
              disabled={loading}
              title="Refresh"
              className="h-7 w-7 flex items-center justify-center border border-gray-300 rounded-sm text-gray-500 hover:bg-gray-100 hover:text-gray-700 transition-colors"
            >
              <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-y-auto">
          <DataTable<DetailRow>
            columns={columns}
            data={pagedRows}
            rowKey={(r) => r.buku_id}
            loading={loading}
            error={error}
            emptyMessage={search ? 'Tidak ada transaksi yang cocok dengan pencarian.' : 'Tidak ada transaksi pada periode ini.'}
            stickyHeader={false}
            rowHeight={30}
            fontSize={13}
            className="border-0 rounded-none"
          />
        </div>

        {/* Totals */}
        {totals && filteredRows.length > 0 && (
          <div className="flex items-center justify-end gap-6 px-4 py-1.5 border-t border-gray-200 bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
            <span>Total Debit: <span className="font-medium text-gray-800 font-mono">{fmtRp(totals.debet)}</span></span>
            <span>Total Credit: <span className="font-medium text-gray-800 font-mono">{fmtRp(totals.kredit)}</span></span>
          </div>
        )}

        {/* Pagination */}
        <div className="border-t border-gray-200 flex-shrink-0">
          <Pagination
            page={page}
            total={filteredRows.length}
            limit={LIMIT}
            loading={loading}
            onPageChange={setPage}
            onRefresh={load}
            className="rounded-none border-0"
          />
        </div>
      </div>
    </div>,
    document.body
  )
}
