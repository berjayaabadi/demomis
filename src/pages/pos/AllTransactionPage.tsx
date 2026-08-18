import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Search, Printer, ChevronDown, Check } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { SmallSelect } from '@/components/ui/small-select'
import { type Cabang } from '@/components/ui/cabang-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import PosReceiptModal from '@/components/ui/pos-receipt-modal'
import PosTransaction360Modal from '@/components/ui/pos-transaction-360-modal'

interface TrxRow {
  pos_id:        string
  pos_no:        string
  pos_tanggal:   string
  pos_cabang:    string
  pos_pool:      string
  pos_type:      string
  pos_cust_no:   string | null
  pos_cust_nama: string | null
  pos_cust_acc:  string | null
  pos_total_item: string | number
  pos_subtotal:  string | number
  pos_diskon:    string | number
  pos_ppn:       string | number
  pos_total:     string | number
  pos_bayar:     string | number
  pos_status:    string
  pos_creator:   string | null
  pos_date_create: string | null
  // Ditambahkan backend list(): nilai riil & komposisi AP.
  display_total?: string | number
  line_total?:    string | number
  ap_total?:      string | number
  nonap_total?:   string | number
  ap_count?:      string | number
  nonap_count?:   string | number
  komposisi?:     string          // 'Sales' | 'Ambil Paket' | 'Sales + AP'
  reff_so?:       string          // SO paket asal (utk transaksi yg mengandung AP)
}

// Baris tampilan: transaksi 'Sales + AP' dipecah jadi 2 baris (Sales & AP).
interface DisplayRow extends TrxRow {
  _rowKey:  string
  _variant: 'full' | 'sales' | 'ap'   // 'full' = baris utuh; 'sales'/'ap' = porsi pisahan
  _shownTotal: number
  _shownNo:    string                 // No SO tampilan (Reff utk porsi AP hanya-AP)
  _komposisiLabel: string
}

interface ApiResponse { success: boolean; total: number; results: TrxRow[] }
interface CabangListResponse { success: boolean; results: Cabang[] }

const ALL_CABANG = 'ALL'
const TYPE_OPTS = [
  { value: '', label: 'Semua Type' },
  { value: 'Retail', label: 'Retail' },
  { value: 'Treatment', label: 'Treatment' },
  { value: 'Paket', label: 'Paket' },
]
const STATUS_OPTS = [
  { value: '', label: 'Semua Status' },
  { value: 'Draft', label: 'Draft' },
  { value: 'Invoiced', label: 'Invoiced' },
  { value: 'Posted', label: 'Posted' },
  { value: 'Retur', label: 'Retur' },
  { value: 'Cancel', label: 'Cancel' },
]

function fmtRp(n: number): string { return n.toLocaleString('id-ID', { maximumFractionDigits: 2 }) }
function fmtDate(s: string | null): string {
  if (!s) return '-'
  const d = new Date(s.replace(' ', 'T'))
  if (isNaN(d.getTime())) return '-'
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function statusBadge(s: string): string {
  switch (s) {
    case 'Invoiced': return 'bg-green-100 text-green-700'
    case 'Posted':   return 'bg-emerald-100 text-emerald-700'
    case 'Draft':    return 'bg-amber-100 text-amber-700'
    case 'Retur':    return 'bg-orange-100 text-orange-700'
    case 'Cancel':   return 'bg-red-100 text-red-600'
    default:         return 'bg-gray-100 text-gray-500'
  }
}

export default function AllTransactionPage() {
  const { user } = useAuth()

  const [data, setData]   = useState<TrxRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [typeFilter, setTypeFilter]     = useState('')
  const [statusFilter, setStatusFilter] = useState('Invoiced')
  const [dateFrom, setDateFrom]         = useState('')
  const [dateTo, setDateTo]             = useState('')

  // Filter cabang (navbar) — default cabang user.
  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState<string>('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  // Faktur re-print + 360 view
  const [receiptId, setReceiptId] = useState<number | null>(null)
  const [detailId, setDetailId]   = useState<number | null>(null)
  // Retur
  const [returId, setReturId]     = useState<number | null>(null)
  const [returBusy, setReturBusy] = useState(false)

  const tableContainerRef = useRef<HTMLDivElement>(null)

  // Dynamic page limit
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

  // Load cabang list; default = cabang user.
  useEffect(() => {
    if (!user) return
    setSelectedCabang(user.user_cabang)
    if (user.user_groupid === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then((r) => setCabangList((r.results ?? []).filter((c) => c.cabang_kode !== 'ALL')))
        .catch(() => {})
    } else {
      apiFetch<CabangListResponse>(API.cabangList)
        .then((res) => { if (res.success) setCabangList(res.results ?? []) })
        .catch(() => {})
    }
  }, [user])

  // Close cabang dropdown on outside click
  useEffect(() => {
    if (!cabangOpen) return
    function handler(e: MouseEvent) {
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [cabangOpen])

  const fetchData = useCallback(async (
    pg: number, cab: string, q: string, lim: number, type: string, status: string, from: string, to: string,
    srt: { field: string; dir: SortDir } | null = null,
  ) => {
    if (!cab) return
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim) }
      if (q) body.query = q
      if (cab && cab !== ALL_CABANG) body.cabang = cab
      if (type) body.type = type
      if (status) body.status = status
      if (from) body.date_from = from
      if (to) body.date_to = to
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir ?? 'asc' }
      const r = await apiFetch<ApiResponse>(API.posList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    fetchData(page, selectedCabang, search, limit, typeFilter, statusFilter, dateFrom, dateTo, sort)
  }, [fetchData, page, selectedCabang, search, limit, typeFilter, statusFilter, dateFrom, dateTo, sort])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() {
    setSearchInput(''); setSearch(''); setTypeFilter(''); setStatusFilter('Invoiced')
    setDateFrom(''); setDateTo(''); setPage(1)
  }
  function handleSelectCabang(kode: string) { setSelectedCabang(kode); setCabangOpen(false); setPage(1) }

  function refresh() { fetchData(page, selectedCabang, search, limit, typeFilter, statusFilter, dateFrom, dateTo, sort) }

  // Baris tampilan: transaksi campuran (Sales + AP) dipecah jadi 2 baris —
  // porsi Sales (non-AP) dan porsi Ambil Paket — masing-masing dgn totalnya.
  // Transaksi murni (Sales saja / AP saja) tetap 1 baris.
  const displayRows = useMemo<DisplayRow[]>(() => {
    const out: DisplayRow[] = []
    for (const r of data) {
      const komposisi = r.komposisi || 'Sales'
      const apTotal    = Number(r.ap_total ?? 0)
      const nonApTotal = Number(r.nonap_total ?? 0)
      const displayTotal = Number(r.display_total ?? r.pos_total ?? 0)
      if (komposisi === 'Sales + AP') {
        // Porsi Sales
        out.push({
          ...r, _rowKey: `${r.pos_id}-sales`, _variant: 'sales',
          _shownTotal: nonApTotal, _shownNo: r.pos_no, _komposisiLabel: 'Sales',
        })
        // Porsi Ambil Paket — No. tampilkan Reff (SO paket asal)
        out.push({
          ...r, _rowKey: `${r.pos_id}-ap`, _variant: 'ap',
          _shownTotal: apTotal, _shownNo: r.reff_so || r.pos_no, _komposisiLabel: 'Ambil Paket',
        })
      } else {
        // AP murni → No tampilkan Reff (SO paket asal), krn AP tak buat SO baru.
        const shownNo = komposisi === 'Ambil Paket' ? (r.reff_so || r.pos_no) : r.pos_no
        out.push({
          ...r, _rowKey: `${r.pos_id}`, _variant: 'full',
          _shownTotal: displayTotal, _shownNo: shownNo, _komposisiLabel: komposisi,
        })
      }
    }
    return out
  }, [data])

  async function handleRetur() {
    if (!returId) return
    setReturBusy(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        API.posRetur, { method: 'POST', body: toFormBody({ pos_id: String(returId) }) }
      )
      if (r.success) { toast.success(r.message); setReturId(null); setDetailId(null); refresh() }
      else toast.error(r.message)
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal memproses retur.')
    } finally { setReturBusy(false) }
  }

  const dateInputCls = 'h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-sm outline-none focus:border-brand-400'

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Kasir', href: '#' }, { label: 'All Transaction' }]}
        title="All Transaction"
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
            <span className="hidden sm:inline">Cabang :</span>
            <button type="button" onClick={() => setCabangOpen((v) => !v)}
              className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors">
              <span className="truncate">
                {selectedCabang === ALL_CABANG ? 'Semua Cabang' : (cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama || selectedCabang)}
              </span>
              <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                <button type="button" onClick={() => handleSelectCabang(ALL_CABANG)}
                  className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                    selectedCabang === ALL_CABANG ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}>
                  <span className="flex-1 truncate">Semua Cabang</span>
                  {selectedCabang === ALL_CABANG && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                </button>
                {cabangList.map((c) => {
                  const active = c.cabang_kode === selectedCabang
                  return (
                    <button key={c.cabang_id} type="button" onClick={() => handleSelectCabang(c.cabang_kode)}
                      className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                        active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}>
                      <span className="flex-1 truncate">{c.cabang_nama}<span className="text-gray-400 font-normal"> - {c.cabang_kode}</span></span>
                      {active && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        }
      />

      <Toolbar className="border-gray-300 flex-wrap gap-y-1">
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari no SO / customer..." />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />

        <ToolbarDivider />

        <div style={{ zoom: '90%' }}><SmallSelect value={typeFilter} onChange={(v) => { setTypeFilter(v); setPage(1) }} options={TYPE_OPTS} /></div>
        <div style={{ zoom: '90%' }}><SmallSelect value={statusFilter} onChange={(v) => { setStatusFilter(v); setPage(1) }} options={STATUS_OPTS} /></div>

        <ToolbarDivider />

        <label className="flex items-center gap-1 text-theme-sm text-gray-600">
          <span className="hidden sm:inline">Dari</span>
          <input type="date" className={dateInputCls} value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1) }} />
        </label>
        <label className="flex items-center gap-1 text-theme-sm text-gray-600">
          <span className="hidden sm:inline">s/d</span>
          <input type="date" className={dateInputCls} value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1) }} />
        </label>

        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        {/* DisplayRow (bukan TrxRow): baris 'Sales + AP' dipecah jadi 2 baris,
            sehingga tiap baris punya _rowKey/_variant/_shownNo/_shownTotal. */}
        <DataTable<DisplayRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={displayRows}
          rowKey={(r) => r._rowKey}
          sort={sort}
          externallySorted
          onSortChange={(s) => { setSort(s); setPage(1) }}
          columns={[
            {
              key: 'pos_no', header: 'No. SO', sortable: true, className: 'w-[150px]',
              cell: (r) => (
                <button type="button" className="font-mono font-medium text-brand-600 hover:underline text-left"
                  onClick={(e) => { e.stopPropagation(); setDetailId(Number(r.pos_id)) }}
                  title={r._variant === 'ap' ? 'Ambil Paket — No. Reff (SO paket asal). Klik lihat detail transaksi.' : 'Lihat detail transaksi (360°)'}>
                  {r._shownNo}
                  {r._variant === 'ap' && <span className="ml-1 text-[9px] text-emerald-600 font-sans">(Reff)</span>}
                </button>
              ),
            },
            {
              key: 'komposisi', header: 'Komposisi', className: 'w-[110px]',
              cell: (r) => {
                const k = r._komposisiLabel
                return <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap',
                  k === 'Ambil Paket' ? 'bg-emerald-50 text-emerald-700'
                    : k === 'Sales + AP' ? 'bg-amber-50 text-amber-700'
                    : 'bg-blue-50 text-blue-700')}>{k}</span>
              },
            },
            {
              key: 'pos_date_create', header: 'Tanggal', className: 'w-[140px]',
              cell: (r) => <span className="text-gray-600 text-xs">{fmtDate(r.pos_date_create || r.pos_tanggal)}</span>,
            },
            {
              key: 'pos_type', header: 'Type', className: 'w-[100px]',
              cell: (r) => <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-indigo-50 text-indigo-700">{r.pos_type}</span>,
            },
            {
              key: 'pos_cust_acc', header: 'Cust. Acc', className: 'w-[110px]',
              cell: (r) => <span className="font-mono text-gray-600 text-xs">{r.pos_cust_acc || '-'}</span>,
            },
            {
              key: 'pos_cust_nama', header: 'Customer',
              cell: (r) => <span className="text-gray-700 truncate">{r.pos_cust_nama || '-'} <span className="text-gray-400 text-xs">{r.pos_cust_no}</span></span>,
            },
            {
              key: 'pos_cabang', header: 'Cabang', className: 'w-[80px]',
              cell: (r) => <span className="font-mono text-gray-600">{r.pos_cabang}</span>,
            },
            {
              key: 'pos_total_item', header: 'Total Item', className: 'w-[90px]', align: 'right',
              cell: (r) => <span className="tabular-nums text-gray-600">{Number(r.pos_total_item)}</span>,
            },
            {
              key: 'pos_total', header: 'Total', className: 'w-[130px]', align: 'right',
              cell: (r) => (
                <span className={cn('tabular-nums font-medium', r._variant === 'ap' ? 'text-emerald-700' : 'text-gray-800')}
                  title={r._variant === 'ap' ? 'Nilai Ambil Paket (dibayar dari deposit paket)' : undefined}>
                  {fmtRp(r._shownTotal)}
                </span>
              ),
            },
            {
              key: 'pos_status', header: 'Status', className: 'w-[100px]',
              cell: (r) => <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', statusBadge(r.pos_status))}>{r.pos_status}</span>,
            },
            {
              key: 'pos_creator', header: 'Kasir', className: 'w-[110px]',
              cell: (r) => <span className="text-gray-600 truncate">{r.pos_creator || '-'}</span>,
            },
            {
              key: '_act', header: '', className: 'w-[90px]', align: 'center',
              cell: (r) => (
                <button type="button"
                  onClick={(e) => { e.stopPropagation(); setReceiptId(Number(r.pos_id)) }}
                  className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium rounded border border-brand-300 text-brand-600 hover:bg-brand-50"
                  title="Cetak / lihat faktur">
                  <Printer className="w-3.5 h-3.5" /> Faktur
                </button>
              ),
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={setPage} onRefresh={refresh} />

      <PosTransaction360Modal
        posId={detailId}
        onClose={() => setDetailId(null)}
        onReprint={(id) => { setDetailId(null); setReceiptId(id) }}
        onRetur={(id) => setReturId(id)}
      />

      <PosReceiptModal posId={receiptId} onClose={() => setReceiptId(null)} />

      <ConfirmDialog
        open={returId != null}
        onClose={() => setReturId(null)}
        onConfirm={handleRetur}
        title="Retur Transaksi"
        message="Retur akan MEMBALIKKAN seluruh transaksi ini: stok dikembalikan, jurnal & HPP dibalik, pembayaran/Gift Voucher dikembalikan, dan status menjadi Retur. Tindakan ini tidak dapat dibatalkan. Lanjutkan?"
        confirmText="Retur"
        variant="danger"
        loading={returBusy}
      />
    </div>
  )
}
