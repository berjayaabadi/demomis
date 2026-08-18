import { useState, useEffect, useCallback, useRef } from 'react'
import { RefreshCw, Search, Printer, History } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { SmallSelect } from '@/components/ui/small-select'
import { DatePicker } from '@/components/ui/date-picker'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { useCabangList, CabangSelect } from '@/components/ui/cabang-select'
import { fetchAndPrintZReport, fmtRp, type PosShift } from './pos-shift-shared'

interface ApiResponse { success: boolean; total: number; results: PosShift[] }

const STATUS_OPTS = [
  { value: '',       label: 'Semua Status' },
  { value: 'Open',   label: 'Open' },
  { value: 'Closed', label: 'Closed' },
]

const fmtDateTime = (s: string | null) => {
  if (!s) return '-'
  const d = new Date(String(s).replace(' ', 'T'))
  if (isNaN(d.getTime())) return String(s)
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/**
 * Riwayat Shift POS + cetak ulang Z-Report (EOD).
 *
 * Halaman ini read-only: buka/tutup shift dilakukan dari POS (tombol Buka Kas /
 * Tutup Kas). Di sini hanya melihat riwayat dan mencetak ulang Z-Report.
 */
export default function ShiftPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [data, setData]   = useState<PosShift[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [status, setStatus]           = useState('')
  const [dateFrom, setDateFrom]       = useState('')
  const [dateTo, setDateTo]           = useState('')
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  const tableContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const rows = calcPageLimit(h)
      setLimit((prev) => { if (prev === rows) return prev; setPage(1); return rows })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const fetchData = useCallback(async (
    pg: number, q: string, lim: number, cab: string, st: string, from: string, to: string,
    srt: { field: string; dir: SortDir } | null = null,
  ) => {
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim) }
      if (q)    body.query  = q
      if (cab)  body.cabang = cab
      if (st)   body.status = st
      if (from) body.date_from = from
      if (to)   body.date_to   = to
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) {
        body.sort_field = srt.field
        body.sort_dir   = srt.dir ?? 'asc'
      }
      const r = await apiFetch<ApiResponse>(API.posShiftList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    fetchData(page, search, limit, selectedCabang, status, dateFrom, dateTo, sort)
  }, [fetchData, page, search, limit, selectedCabang, status, dateFrom, dateTo, sort])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() {
    setSearchInput(''); setSearch(''); setStatus(''); setDateFrom(''); setDateTo(''); setPage(1)
  }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      {/* CabangSelect diletakkan di PageHeader (bukan Toolbar) — panel dropdown-nya
          memakai posisi absolute, kalau di dalam Toolbar akan tertutup tabel. */}
      <PageHeader breadcrumbs={[{ label: 'Customer Service', href: '#' }, { label: 'POS' }, { label: 'Shift & Z-Report' }]}
        title="Shift Kasir & Z-Report"
        right={
          <CabangSelect cabangList={cabangList} selectedCabang={selectedCabang} selectedCabangNama={selectedCabangNama}
            onChange={(kode) => { setSelectedCabang(kode); setPage(1) }} />
        }
      />

      <Toolbar className="border-gray-300">
        <SmallSelect value={status} onChange={(v) => { setStatus(v); setPage(1) }} options={STATUS_OPTS} className="w-[140px]" />
        <ToolbarDivider />
        <DatePicker value={dateFrom} onChange={(v) => { setDateFrom(v); setPage(1) }} placeholder="Dari tanggal" />
        <DatePicker value={dateTo} onChange={(v) => { setDateTo(v); setPage(1) }} placeholder="Sampai tanggal" />
        <ToolbarDivider />
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari no. shift / kasir / device..." />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}>
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<PosShift>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.shift_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          columns={[
            {
              key: 'shift_no', header: 'No. Shift', sortable: true, className: 'w-[140px]',
              cell: (r) => <span className="font-mono font-medium text-gray-800">{r.shift_no}</span>,
            },
            {
              key: 'shift_device_kode', header: 'Device', className: 'w-[140px]',
              cell: (r) => (
                <span className="text-gray-700">
                  <span className="font-mono">{r.shift_device_kode || '-'}</span>
                  {r.shift_device_nama && <span className="block text-[10px] text-gray-400 truncate">{r.shift_device_nama}</span>}
                </span>
              ),
            },
            { key: 'shift_cabang', header: 'Cabang', className: 'w-[70px]', cell: (r) => <span className="font-mono text-gray-600">{r.shift_cabang}</span> },
            { key: 'shift_user_name', header: 'Kasir', className: 'w-[120px]', cell: (r) => <span className="text-gray-700 truncate">{r.shift_user_name || '-'}</span> },
            { key: 'shift_open_at', header: 'Buka', className: 'w-[110px]', cell: (r) => <span className="text-gray-600 text-[11px]">{fmtDateTime(r.shift_open_at)}</span> },
            { key: 'shift_close_at', header: 'Tutup', className: 'w-[110px]', cell: (r) => <span className="text-gray-600 text-[11px]">{fmtDateTime(r.shift_close_at)}</span> },
            {
              key: 'shift_trx_count', header: 'Trx', className: 'w-[60px]', align: 'right',
              cell: (r) => <span className="tabular-nums text-gray-700">{Number(r.shift_trx_count ?? 0)}</span>,
            },
            {
              key: 'shift_sales_total', header: 'Total Jual', className: 'w-[120px]', align: 'right',
              cell: (r) => <span className="tabular-nums text-gray-800">{r.shift_status === 'Closed' ? fmtRp(r.shift_sales_total) : '—'}</span>,
            },
            {
              key: 'shift_cash_diff', header: 'Selisih Kas', className: 'w-[120px]', align: 'right',
              cell: (r) => {
                if (r.shift_status !== 'Closed') return <span className="text-gray-400">—</span>
                const d = Number(r.shift_cash_diff ?? 0)
                if (Math.abs(d) < 0.5) return <span className="tabular-nums text-green-600">Pas</span>
                return (
                  <span className={`tabular-nums font-medium ${d > 0 ? 'text-amber-600' : 'text-red-600'}`}>
                    {d > 0 ? '+' : '−'}{fmtRp(Math.abs(d))}
                  </span>
                )
              },
            },
            {
              key: 'shift_status', header: 'Status', className: 'w-[80px]',
              cell: (r) => (
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${r.shift_status === 'Open' ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'}`}>
                  {r.shift_status}
                </span>
              ),
            },
            {
              key: '_print', header: '', className: 'w-[80px]', align: 'center',
              cell: (r) => (
                <button type="button" onClick={() => void fetchAndPrintZReport(r.shift_id)}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-50 text-gray-700 hover:bg-gray-100 border border-gray-200"
                  title={r.shift_status === 'Closed' ? 'Cetak ulang Z-Report' : 'Cetak X-Report (shift masih berjalan)'}>
                  <Printer className="w-3 h-3" /> {r.shift_status === 'Closed' ? 'Z' : 'X'}
                </button>
              ),
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={setPage}
        onRefresh={() => fetchData(page, search, limit, selectedCabang, status, dateFrom, dateTo, sort)} />

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="PosShift" />
    </div>
  )
}
