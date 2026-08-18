import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { RefreshCw, Search, ChevronDown, Check, X, AlertTriangle, History } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'
import DataTable, { TABLE_ROW_HEIGHT, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { type Cabang } from '@/components/ui/cabang-select'
import Modal from '@/components/ui/modal'

interface CabangListResponse { success: boolean; results: Cabang[] }

interface HistRow {
  movement_id:        string
  movement_no:        string | null
  movement_type:      string | null
  movement_tanggal:   string | null
  movement_qty_before: number | string | null
  movement_qty_change: number | string | null
  movement_qty_after:  number | string | null
  movement_harga:     number | string | null
  movement_keterangan: string | null
  movement_gudang:    string | null
  satuan_nama:        string | null
}

interface LayerRow {
  id:            string
  item_id:       string
  produk_kode:   string
  produk_nama:   string
  layer_lotid:   string | null
  batch_number:  string | null
  layer_date:    string | null
  exp_date:      string | null
  qty_original:  number | string | null
  qty_remaining: number | string | null
  satuan_kecil:  string | null
  source_type:   string | null
  source_id:     string | null
  receipt_ref:   string | null
  layer_status:  string | null
  harga_beli:    number | string | null
  avg_cost:      number | string | null
  nilai_sisa:    number | string | null
}

interface ApiResponse { success: boolean; total: number; results: LayerRow[] }
interface ProdukOption { value: string; produk_kode: string; label: string }

function fmtNum(v: number | string | null | undefined) {
  if (v == null || v === '') return '-'
  const n = parseFloat(String(v))
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

// Hari menuju kadaluarsa (negatif = sudah lewat). null bila tidak ada exp.
function daysToExp(exp: string | null): number | null {
  if (!exp) return null
  const d = new Date(exp + 'T00:00:00')
  if (isNaN(d.getTime())) return null
  const today = new Date(); today.setHours(0, 0, 0, 0)
  return Math.round((d.getTime() - today.getTime()) / 86400000)
}

export default function CostLayerPage() {
  const { user } = useAuth()

  const [data, setData]   = useState<LayerRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [searched, setSearched]       = useState(false)

  // History transaksi per lot (modal)
  const [histOpen, setHistOpen]       = useState(false)
  const [histLot, setHistLot]         = useState<LayerRow | null>(null)
  const [histData, setHistData]       = useState<HistRow[]>([])
  const [histLoading, setHistLoading] = useState(false)

  // Cabang filter
  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  // Produk filter (select-search)
  const [produkQuery, setProdukQuery]       = useState('')
  const [produkOptions, setProdukOptions]   = useState<ProdukOption[]>([])
  const [produkSelected, setProdukSelected] = useState<ProdukOption | null>(null)
  const [produkOpen, setProdukOpen]         = useState(false)
  const [produkLoading, setProdukLoading]   = useState(false)
  const [produkDropdownPos, setProdukDropdownPos] = useState({ top: 0, left: 0, width: 0 })
  const produkRef       = useRef<HTMLDivElement>(null)
  const produkBtnRef    = useRef<HTMLButtonElement>(null)
  const produkPortalRef = useRef<HTMLDivElement>(null)
  const produkTimer     = useRef<ReturnType<typeof setTimeout> | null>(null)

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

  useEffect(() => {
    if (!cabangOpen) return
    function handler(e: MouseEvent) {
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [cabangOpen])

  useEffect(() => {
    if (!produkOpen) return
    function handler(e: MouseEvent) {
      const t = e.target as Node
      if (!produkRef.current?.contains(t) && !produkPortalRef.current?.contains(t)) setProdukOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [produkOpen])

  const searchProduk = useCallback((q: string) => {
    if (produkTimer.current) clearTimeout(produkTimer.current)
    produkTimer.current = setTimeout(() => {
      setProdukLoading(true)
      apiFetch<{ success: boolean; results: ProdukOption[] }>(`${API.inventoryCostLayerProdukSearch}?query=${encodeURIComponent(q)}&cabang=${encodeURIComponent(selectedCabang)}`)
        .then((r) => setProdukOptions(r.results ?? []))
        .catch(() => {})
        .finally(() => setProdukLoading(false))
    }, 250)
  }, [selectedCabang])

  const fetchData = useCallback(async (pg: number, cab: string, q: string, lim: number, produkId: string) => {
    if (!cab || !produkId) return   // produk WAJIB (seperti Kartu Average Cost)
    setLoading(true); setError(null); setSearched(true)
    try {
      const body: Record<string, string> = {
        start: String((pg - 1) * lim), limit: String(lim), cabang: cab, only_active: '1',
        produk_id: produkId,
      }
      if (q) body.query = q
      const r = await apiFetch<ApiResponse>(API.inventoryCostLayerList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    if (produkSelected) fetchData(page, selectedCabang, search, limit, produkSelected.value)
  }, [fetchData, page, selectedCabang, search, limit, produkSelected])

  // Cabang berganti → reset (produk lama tidak relevan).
  useEffect(() => {
    setData([]); setTotal(0); setSearched(false); setProdukSelected(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCabang])

  // Buka modal history transaksi 1 lot.
  const openHistory = useCallback(async (row: LayerRow) => {
    setHistLot(row); setHistOpen(true); setHistLoading(true); setHistData([])
    try {
      const r = await apiFetch<{ success: boolean; results: HistRow[] }>(API.inventoryCostLayerHistory, {
        method: 'POST', body: toFormBody({ cabang: selectedCabang, lotid: row.layer_lotid ?? '' }),
      })
      setHistData(r.success ? (r.results ?? []) : [])
    } catch { setHistData([]) }
    finally { setHistLoading(false) }
  }, [selectedCabang])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset()  { setSearchInput(''); setSearch(''); setPage(1) }

  const selectedCabangNama = cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama
    || user?.user_cabangnama || '—'

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Cost Layer (Lot)' }]}
        title="Cost Layer (Lot Stok)"
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
            <span className="hidden sm:inline">Cabang :</span>
            <button type="button" onClick={() => setCabangOpen((v) => !v)}
              className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors">
              <span className="truncate">{selectedCabangNama}</span>
              <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                {cabangList.map((c) => {
                  const active = c.cabang_kode === selectedCabang
                  return (
                    <button key={c.cabang_id} type="button"
                      onClick={() => { setSelectedCabang(c.cabang_kode); setCabangOpen(false); setPage(1) }}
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

      <p className="-mt-1 mb-2 text-[12px] text-gray-400">
        Cost layer = pelacak <span className="font-medium text-gray-500">lot</span> (qty, kadaluarsa, harga beli saat diterima). No. Sumber = PO/IJ/BOM, No. Terima = PRV. Avg Cost = moving-average produk (pembanding).
      </p>

      <Toolbar className="border-gray-300">
        <div className="relative" ref={produkRef}>
          <button ref={produkBtnRef} type="button"
            onClick={() => {
              const btn = produkBtnRef.current
              if (btn) {
                let top = 0, left = 0; let el: HTMLElement | null = btn
                while (el) { top += el.offsetTop; left += el.offsetLeft; el = el.offsetParent as HTMLElement | null }
                setProdukDropdownPos({ top: top + btn.offsetHeight + 4, left, width: Math.max(btn.offsetWidth, 280) })
              }
              if (!produkOpen) { setProdukQuery(''); setProdukOpen(true); searchProduk('') } else setProdukOpen(false)
            }}
            style={{ zoom: '90%' }}
            className={cn('h-8 w-[240px] px-2.5 border rounded text-[12px] flex items-center justify-between gap-1 bg-white transition-colors',
              produkSelected ? 'border-brand-400 text-gray-800' : 'border-red-300 text-gray-400', 'hover:border-brand-400')}>
            <span className="truncate flex-1 text-left">{produkSelected ? produkSelected.label : 'Pilih Produk (wajib)...'}</span>
            {produkSelected
              ? <X className="w-3 h-3 text-gray-400 flex-shrink-0" onClick={(e) => { e.stopPropagation(); setProdukSelected(null); setData([]); setSearched(false); setPage(1) }} />
              : <ChevronDown className={cn('w-3 h-3 text-gray-400 flex-shrink-0 transition-transform', produkOpen && 'rotate-180')} />}
          </button>
          {produkOpen && createPortal(
            <div ref={produkPortalRef}
              style={{ position: 'fixed', top: produkDropdownPos.top, left: produkDropdownPos.left, width: produkDropdownPos.width, zIndex: 99999 }}
              className="bg-white border border-gray-300 rounded shadow-theme-md">
              <div className="p-2 border-b border-gray-100">
                <input autoFocus type="text" value={produkQuery}
                  onChange={(e) => { setProdukQuery(e.target.value); searchProduk(e.target.value) }}
                  placeholder="Cari nama / kode produk..."
                  className="w-full h-7 px-2 text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400" />
              </div>
              <div className="max-h-[220px] overflow-y-auto scrollbar-hide">
                {produkLoading && <p className="px-3 py-2 text-[12px] text-gray-400">Memuat...</p>}
                {!produkLoading && produkOptions.length === 0 && <p className="px-3 py-2 text-[12px] text-gray-400">Tidak ada hasil</p>}
                {!produkLoading && produkOptions.map((p) => (
                  <button key={p.value} type="button"
                    onClick={() => { setProdukSelected(p); setProdukOpen(false); setPage(1) }}
                    className={cn('w-full text-left px-3 py-1.5 text-[12px] hover:bg-gray-50 transition-colors',
                      produkSelected?.value === p.value && 'bg-brand-50 text-brand-600')}>
                    <span className="font-medium">{p.label}</span>
                    <span className="text-gray-400 ml-1.5 text-[11px]">{p.produk_kode}</span>
                  </button>
                ))}
              </div>
            </div>, document.body
          )}
        </div>

        <ToolbarDivider />
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari produk / lot / batch / no. PO / PRV..." />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<LayerRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={14}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.id}
          onRowClick={(r) => openHistory(r)}
          emptyMessage={!produkSelected ? 'Pilih produk terlebih dahulu untuk melihat cost layer.' : (searched ? 'Tidak ada cost layer (lot) untuk produk ini.' : 'Pilih produk terlebih dahulu.')}
          columns={[
            { key: 'produk_kode', header: 'Kode Produk', className: 'w-[120px]', cell: (r) => <span className="text-brand-600 font-medium text-xs">{r.produk_kode || '-'}</span> },
            { key: 'produk_nama', header: 'Nama Produk', cell: (r) => <span className="font-medium">{r.produk_nama || '-'}</span> },
            { key: 'layer_lotid', header: 'Lot ID', className: 'w-[150px]', cell: (r) => <span className="font-mono text-[12px] text-gray-600">{r.layer_lotid || '-'}</span> },
            { key: 'batch_number', header: 'Batch', className: 'w-[110px]', cell: (r) => <span className="text-gray-600 text-xs">{r.batch_number || '-'}</span> },
            { key: 'layer_date', header: 'Tgl Masuk', className: 'w-[100px]', cell: (r) => <span className="text-gray-500 text-xs">{r.layer_date ? formatDate(r.layer_date) : '-'}</span> },
            {
              key: 'exp_date', header: 'Kadaluarsa', className: 'w-[130px]',
              cell: (r) => {
                const d = daysToExp(r.exp_date)
                if (!r.exp_date) return <span className="text-gray-400 text-xs">-</span>
                const cls = d == null ? 'text-gray-500' : d < 0 ? 'text-red-600 font-semibold' : d <= 30 ? 'text-amber-600 font-medium' : 'text-gray-600'
                return (
                  <span className={cn('text-xs flex items-center gap-1', cls)}>
                    {d != null && d < 0 && <AlertTriangle className="w-3 h-3" />}
                    {formatDate(r.exp_date)}
                    {d != null && <span className="text-[10px] opacity-70">({d < 0 ? `${-d}h lewat` : `${d}h`})</span>}
                  </span>
                )
              },
            },
            { key: 'qty_remaining', header: 'Qty Sisa', className: 'w-[90px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-medium text-gray-800">{fmtNum(r.qty_remaining)}</span> },
            { key: 'satuan_kecil', header: 'Satuan', className: 'w-[80px]', cell: (r) => <span className="text-gray-500 text-xs">{r.satuan_kecil || '-'}</span> },
            { key: 'harga_beli', header: 'Harga Beli', className: 'w-[120px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-medium text-gray-900">{fmtNum(r.harga_beli)}</span> },
            { key: 'avg_cost', header: 'Avg Cost', className: 'w-[110px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-400 text-xs">{fmtNum(r.avg_cost)}</span> },
            { key: 'nilai_sisa', header: 'Nilai Sisa', className: 'w-[130px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-semibold text-gray-900">{fmtNum(r.nilai_sisa)}</span> },
            { key: 'source_id', header: 'No. Sumber', className: 'w-[150px]', cell: (r) => (
              <span className="text-gray-700 text-xs">
                <span className="font-mono">{r.source_id || '-'}</span>
                {r.source_type && <span className="block text-[10px] text-gray-400">{r.source_type}</span>}
              </span>
            ) },
            { key: 'receipt_ref', header: 'No. Terima (PRV)', className: 'w-[150px]', cell: (r) => <span className="font-mono text-xs text-gray-600">{r.receipt_ref || '-'}</span> },
            {
              key: '_hist', header: '', className: 'w-[44px]', align: 'center',
              cell: (r) => (
                <button type="button" title="Riwayat transaksi lot ini"
                  onClick={(e) => { e.stopPropagation(); openHistory(r) }}
                  className="p-1 rounded text-gray-400 hover:bg-brand-50 hover:text-brand-600 transition-colors">
                  <History className="w-3.5 h-3.5" />
                </button>
              ),
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading}
        onPageChange={setPage} onRefresh={() => fetchData(page, selectedCabang, search, limit, produkSelected?.value ?? '')} />

      {/* Modal: history transaksi 1 lot */}
      <Modal
        open={histOpen}
        onClose={() => setHistOpen(false)}
        title="Riwayat Transaksi Lot"
        subtitle={histLot ? `${histLot.produk_kode} — ${histLot.layer_lotid ?? '-'}` : undefined}
        width="80vw"
        centered
        zoom={0.9}
        maxHeight="95vh"
      >
        <div className="flex flex-col h-[70vh]">
          <div className="flex-1 min-h-0 overflow-auto px-5 py-3">
            <DataTable<HistRow>
              className="border border-gray-200 rounded-lg"
              rowHeight={TABLE_ROW_HEIGHT}
              fontSize={14}
              loading={histLoading}
              data={histData}
              rowKey={(r, i) => `${r.movement_id}_${i}`}
              emptyMessage="Belum ada transaksi untuk lot ini."
              columns={[
                { key: 'movement_tanggal', header: 'Tanggal', className: 'w-[100px]', cell: (r) => <span className="text-gray-700 text-xs">{r.movement_tanggal ? formatDate(r.movement_tanggal) : '-'}</span> },
                { key: 'movement_type', header: 'Tipe', className: 'w-[150px]', cell: (r) => {
                  const t = r.movement_type || ''
                  const masuk = Number(r.movement_qty_change ?? 0) >= 0
                  return <span className={cn('text-xs font-medium', masuk ? 'text-emerald-600' : 'text-red-500')}>{t}</span>
                } },
                { key: 'movement_no', header: 'No. Dokumen', className: 'w-[160px]', cell: (r) => <span className="font-mono text-xs text-gray-700">{r.movement_no || '-'}</span> },
                { key: 'movement_qty_before', header: 'Qty Awal', className: 'w-[90px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-500">{fmtNum(r.movement_qty_before)}</span> },
                { key: 'movement_qty_change', header: 'Perubahan', className: 'w-[100px] text-right', align: 'right', cell: (r) => {
                  const v = Number(r.movement_qty_change ?? 0)
                  return <span className={cn('tabular-nums font-medium', v >= 0 ? 'text-emerald-600' : 'text-red-500')}>{v >= 0 ? '+' : ''}{fmtNum(r.movement_qty_change)}</span>
                } },
                { key: 'movement_qty_after', header: 'Qty Akhir', className: 'w-[90px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-medium text-gray-800">{fmtNum(r.movement_qty_after)}</span> },
                { key: 'movement_harga', header: 'Harga/Unit', className: 'w-[120px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.movement_harga)}</span> },
                { key: 'movement_gudang', header: 'Gudang', className: 'w-[90px]', cell: (r) => <span className="text-gray-500 text-xs">{r.movement_gudang || '-'}</span> },
                { key: 'movement_keterangan', header: 'Keterangan', cell: (r) => <span className="text-gray-500 text-xs">{r.movement_keterangan || '-'}</span> },
              ]}
            />
          </div>
        </div>
      </Modal>
    </div>
  )
}
