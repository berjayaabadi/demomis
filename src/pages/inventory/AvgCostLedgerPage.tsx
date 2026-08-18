import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Search, RefreshCw, Printer, Download, ChevronDown, X, History, FileDown } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, type DataTableColumn } from '@/components/ui/data-table'
import { PageHeader, Toolbar, ToolbarDivider, ToolbarGhostButton, ToolbarMenu, ToolbarMenuItem } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { DatePicker } from '@/components/ui/date-picker'
import { SmallSelect } from '@/components/ui/small-select'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'

// ── Types ────────────────────────────────────────────────────────────────────

interface ProdukOption { value: string; produk_kode: string; label: string }

interface LedgerRow {
  avl_id:            string
  avl_produk_kode:   string
  produk_nama:       string | null
  avl_jenis:         'Item' | 'Racikan'
  avl_cabang:        string
  avl_kode_transaksi:string | null
  avl_source_type:   string | null
  avl_tanggal:       string
  avl_tipe:          'IN' | 'OUT'
  avl_qty_in:        number | string
  avl_price_satuan:  number | string
  avl_total_price:   number | string
  avl_qty_out:       number | string
  avl_saldo_qty:     number | string
  avl_cogs:          number | string
  avl_saldo_nilai:   number | string
  avl_avg_cost:      number | string
  avl_status:        'Active' | 'Reversed'
  avl_datecreated:   string | null
  avl_dateupdated:   string | null
}

interface LedgerLogRow {
  avll_id:               string
  avll_avl_id:            string
  avll_action:            'INSERT' | 'RECOMPUTE' | 'REVERSE' | string
  avll_trigger_ref:       string | null
  avll_saldo_qty_old:     number | string | null
  avll_saldo_qty_new:     number | string | null
  avll_saldo_nilai_old:   number | string | null
  avll_saldo_nilai_new:   number | string | null
  avll_avg_cost_old:      number | string | null
  avll_avg_cost_new:      number | string | null
  avll_cogs_old:          number | string | null
  avll_cogs_new:          number | string | null
  avll_datecreated:       string | null
  avll_createdby:         string | null
  avl_tanggal:            string | null
  avl_kode_transaksi:     string | null
}

interface ApiResponse { success: boolean; message?: string; total: number; results: LedgerRow[] }

function fmtNum(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n) || n === 0) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 4 })
}
function fmtRp(v: number | string | null | undefined): string {
  if (v == null || v === '') return '0,00'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '0,00'
  return n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function defaultDateRange(): { from: string; to: string } {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` }
}

const JENIS_OPTS = [
  { value: '', label: 'Semua Jenis' },
  { value: 'Item', label: 'Item' },
  { value: 'Racikan', label: 'Racikan' },
]
const STATUS_OPTS = [
  { value: '', label: 'Semua Status' },
  { value: 'Active', label: 'Active' },
  { value: 'Reversed', label: 'Reversed' },
]

export default function AvgCostLedgerPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const initRange = defaultDateRange()
  const [dateFrom, setDateFrom] = useState(initRange.from)
  const [dateTo, setDateTo]     = useState(initRange.to)
  const [jenis, setJenis]       = useState('')
  const [status, setStatus]     = useState('')

  // Filter produk (WAJIB — data tidak muncul sebelum produk dipilih)
  const [produkSelected, setProdukSelected] = useState<ProdukOption | null>(null)
  const [produkQuery, setProdukQuery]       = useState('')
  const [produkOptions, setProdukOptions]   = useState<ProdukOption[]>([])
  const [produkLoading, setProdukLoading]   = useState(false)
  const [produkOpen, setProdukOpen]         = useState(false)
  const [produkPos, setProdukPos]           = useState({ top: 0, left: 0, width: 280 })
  const produkBtnRef    = useRef<HTMLButtonElement>(null)
  const produkPortalRef = useRef<HTMLDivElement>(null)
  const produkTimer     = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const [data, setData]       = useState<LedgerRow[]>([])
  const [total, setTotal]     = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [searched, setSearched] = useState(false)

  // Riwayat perubahan (inventory_avg_ledger_log) — GLOBAL utk produk+cabang+periode
  // yang sedang difilter (bukan per baris lagi). Dimuat otomatis setelah Cari sukses.
  const [histOpen, setHistOpen]       = useState(false)
  const [histData, setHistData]       = useState<LedgerLogRow[]>([])
  const [histLoading, setHistLoading] = useState(false)
  const [histReady, setHistReady]     = useState(false) // true setelah search sukses -> tombol Log aktif
  const [histSearch, setHistSearch]   = useState('')

  // ── Produk async search ─────────────────────────────────────────────────────
  function searchProduk(q: string) {
    if (produkTimer.current) clearTimeout(produkTimer.current)
    produkTimer.current = setTimeout(() => {
      setProdukLoading(true)
      apiFetch<{ success: boolean; results: ProdukOption[] }>(API.stokProdukSearch, {
        method: 'POST', body: toFormBody({ query: q, limit: '30' }),
      })
        .then((r) => setProdukOptions(r.results ?? []))
        .catch(() => {})
        .finally(() => setProdukLoading(false))
    }, 250)
  }

  useEffect(() => {
    if (!produkOpen) return
    function handler(e: MouseEvent) {
      const inBtn = produkBtnRef.current?.contains(e.target as Node)
      const inPortal = produkPortalRef.current?.contains(e.target as Node)
      if (!inBtn && !inPortal) setProdukOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [produkOpen])

  // Riwayat perubahan (inventory_avg_ledger_log) — GLOBAL utk produk+cabang+periode
  // yang sedang difilter. Dipanggil otomatis setiap kali Cari sukses.
  const loadHistory = useCallback(async (prod: ProdukOption) => {
    setHistLoading(true); setHistReady(false); setHistSearch('')
    try {
      const body: Record<string, string> = {
        cabang: selectedCabang, produk_id: prod.value,
        date_from: dateFrom, date_to: dateTo,
      }
      const r = await apiFetch<{ success: boolean; results: LedgerLogRow[] }>(
        API.inventoryAvgCostLedgerLog, { method: 'POST', body: toFormBody(body) }
      )
      if (r.success) { setHistData(r.results ?? []); setHistReady(true) }
    } catch { /* ignore */ }
    finally { setHistLoading(false) }
  }, [selectedCabang, dateFrom, dateTo])

  const runSearch = useCallback(async (prod: ProdukOption | null = produkSelected) => {
    if (!selectedCabang) { setError('Cabang wajib dipilih.'); return }
    if (!prod)           { setError('Pilih produk terlebih dahulu.'); return }
    if (!dateFrom || !dateTo) { setError('Tanggal dari & sampai wajib diisi.'); return }
    if (dateFrom > dateTo) { setError('Tanggal dari tidak boleh melewati tanggal sampai.'); return }

    setLoading(true); setError(null); setSearched(true); setHistReady(false)
    try {
      const body: Record<string, string> = {
        date_from: dateFrom, date_to: dateTo, cabang: selectedCabang,
        produk_id: prod.value, limit: '2000',
      }
      if (jenis)  body.jenis  = jenis
      if (status) body.status = status
      const r = await apiFetch<ApiResponse>(API.inventoryAvgCostLedger, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError(r.message || 'Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0); loadHistory(prod) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setData([]); setTotal(0)
    } finally { setLoading(false) }
  }, [dateFrom, dateTo, selectedCabang, jenis, status, produkSelected, loadHistory])

  useEffect(() => {
    // Cabang berganti → data lama tidak relevan, reset.
    setData([]); setSearched(false); setProdukSelected(null); setHistReady(false); setHistData([])
  }, [selectedCabang])

  function handleReset() {
    const r = defaultDateRange()
    setDateFrom(r.from); setDateTo(r.to)
    setJenis(''); setStatus(''); setProdukSelected(null)
    setData([]); setError(null); setSearched(false)
    setHistReady(false); setHistData([])
  }

  // Export CSV (dibuka Excel apa adanya) — HANYA baris yang sedang tampil di
  // tabel (hasil filter aktif: produk, periode, jenis, status), bukan semua data.
  function handleExportExcel() {
    if (data.length === 0) return
    const headers = [
      'No Transaksi', 'Tanggal', 'Jenis', 'Tipe', 'Qty In', 'Price Satuan',
      'Total Price', 'Qty Out', 'Saldo Qty', 'COGS', 'Saldo Nilai', 'Avg Cost',
      'Status', 'Update Terakhir',
    ]
    const escapeCsv = (v: string) => `"${v.replace(/"/g, '""')}"`
    const numOrEmpty = (v: number | string | null | undefined) => {
      if (v == null || v === '') return ''
      const n = typeof v === 'number' ? v : parseFloat(v)
      return isNaN(n) ? '' : String(n)
    }
    const rows = data.map((r) => [
      r.avl_kode_transaksi ?? '',
      formatDate(r.avl_tanggal),
      r.avl_jenis,
      r.avl_tipe,
      numOrEmpty(r.avl_qty_in),
      numOrEmpty(r.avl_price_satuan),
      numOrEmpty(r.avl_total_price),
      numOrEmpty(r.avl_qty_out),
      numOrEmpty(r.avl_saldo_qty),
      numOrEmpty(r.avl_cogs),
      numOrEmpty(r.avl_saldo_nilai),
      numOrEmpty(r.avl_avg_cost),
      r.avl_status,
      r.avl_dateupdated ? formatDateTime(r.avl_dateupdated) : '',
    ])
    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => escapeCsv(String(cell))).join(','))
      .join('\r\n')
    // BOM UTF-8 supaya Excel baca dengan benar (termasuk karakter non-ASCII).
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const produkKode = produkSelected?.produk_kode ?? 'produk'
    a.href = url
    a.download = `kartu-avg-cost_${produkKode}_${dateFrom}_${dateTo}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const filteredHistData = useMemo(() => {
    const q = histSearch.trim().toLowerCase()
    if (!q) return histData
    return histData.filter((h) =>
      (h.avl_kode_transaksi ?? '').toLowerCase().includes(q) ||
      (h.avll_trigger_ref ?? '').toLowerCase().includes(q) ||
      (h.avll_action ?? '').toLowerCase().includes(q) ||
      (h.avll_createdby ?? '').toLowerCase().includes(q)
    )
  }, [histData, histSearch])

  const histLogColumns: DataTableColumn<LedgerLogRow>[] = [
    { key: 'avl_tanggal', header: 'Tanggal', className: 'w-[100px]', cell: (h) => <span className="text-gray-600">{h.avl_tanggal ? formatDate(h.avl_tanggal) : '-'}</span> },
    { key: 'avl_kode_transaksi', header: 'No Transaksi', className: 'w-[120px]', cell: (h) => <span className="font-mono text-brand-600">{h.avl_kode_transaksi || '-'}</span> },
    { key: 'avll_action', header: 'Aksi', className: 'w-[95px]', cell: (h) => (
      <span className={cn('font-medium',
        h.avll_action === 'REVERSE' ? 'text-red-500' : h.avll_action === 'RECOMPUTE' ? 'text-amber-600' : 'text-emerald-600')}>
        {h.avll_action}
      </span>
    ) },
    { key: 'avll_saldo_qty_new', header: 'Saldo Qty (Lama → Baru)', className: 'w-[150px] text-right', align: 'right', cell: (h) => (
      <span className="tabular-nums text-gray-600">
        {fmtNum(h.avll_saldo_qty_old)} → <span className="font-medium text-gray-900">{fmtNum(h.avll_saldo_qty_new)}</span>
      </span>
    ) },
    { key: 'avll_saldo_nilai_new', header: 'Saldo Nilai (Lama → Baru)', className: 'w-[180px] text-right', align: 'right', cell: (h) => (
      <span className="tabular-nums text-gray-600">
        {fmtRp(h.avll_saldo_nilai_old)} → <span className="font-medium text-gray-900">{fmtRp(h.avll_saldo_nilai_new)}</span>
      </span>
    ) },
    { key: 'avll_avg_cost_new', header: 'Avg Cost (Lama → Baru)', className: 'w-[170px] text-right', align: 'right', cell: (h) => (
      <span className="tabular-nums text-gray-600">
        {fmtRp(h.avll_avg_cost_old)} → <span className="font-medium text-gray-900">{fmtRp(h.avll_avg_cost_new)}</span>
      </span>
    ) },
    { key: 'avll_trigger_ref', header: 'Dipicu Oleh', className: 'w-[130px]', cell: (h) => <span className="font-mono text-gray-600">{h.avll_trigger_ref || '-'}</span> },
    { key: 'avll_createdby', header: 'Oleh', className: 'w-[110px]', cell: (h) => <span className="text-gray-500">{h.avll_createdby || '-'}</span> },
  ]

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Kartu Average Cost' }]}
        title="Kartu Average Cost (Running Average)"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={(kode) => setSelectedCabang(kode)}
          />
        }
      />

      <Toolbar className="border-gray-300">
        <div className="flex items-center gap-1.5" style={{ zoom: '90%' }}>
          <span className="text-[12px] text-gray-500 whitespace-nowrap">Dari</span>
          <div className="w-[150px]">
            <DatePicker value={dateFrom} onChange={setDateFrom} placeholder="dd-mm-yyyy" />
          </div>
          <span className="text-[12px] text-gray-500 whitespace-nowrap">s/d</span>
          <div className="w-[150px]">
            <DatePicker value={dateTo} onChange={setDateTo} placeholder="dd-mm-yyyy" />
          </div>
        </div>
        <ToolbarDivider />

        {/* ── Filter Produk (WAJIB) ── */}
        <div className="relative">
          <button
            ref={produkBtnRef}
            type="button"
            onClick={() => {
              const btn = produkBtnRef.current
              if (btn) {
                let top = 0, left = 0
                let el: HTMLElement | null = btn
                while (el) { top += el.offsetTop; left += el.offsetLeft; el = el.offsetParent as HTMLElement | null }
                setProdukPos({ top: top + btn.offsetHeight + 4, left, width: Math.max(btn.offsetWidth, 300) })
              }
              if (!produkOpen) { setProdukQuery(''); setProdukOpen(true); searchProduk('') }
              else setProdukOpen(false)
            }}
            style={{ zoom: '90%' }}
            className={cn(
              'h-8 w-[260px] px-2.5 border rounded text-[12px] flex items-center justify-between gap-1 bg-white transition-colors',
              produkSelected ? 'border-brand-400 text-gray-800' : 'border-red-300 text-gray-400',
              'hover:border-brand-400'
            )}
          >
            <span className="truncate flex-1 text-left">
              {produkSelected ? produkSelected.label : 'Pilih Produk (wajib)...'}
            </span>
            {produkSelected
              ? <X className="w-3 h-3 text-gray-400 flex-shrink-0" onClick={(e) => { e.stopPropagation(); setProdukSelected(null); setData([]); setSearched(false) }} />
              : <ChevronDown className={cn('w-3 h-3 text-gray-400 flex-shrink-0 transition-transform', produkOpen && 'rotate-180')} />
            }
          </button>
          {produkOpen && createPortal(
            <div
              ref={produkPortalRef}
              style={{ position: 'fixed', top: produkPos.top, left: produkPos.left, width: produkPos.width, zIndex: 99999 }}
              className="bg-white border border-gray-300 rounded shadow-theme-md"
            >
              <div className="p-2 border-b border-gray-100">
                <input
                  autoFocus type="text" value={produkQuery}
                  onChange={(e) => { setProdukQuery(e.target.value); searchProduk(e.target.value) }}
                  placeholder="Cari nama / kode produk..."
                  className="w-full h-7 px-2 text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400"
                />
              </div>
              <div className="max-h-[240px] overflow-y-auto scrollbar-hide">
                {produkLoading && <p className="px-3 py-2 text-[12px] text-gray-400">Memuat...</p>}
                {!produkLoading && produkOptions.length === 0 && <p className="px-3 py-2 text-[12px] text-gray-400">Tidak ada hasil</p>}
                {!produkLoading && produkOptions.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => {
                      setProdukSelected(p); setProdukOpen(false)
                      // Langsung tampilkan data untuk produk yang dipilih.
                      runSearch(p)
                    }}
                    className={cn(
                      'w-full text-left px-3 py-1.5 text-[12px] hover:bg-gray-50 transition-colors',
                      produkSelected?.value === p.value && 'bg-brand-50 text-brand-600'
                    )}
                  >
                    <span className="font-medium">{p.label}</span>
                    <span className="text-gray-400 ml-1.5 text-[11px]">{p.produk_kode}</span>
                  </button>
                ))}
              </div>
            </div>,
            document.body
          )}
        </div>

        <div style={{ zoom: '90%' }} className="w-[140px]">
          <SmallSelect value={jenis} onChange={setJenis} options={JENIS_OPTS} placeholder="Semua Jenis" />
        </div>
        <div style={{ zoom: '90%' }} className="w-[140px]">
          <SmallSelect value={status} onChange={setStatus} options={STATUS_OPTS} placeholder="Semua Status" />
        </div>
        <ToolbarDivider />
        <Button size="sm" icon={<Search className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={() => runSearch()} disabled={loading || !produkSelected} style={{ zoom: '90%' }}>
          {loading ? 'Mencari...' : 'Cari'}
        </Button>
        <Button variant="outline" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={handleReset} style={{ zoom: '90%' }}>
          Reset
        </Button>
        {searched && data.length > 0 && (
          <div style={{ zoom: '90%' }}>
            <ToolbarMenu
              label="Export / Cetak"
              icon={<FileDown className="w-3.5 h-3.5 text-gray-500" />}
              width={180}
              className="h-8 px-3 rounded-md border border-gray-300 bg-white shadow-sm hover:bg-gray-50"
            >
              {(close) => (<>
                <ToolbarMenuItem
                  icon={<Download className="w-3.5 h-3.5 text-gray-500" />}
                  onClick={() => { close(); handleExportExcel() }}
                >
                  Export Excel
                </ToolbarMenuItem>
                <ToolbarMenuItem
                  icon={<Printer className="w-3.5 h-3.5 text-gray-500" />}
                  onClick={() => { close(); window.print() }}
                >
                  Cetak
                </ToolbarMenuItem>
              </>)}
            </ToolbarMenu>
          </div>
        )}

        <ToolbarDivider />
        <ToolbarGhostButton
          icon={<History className={cn('w-3.5 h-3.5', histReady ? 'text-purple-500' : 'text-gray-300')} />}
          disabled={!histReady}
          title={histReady ? `Riwayat perubahan average cost ${produkSelected?.produk_kode ?? ''} periode ${formatDate(dateFrom)} - ${formatDate(dateTo)}` : 'Cari data dahulu untuk melihat riwayat perubahan'}
          onClick={() => histReady && setHistOpen(true)}
        >
          Log
        </ToolbarGhostButton>
      </Toolbar>

      {/* Ringkasan filter aktif */}
      {searched && produkSelected && (
        <div className="flex items-center justify-between px-1 py-1.5 text-[12px] text-gray-500 flex-shrink-0">
          <span>
            Produk: <span className="font-medium text-gray-700">{produkSelected.label} ({produkSelected.produk_kode})</span>
            <span className="mx-2 text-gray-300">|</span>
            Periode: <span className="font-medium text-gray-700">{formatDate(dateFrom)} - {formatDate(dateTo)}</span>
          </span>
          <span>Total baris: <span className="font-medium text-gray-700">{total}</span></span>
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<LedgerRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={searched ? data : []}
          rowKey={(r) => r.avl_id}
          emptyMessage={searched ? 'Tidak ada data pada periode & filter ini.' : 'Pilih produk terlebih dahulu untuk menampilkan kartu average cost.'}
          rowClassName={(r) => r.avl_status === 'Reversed' ? 'opacity-50 line-through' : undefined}
          columns={[
            { key: 'avl_kode_transaksi', header: 'No Transaksi', className: 'w-[120px]', cell: (r) => <span className="font-mono text-brand-600">{r.avl_kode_transaksi || '-'}</span> },
            { key: 'avl_tanggal', header: 'Tanggal', className: 'w-[90px]', cell: (r) => <span className="text-gray-600">{formatDate(r.avl_tanggal)}</span> },
            { key: 'avl_jenis', header: 'Jenis', className: 'w-[80px]', align: 'center', cell: (r) => (
              <span className={cn('text-gray-700', r.avl_jenis === 'Racikan' && 'text-purple-600 font-medium')}>
                {r.avl_jenis}
              </span>
            ) },
            { key: 'avl_tipe', header: 'Tipe', className: 'w-[60px]', align: 'center', cell: (r) => (
              <span className={cn('font-semibold', r.avl_tipe === 'IN' ? 'text-emerald-600' : 'text-red-500')}>
                {r.avl_tipe}
              </span>
            ) },
            { key: 'avl_qty_in', header: 'Qty In', className: 'w-[80px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-emerald-600">{fmtNum(r.avl_qty_in)}</span> },
            { key: 'avl_price_satuan', header: 'Price Satuan', className: 'w-[100px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.avl_price_satuan)}</span> },
            { key: 'avl_total_price', header: 'Total Price', className: 'w-[115px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.avl_total_price)}</span> },
            { key: 'avl_qty_out', header: 'Qty Out', className: 'w-[80px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-red-500">{fmtNum(r.avl_qty_out)}</span> },
            { key: 'avl_saldo_qty', header: 'Saldo Qty', className: 'w-[90px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-medium text-gray-800">{fmtNum(r.avl_saldo_qty)}</span> },
            { key: 'avl_cogs', header: 'COGS', className: 'w-[115px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-amber-600">{fmtNum(r.avl_cogs)}</span> },
            { key: 'avl_saldo_nilai', header: 'Saldo Nilai', className: 'w-[125px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-medium text-gray-800">{fmtRp(r.avl_saldo_nilai)}</span> },
            { key: 'avl_avg_cost', header: 'Avg Cost', className: 'w-[110px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-semibold text-gray-900">{fmtRp(r.avl_avg_cost)}</span> },
            { key: 'avl_dateupdated', header: 'Update Terakhir', className: 'w-[145px]', cell: (r) => <span className="text-gray-500 whitespace-nowrap">{r.avl_dateupdated ? formatDateTime(r.avl_dateupdated) : '-'}</span> },
          ]}
        />
      </div>

      {searched && data.length > 0 && (
        <div className="flex items-center justify-end gap-6 px-3 py-2 border border-t-0 border-gray-200 rounded-b-lg bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
          <span>Baris ditampilkan: <span className="font-medium text-gray-800">{data.length}{total > data.length ? ` / ${total}` : ''}</span></span>
        </div>
      )}

      {/* ── Riwayat perubahan running balance (inventory_avg_ledger_log) ── */}
      <Modal
        open={histOpen}
        onClose={() => setHistOpen(false)}
        title="Riwayat Perubahan Average Cost"
        subtitle={produkSelected ? `${produkSelected.label} (${produkSelected.produk_kode}) · ${formatDate(dateFrom)} - ${formatDate(dateTo)}` : undefined}
        width={1000}
        centered
        bodyPadding={false}
      >
        <div className="px-5 pt-5 pb-5">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
              <History className="w-3.5 h-3.5 text-brand-500" /> Perubahan Running Balance (urut tanggal terlama)
            </div>
            <div className="relative w-[240px]">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={histSearch}
                onChange={(e) => setHistSearch(e.target.value)}
                placeholder="Cari no. transaksi / aksi / oleh..."
                className="w-full h-7 pl-8 pr-2 text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400"
              />
            </div>
          </div>
          <div style={{ height: 380, zoom: '90%' }} className="flex flex-col">
            <DataTable<LedgerLogRow>
              rowHeight={TABLE_ROW_HEIGHT}
              fontSize={TABLE_FONT_SIZE}
              loading={histLoading}
              data={filteredHistData}
              rowKey={(h) => h.avll_id}
              emptyMessage={histSearch ? 'Tidak ada riwayat yang cocok dengan pencarian.' : 'Belum ada riwayat perubahan pada periode ini.'}
              columns={histLogColumns}
            />
          </div>
        </div>
      </Modal>
    </div>
  )
}
