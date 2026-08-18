import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, RefreshCw, Layers, Warehouse, Search, ListOrdered, Loader2 } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'
import { PageHeader } from '@/components/ui/page-layout'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'

// ─── InventoryDetailPage ("Inventory 360") ─────────────────────────────────
// Versi HALAMAN (bukan modal) dari Inventory360Modal — dipicu dari modul
// manapun (Receipt List, Movement, Transfer, dll.) via navigate ke
// /inventory/detail?produk_id=X&kode=...&nama=...&cabang=Y
//
// 3 tab: Inventory Transaction (histori mentah, gaya AX), Kartu Average Cost
// (running perpetual moving-average ledger) & On-Hand (stok per gudang).
// Cabang di-scope dari query param (konteks pemanggil), bukan dipilih di
// halaman ini.
//
// Reusable: modul manapun cukup navigate() ke rute ini dengan 4 query param,
// tidak perlu prop drilling atau import modal — konsisten dgn pola
// VendorTransactionsPage (breadcrumb + tombol Kembali via navigate(-1), tanpa
// reload halaman asal krn browser history mengembalikan URL yang sama).

interface LedgerRow {
  avl_id:            string
  avl_kode_transaksi:string | null
  avl_source_type:   string | null
  avl_tanggal:       string
  avl_jenis:         'Item' | 'Racikan'
  avl_tipe:          'IN' | 'OUT'
  avl_qty_in:        number | string
  avl_price_satuan:  number | string
  avl_total_price:   number | string
  avl_qty_out:       number | string
  avl_saldo_qty:     number | string
  avl_cogs:          number | string
  avl_saldo_nilai:   number | string
  avl_avg_cost:      number | string
  avl_status:        'Active' | 'Reversed' | 'Closed'
  avl_dateupdated:   string | null
}
interface StokRow {
  stok_id:          string
  produk_kode:      string
  produk_nama:      string
  stok_gudang:      string
  gudang_nama:      string | null
  satuan_nama:      string | null
  stok_jumlah:      number | string | null
  stok_date_update: string | null
}
interface TrxRow {
  movement_id: string
  tanggal:     string
  reference:   string
  number:      string
  voucher_no:  string | null
  produk_kode: string
  produk_nama: string
  receipt:     number | null
  issue:       number | null
  qty:         number
  unit:        string | null
  cost_amount: number
  warehouse:   string | null
  lot_id:      string | null
  batch_number:string | null
  exp_date:    string | null
  keterangan:  string | null
}

interface LedgerResponse { success: boolean; message?: string; results: LedgerRow[] }
interface StokResponse   { success: boolean; message?: string; total: number; results: StokRow[] }
interface TrxResponse    { success: boolean; message?: string; total: number; results: Omit<TrxRow, 'movement_id'>[] }

type TabKey = 'transaction' | 'avgcost' | 'onhand'
const PAGE_LIMIT = 15
const TRX_BATCH  = 30
// "Semua periode": rentang tanggal lebar dikirim ke endpoint yang date_from/
// date_to-nya wajib diisi (kontrak dipakai jg oleh InventoryTransactionPage,
// tidak diubah jadi opsional supaya tidak mempengaruhi pemanggil lain).
const TRX_DATE_FROM = '2000-01-01'

function fmtNum(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}
function fmtRp(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return 'Rp ' + n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

export default function InventoryDetailPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const produkId   = searchParams.get('produk_id') ?? ''
  const produkKode = searchParams.get('kode') ?? ''
  const produkNama = searchParams.get('nama') ?? ''
  const cabang     = searchParams.get('cabang') ?? ''

  const [tab, setTab] = useState<TabKey>('transaction')

  // Tab Inventory Transaction — infinite scroll mundur (gaya AX)
  const [trx, setTrx]               = useState<TrxRow[]>([])
  const [trxTotal, setTrxTotal]     = useState(0)
  const [trxLoading, setTrxLoading] = useState(false)
  const [trxLoadingMore, setTrxLoadingMore] = useState(false)
  const [trxError, setTrxError]     = useState<string | null>(null)
  const [trxLoaded, setTrxLoaded]   = useState(false)
  const [trxSearch, setTrxSearch]   = useState('')
  const trxScrollRef  = useRef<HTMLDivElement>(null)
  const trxPendingScrollToBottom = useRef(false)

  // Tab Avg Cost
  const [ledger, setLedger] = useState<LedgerRow[]>([])
  const [ledgerLoading, setLedgerLoading] = useState(false)
  const [ledgerError, setLedgerError] = useState<string | null>(null)
  const [ledgerLoaded, setLedgerLoaded] = useState(false)
  const [ledgerSearch, setLedgerSearch] = useState('')
  const [ledgerPage, setLedgerPage] = useState(1)

  // Tab On-Hand
  const [stok, setStok] = useState<StokRow[]>([])
  const [stokLoading, setStokLoading] = useState(false)
  const [stokError, setStokError] = useState<string | null>(null)
  const [stokLoaded, setStokLoaded] = useState(false)
  const [stokSearch, setStokSearch] = useState('')
  const [stokPage, setStokPage] = useState(1)

  // Load awal: ambil TRX_BATCH baris TERBARU (order=desc), reverse ke ASC utk
  // ditampilkan, lalu auto-scroll ke bawah lewat effect terpisah (trxPendingScrollToBottom).
  const loadTrxInitial = useCallback(async () => {
    if (!cabang || !produkId) return
    setTrxLoading(true); setTrxError(null)
    try {
      const today = new Date().toISOString().slice(0, 10)
      const r = await apiFetch<TrxResponse>(API.inventoryTransactionList, {
        method: 'POST',
        body: toFormBody({
          date_from: TRX_DATE_FROM, date_to: today, cabang, produk_id: produkId,
          start: '0', limit: String(TRX_BATCH), order: 'desc',
        }),
      })
      if (!r.success) { setTrxError(r.message || 'Gagal memuat inventory transaction.'); setTrx([]); setTrxTotal(0) }
      else {
        const rows = (r.results ?? []).map((row, i) => ({ ...row, movement_id: `${row.number}_${row.warehouse}_${i}` }))
        setTrx([...rows].reverse()) // desc -> asc utk tampilan
        setTrxTotal(r.total ?? 0)
        trxPendingScrollToBottom.current = true
      }
    } catch (e) {
      setTrxError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server'); setTrx([]); setTrxTotal(0)
    } finally { setTrxLoading(false); setTrxLoaded(true) }
  }, [cabang, produkId])

  // Lazy-load mundur (scroll ke atas): ambil batch TRX_BATCH baris berikutnya
  // yang lebih lama dari yang sudah dimuat (offset = jumlah baris saat ini),
  // prepend ke depan array, dan jaga posisi scroll (supaya viewport tidak
  // "melompat" saat baris baru disisipkan di atas).
  const loadTrxMore = useCallback(async () => {
    if (!cabang || !produkId || trxLoadingMore || trx.length >= trxTotal) return
    setTrxLoadingMore(true)
    const container = trxScrollRef.current
    const prevScrollHeight = container?.scrollHeight ?? 0
    try {
      const today = new Date().toISOString().slice(0, 10)
      const r = await apiFetch<TrxResponse>(API.inventoryTransactionList, {
        method: 'POST',
        body: toFormBody({
          date_from: TRX_DATE_FROM, date_to: today, cabang, produk_id: produkId,
          start: String(trx.length), limit: String(TRX_BATCH), order: 'desc',
        }),
      })
      if (r.success && r.results?.length) {
        const rows = r.results.map((row, i) => ({ ...row, movement_id: `${row.number}_${row.warehouse}_${trx.length + i}` }))
        setTrx(prev => [...[...rows].reverse(), ...prev])
        // Jaga posisi scroll: setelah DOM update, kompensasi selisih tinggi konten baru.
        requestAnimationFrame(() => {
          if (container) container.scrollTop += container.scrollHeight - prevScrollHeight
        })
      }
    } catch { /* silent — lazy-load mundur, gagal cukup dibiarkan (bisa dicoba lagi via scroll) */ }
    finally { setTrxLoadingMore(false) }
  }, [cabang, produkId, trx.length, trxTotal, trxLoadingMore])

  function handleTrxScroll() {
    const el = trxScrollRef.current
    if (!el) return
    if (el.scrollTop < 80) loadTrxMore()
  }

  const loadLedger = useCallback(async () => {
    if (!cabang || !produkId) return
    setLedgerLoading(true); setLedgerError(null)
    try {
      const r = await apiFetch<LedgerResponse>(API.inventoryAvgCostLedger, {
        method: 'POST', body: toFormBody({ cabang, produk_id: produkId, limit: '2000' }),
      })
      if (!r.success) { setLedgerError(r.message || 'Gagal memuat kartu average cost.'); setLedger([]) }
      else setLedger(r.results ?? [])
    } catch (e) {
      setLedgerError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server'); setLedger([])
    } finally { setLedgerLoading(false); setLedgerLoaded(true) }
  }, [cabang, produkId])

  const loadStok = useCallback(async () => {
    if (!cabang || !produkId) return
    setStokLoading(true); setStokError(null)
    try {
      const r = await apiFetch<StokResponse>(API.stokList, {
        method: 'POST', body: toFormBody({ cabang, produk_id: produkId, start: '0', limit: '500' }),
      })
      if (!r.success) { setStokError(r.message || 'Gagal memuat on-hand.'); setStok([]) }
      else setStok(r.results ?? [])
    } catch (e) {
      setStokError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server'); setStok([])
    } finally { setStokLoading(false); setStokLoaded(true) }
  }, [cabang, produkId])

  // Reset & muat ulang saat produk/cabang (query param) berganti. Default tab
  // = Inventory Transaction.
  useEffect(() => {
    setTab('transaction')
    setTrxLoaded(false); setLedgerLoaded(false); setStokLoaded(false)
    setTrx([]); setTrxTotal(0); setTrxError(null); setTrxSearch('')
    setLedger([]); setStok([])
    setLedgerSearch(''); setStokSearch('')
    setLedgerPage(1); setStokPage(1)
  }, [produkId, cabang])

  // Lazy-load per tab: fetch hanya saat tab aktif & belum pernah dimuat.
  useEffect(() => {
    if (tab === 'transaction' && !trxLoaded) loadTrxInitial()
    if (tab === 'avgcost' && !ledgerLoaded) loadLedger()
    if (tab === 'onhand'  && !stokLoaded)  loadStok()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, trxLoaded, ledgerLoaded, stokLoaded])

  // Auto-scroll ke bawah setelah load awal (baris terbaru) selesai di-render.
  useEffect(() => {
    if (!trxPendingScrollToBottom.current) return
    if (trxLoading) return
    trxPendingScrollToBottom.current = false
    const el = trxScrollRef.current
    if (el) requestAnimationFrame(() => { el.scrollTop = el.scrollHeight })
  }, [trxLoading, trx])

  // Reset ke halaman 1 tiap kali search berubah.
  useEffect(() => { setLedgerPage(1) }, [ledgerSearch])
  useEffect(() => { setStokPage(1) }, [stokSearch])

  // ── Filter (search) + paginate client-side ──
  // Tab Transaction: search FILTER TAMPILAN saja (tidak mempengaruhi lazy-load
  // mundur/scroll-to-bottom, yang tetap bekerja di atas `trx` penuh).
  const trxFiltered = useMemo(() => {
    const q = trxSearch.trim().toLowerCase()
    if (!q) return trx
    return trx.filter(r =>
      (r.number ?? '').toLowerCase().includes(q)
      || (r.voucher_no ?? '').toLowerCase().includes(q)
      || (r.reference ?? '').toLowerCase().includes(q)
      || (r.warehouse ?? '').toLowerCase().includes(q)
      || (r.lot_id ?? '').toLowerCase().includes(q)
      || (r.batch_number ?? '').toLowerCase().includes(q)
      || (r.keterangan ?? '').toLowerCase().includes(q))
  }, [trx, trxSearch])

  const ledgerFiltered = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase()
    if (!q) return ledger
    return ledger.filter(r =>
      (r.avl_kode_transaksi ?? '').toLowerCase().includes(q)
      || (r.avl_source_type ?? '').toLowerCase().includes(q)
      || (r.avl_tipe ?? '').toLowerCase().includes(q)
      || (r.avl_jenis ?? '').toLowerCase().includes(q)
      || (r.avl_tanggal ?? '').toLowerCase().includes(q))
  }, [ledger, ledgerSearch])
  const ledgerPaged = useMemo(
    () => ledgerFiltered.slice((ledgerPage - 1) * PAGE_LIMIT, ledgerPage * PAGE_LIMIT),
    [ledgerFiltered, ledgerPage])

  const stokFiltered = useMemo(() => {
    const q = stokSearch.trim().toLowerCase()
    if (!q) return stok
    return stok.filter(r =>
      (r.produk_kode ?? '').toLowerCase().includes(q)
      || (r.produk_nama ?? '').toLowerCase().includes(q)
      || (r.gudang_nama ?? '').toLowerCase().includes(q)
      || (r.stok_gudang ?? '').toLowerCase().includes(q))
  }, [stok, stokSearch])
  const stokPaged = useMemo(
    () => stokFiltered.slice((stokPage - 1) * PAGE_LIMIT, stokPage * PAGE_LIMIT),
    [stokFiltered, stokPage])

  const totalOnHand = stok.reduce((s, r) => s + Number(r.stok_jumlah ?? 0), 0)
  const saldoTerkini = ledger.length ? ledger[ledger.length - 1] : null

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Inventory 360' }]}
        title={
          <span className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate(-1)}
              title="Kembali"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 hover:text-gray-700 transition-colors flex-shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span>Inventory 360</span>
          </span>
        }
        right={
          <span className="text-[13px] text-gray-900 font-medium">
            {[produkKode, produkNama].filter(Boolean).join(' — ') || '-'}
          </span>
        }
      />

      {/* Tabs */}
      <div className="flex items-center gap-5 border-b border-gray-200 flex-shrink-0 mb-3">
        {([
          { key: 'transaction', label: 'Inventory Transaction', icon: <ListOrdered className="w-3.5 h-3.5" /> },
          { key: 'avgcost', label: 'Kartu Average Cost', icon: <Layers className="w-3.5 h-3.5" /> },
          { key: 'onhand',  label: 'On-Hand',            icon: <Warehouse className="w-3.5 h-3.5" /> },
        ] as const).map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={cn('pb-2 flex items-center gap-1.5 text-[13px] font-medium border-b-2 transition-colors',
              tab === t.key ? 'border-brand-600 text-brand-600' : 'border-transparent text-gray-500 hover:text-gray-700')}>
            {t.icon}{t.label}
          </button>
        ))}
        <div className="flex-1" />
        <span className="text-[11px] text-gray-400 pb-2">Cabang: <span className="font-medium text-gray-600">{cabang || '-'}</span></span>
        <button type="button" onClick={() => { if (tab === 'transaction') loadTrxInitial(); else if (tab === 'avgcost') loadLedger(); else loadStok() }}
          className="pb-2 text-gray-400 hover:text-brand-600" title="Muat ulang">
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* ── Tab: Inventory Transaction — satu tabel scroll, ASC by tanggal, ──
            mulai dari terbaru (auto-scroll bawah), lazy-load mundur di scroll atas. */}
      {tab === 'transaction' && (
        <div className="flex-1 min-h-0 flex flex-col min-w-0">
          <div className="flex items-center gap-3 mb-2 flex-wrap flex-shrink-0">
            <div className="relative w-[280px]">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
              <input value={trxSearch} onChange={e => setTrxSearch(e.target.value)}
                placeholder="Cari number / reference / warehouse / lot / batch..."
                className="h-8 w-full pl-8 pr-3 text-[13px] border border-gray-300 rounded-md outline-none focus:border-brand-400" />
            </div>
            <span className="text-[11px] text-gray-400">
              Semua periode
              {trxTotal > 0 && <span className="ml-2 text-gray-500">· {trx.length} / {trxTotal} baris dimuat</span>}
            </span>
          </div>
          <div
            ref={trxScrollRef}
            onScroll={handleTrxScroll}
            className="flex-1 min-h-0 overflow-y-auto scrollbar-thin border border-gray-200 rounded-lg bg-white"
          >
            {trxLoadingMore && (
              <div className="sticky top-0 z-10 flex items-center justify-center gap-1.5 py-1.5 text-[11px] text-gray-400 bg-white/90 border-b border-gray-100">
                <Loader2 className="w-3 h-3 animate-spin" /> Memuat transaksi lebih lama...
              </div>
            )}
            {trxLoading && trx.length === 0 ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat...</div>
            ) : trxError ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-red-500">{trxError}</div>
            ) : trxFiltered.length === 0 ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">
                {trxSearch ? 'Tidak ada baris yang cocok dengan pencarian.' : 'Belum ada transaksi inventory untuk produk ini di cabang ini.'}
              </div>
            ) : (
              <table className="w-full border-collapse" style={{ fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
                <thead className="sticky top-0 z-[1]">
                  <tr className="bg-white border-b border-gray-200">
                    <th className="text-left px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Financial Date</th>
                    <th className="text-left px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Reference</th>
                    <th className="text-left px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Number</th>
                    <th className="text-left px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Financial Voucher</th>
                    <th className="text-right px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Receipt</th>
                    <th className="text-right px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Issue</th>
                    <th className="text-right px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Quantity</th>
                    <th className="text-left px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Unit</th>
                    <th className="text-right px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Cost Amount</th>
                    <th className="text-left px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Warehouse</th>
                    <th className="text-left px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Lot ID</th>
                    <th className="text-left px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Batch</th>
                    <th className="text-left px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Exp</th>
                    <th className="text-left px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white">Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  {trxFiltered.map(r => (
                    <tr key={r.movement_id} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50">
                      <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{formatDate(r.tanggal)}</td>
                      <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{r.reference}</td>
                      <td className="px-3 py-2 font-mono text-gray-700 whitespace-nowrap">{r.number}</td>
                      <td className="px-3 py-2 font-mono text-gray-600 whitespace-nowrap">{r.voucher_no || '-'}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-emerald-600 whitespace-nowrap">{r.receipt != null ? fmtNum(r.receipt) : '-'}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-red-500 whitespace-nowrap">{r.issue != null ? fmtNum(r.issue) : '-'}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-700 whitespace-nowrap">{fmtNum(r.qty)}</td>
                      <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{r.unit || '-'}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium text-gray-900 whitespace-nowrap">{fmtNum(r.cost_amount)}</td>
                      <td className="px-3 py-2 font-mono text-gray-600 whitespace-nowrap">{r.warehouse || '-'}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-gray-500 whitespace-nowrap">{r.lot_id || '-'}</td>
                      <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{r.batch_number || '-'}</td>
                      <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{r.exp_date ? formatDate(r.exp_date) : '-'}</td>
                      <td className="px-3 py-2 text-gray-500 max-w-[220px] truncate" title={r.keterangan || undefined}>{r.keterangan || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ── Tab: Kartu Average Cost ── */}
      {tab === 'avgcost' && (
        <div className="flex-1 min-h-0 flex flex-col min-w-0">
          <div className="flex items-center gap-3 mb-2 flex-wrap flex-shrink-0">
            <div className="relative w-[280px]">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
              <input value={ledgerSearch} onChange={e => setLedgerSearch(e.target.value)}
                placeholder="Cari no transaksi / sumber / tipe..."
                className="h-8 w-full pl-8 pr-3 text-[13px] border border-gray-300 rounded-md outline-none focus:border-brand-400" />
            </div>
            {saldoTerkini && (
              <div className="flex items-center gap-5 px-3 py-1.5 rounded-lg bg-gray-50 border border-gray-200 text-[12px]">
                <span className="text-gray-500">Saldo Qty: <span className="font-semibold text-gray-800 tabular-nums">{fmtNum(saldoTerkini.avl_saldo_qty)}</span></span>
                <span className="text-gray-500">Saldo Nilai: <span className="font-semibold text-gray-800 tabular-nums">{fmtRp(saldoTerkini.avl_saldo_nilai)}</span></span>
                <span className="text-gray-500">Avg Cost Terkini: <span className="font-semibold text-gray-900 tabular-nums">{fmtRp(saldoTerkini.avl_avg_cost)}</span></span>
              </div>
            )}
          </div>
          <div className="flex-1 min-h-0 flex flex-col min-w-0">
            <DataTable<LedgerRow>
              className="border border-gray-200 rounded-lg"
              rowHeight={TABLE_ROW_HEIGHT}
              fontSize={TABLE_FONT_SIZE}
              loading={ledgerLoading}
              error={ledgerError}
              data={ledgerPaged}
              rowKey={(r) => r.avl_id}
              emptyMessage={ledgerSearch ? 'Tidak ada baris yang cocok dengan pencarian.' : 'Belum ada pergerakan average cost untuk produk ini di cabang ini.'}
              rowClassName={(r) => r.avl_status === 'Reversed' ? 'opacity-50 line-through' : undefined}
              columns={[
                { key: 'avl_kode_transaksi', header: 'No Transaksi', className: 'w-[130px]', cell: (r) => <span className="font-mono text-brand-600">{r.avl_kode_transaksi || '-'}</span> },
                { key: 'avl_tanggal', header: 'Tanggal', className: 'w-[90px]', cell: (r) => <span className="text-gray-600">{formatDate(r.avl_tanggal)}</span> },
                { key: 'avl_source_type', header: 'Sumber', className: 'w-[110px]', cell: (r) => <span className="text-gray-600">{r.avl_source_type || '-'}</span> },
                { key: 'avl_tipe', header: 'Tipe', className: 'w-[60px]', align: 'center', cell: (r) => <span className={cn('font-semibold', r.avl_tipe === 'IN' ? 'text-emerald-600' : 'text-red-500')}>{r.avl_tipe}</span> },
                { key: 'avl_qty_in', header: 'Qty In', className: 'w-[80px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-emerald-600">{fmtNum(r.avl_qty_in)}</span> },
                { key: 'avl_price_satuan', header: 'Price Satuan', className: 'w-[100px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.avl_price_satuan)}</span> },
                { key: 'avl_total_price', header: 'Total Price', className: 'w-[115px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.avl_total_price)}</span> },
                { key: 'avl_qty_out', header: 'Qty Out', className: 'w-[80px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-red-500">{fmtNum(r.avl_qty_out)}</span> },
                { key: 'avl_saldo_qty', header: 'Saldo Qty', className: 'w-[90px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-medium text-gray-800">{fmtNum(r.avl_saldo_qty)}</span> },
                { key: 'avl_cogs', header: 'COGS', className: 'w-[115px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-amber-600">{fmtNum(r.avl_cogs)}</span> },
                { key: 'avl_saldo_nilai', header: 'Saldo Nilai', className: 'w-[130px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-medium text-gray-800">{fmtRp(r.avl_saldo_nilai)}</span> },
                { key: 'avl_avg_cost', header: 'Avg Cost', className: 'w-[115px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-semibold text-gray-900">{fmtRp(r.avl_avg_cost)}</span> },
                { key: 'avl_dateupdated', header: 'Update Terakhir', className: 'w-[145px]', cell: (r) => <span className="text-gray-500 whitespace-nowrap">{r.avl_dateupdated ? formatDateTime(r.avl_dateupdated) : '-'}</span> },
              ]}
            />
            {ledgerFiltered.length > PAGE_LIMIT && (
              <Pagination page={ledgerPage} total={ledgerFiltered.length} limit={PAGE_LIMIT} loading={ledgerLoading} onPageChange={setLedgerPage} />
            )}
          </div>
        </div>
      )}

      {/* ── Tab: On-Hand ── */}
      {tab === 'onhand' && (
        <div className="flex-1 min-h-0 flex flex-col min-w-0">
          <div className="flex items-center gap-3 mb-2 flex-shrink-0">
            <div className="relative w-[280px]">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
              <input value={stokSearch} onChange={e => setStokSearch(e.target.value)}
                placeholder="Cari kode / nama produk / gudang..."
                className="h-8 w-full pl-8 pr-3 text-[13px] border border-gray-300 rounded-md outline-none focus:border-brand-400" />
            </div>
          </div>
          <div className="flex-1 min-h-0 flex flex-col min-w-0">
            <DataTable<StokRow>
              className="border border-gray-200 rounded-lg"
              rowHeight={TABLE_ROW_HEIGHT}
              fontSize={TABLE_FONT_SIZE}
              loading={stokLoading}
              error={stokError}
              data={stokPaged}
              rowKey={(r) => r.stok_id}
              emptyMessage={stokSearch ? 'Tidak ada baris yang cocok dengan pencarian.' : 'Tidak ada stok on-hand untuk produk ini di cabang ini.'}
              columns={[
                { key: 'produk_kode', header: 'Kode Produk', className: 'w-[130px]', cell: (r) => <span className="text-brand-600 font-medium">{r.produk_kode || '-'}</span> },
                { key: 'produk_nama', header: 'Nama Produk', cell: (r) => <span className="font-medium text-gray-800">{r.produk_nama || '-'}</span> },
                { key: 'stok_gudang', header: 'Gudang', className: 'w-[180px]', cell: (r) => <span className="text-gray-700">{r.gudang_nama || r.stok_gudang || '-'}</span> },
                { key: 'stok_jumlah', header: 'Qty', className: 'w-[100px] text-right', align: 'right', cell: (r) => <span className={cn('font-medium tabular-nums', parseFloat(String(r.stok_jumlah ?? 0)) <= 0 && 'text-red-500')}>{fmtNum(r.stok_jumlah)}</span> },
                { key: 'satuan_nama', header: 'Satuan', className: 'w-[90px]', cell: (r) => <span className="text-gray-600">{r.satuan_nama || '-'}</span> },
                { key: 'stok_date_update', header: 'Update Terakhir', className: 'w-[150px]', cell: (r) => <span className="text-gray-400 text-xs">{r.stok_date_update ? formatDateTime(r.stok_date_update) : '-'}</span> },
              ]}
            />
            {stokFiltered.length > PAGE_LIMIT && (
              <Pagination page={stokPage} total={stokFiltered.length} limit={PAGE_LIMIT} loading={stokLoading} onPageChange={setStokPage} />
            )}
          </div>
          {stok.length > 0 && (
            <div className="flex items-center justify-end gap-6 px-3 py-2 mt-2 border border-gray-200 rounded-lg bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
              <span>Gudang: <span className="font-medium text-gray-800">{stokFiltered.length}</span></span>
              <span>Total On-Hand: <span className="font-semibold text-gray-900 tabular-nums">{fmtNum(totalOnHand)}</span></span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
