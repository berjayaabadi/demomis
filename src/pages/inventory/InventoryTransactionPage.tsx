import { useState, useCallback } from 'react'
import { Search, RefreshCw, Printer } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { SelectSearch, type SelectSearchOption } from '@/components/ui/select-search'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { formatDate } from '@/lib/date'

// ── Types ────────────────────────────────────────────────────────────────────

interface TrxRow {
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

interface ApiListResponse { success: boolean; message?: string; total: number; results: TrxRow[] }
interface ProdukOption { value: string; label: string; produk_kode: string }

function fmtNum(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

function defaultDateRange(): { from: string; to: string } {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` }
}

export default function InventoryTransactionPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const initRange = defaultDateRange()
  const [dateFrom, setDateFrom] = useState(initRange.from)
  const [dateTo, setDateTo]     = useState(initRange.to)

  const [produkId, setProdukId] = useState('')
  const [produkOpts, setProdukOpts] = useState<SelectSearchOption[]>([])

  const [data, setData]   = useState<TrxRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const limit = 30

  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [searched, setSearched] = useState(false)

  const searchProduk = useCallback(async (q: string) => {
    if (!q.trim()) { setProdukOpts([]); return }
    try {
      const r = await apiFetch<{ success: boolean; results: ProdukOption[] }>(
        API.stokProdukSearch, { method: 'POST', body: toFormBody({ query: q, limit: '20' }) }
      )
      if (r.success) setProdukOpts((r.results ?? []).map((p) => ({ value: p.value, label: `${p.produk_kode} — ${p.label}` })))
    } catch { setProdukOpts([]) }
  }, [])

  const runSearch = useCallback(async (pg: number) => {
    if (!dateFrom || !dateTo) { setError('Tanggal dari & sampai wajib diisi.'); return }
    if (dateFrom > dateTo) { setError('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    if (!selectedCabang) { setError('Cabang wajib dipilih.'); return }

    setLoading(true); setError(null); setSearched(true)
    try {
      const body: Record<string, string> = {
        date_from: dateFrom, date_to: dateTo, cabang: selectedCabang,
        start: String((pg - 1) * limit), limit: String(limit),
      }
      if (produkId) body.produk_id = produkId
      const r = await apiFetch<ApiListResponse>(API.inventoryTransactionList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError(r.message || 'Gagal memuat laporan.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0); setPage(pg) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setData([]); setTotal(0)
    } finally { setLoading(false) }
  }, [dateFrom, dateTo, selectedCabang, produkId])

  function handleReset() {
    const r = defaultDateRange()
    setDateFrom(r.from); setDateTo(r.to)
    setProdukId(''); setProdukOpts([])
    setData([]); setTotal(0); setPage(1); setError(null); setSearched(false)
  }

  // Total baris di halaman ini saja (tabel berpaginasi) — bukan grand total lintas halaman.
  const totalQty  = data.reduce((s, r) => s + Number(r.qty || 0), 0)
  const totalCost = data.reduce((s, r) => s + Number(r.cost_amount || 0), 0)

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Inventory Transaction' }]}
        title="Inventory Transaction"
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
        <div className="w-[260px]" style={{ zoom: '90%' }}>
          <SelectSearch
            value={produkId}
            options={produkOpts}
            onChange={setProdukId}
            onSearch={searchProduk}
            placeholder="Semua Produk"
            searchPlaceholder="Cari kode / nama produk..."
          />
        </div>
        <ToolbarDivider />
        <Button size="sm" icon={<Search className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={() => runSearch(1)} disabled={loading} style={{ zoom: '90%' }}>
          {loading ? 'Mencari...' : 'Cari'}
        </Button>
        <Button variant="outline" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={handleReset} style={{ zoom: '90%' }}>
          Reset
        </Button>
        {searched && data.length > 0 && (
          <Button variant="outline" size="sm" icon={<Printer className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={() => window.print()} style={{ zoom: '90%' }}>
            Cetak
          </Button>
        )}
      </Toolbar>

      {searched && (
        <div className="flex items-center justify-between px-1 py-1.5 text-[12px] text-gray-500 flex-shrink-0">
          <span>
            Produk : <span className="font-medium text-gray-700">{produkOpts.find((o) => o.value === produkId)?.label ?? (produkId ? produkId : 'Semua Produk')}</span>
            <span className="mx-2 text-gray-300">|</span>
            Periode: <span className="font-medium text-gray-700">{formatDate(dateFrom)} - {formatDate(dateTo)}</span>
          </span>
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<TrxRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={searched ? data : []}
          rowKey={(r, i) => `${r.number}_${r.produk_kode}_${r.warehouse}_${i}`}
          emptyMessage={searched ? 'Tidak ada transaksi inventory pada periode & filter ini.' : 'Pilih periode & filter, lalu klik "Cari" untuk menampilkan laporan.'}
          columns={[
            { key: 'tanggal', header: 'Financial Date', className: 'w-[100px]', cell: (r) => <span className="text-gray-700">{formatDate(r.tanggal)}</span> },
            { key: 'reference', header: 'Reference', className: 'w-[120px]', cell: (r) => <span className="text-gray-700">{r.reference}</span> },
            { key: 'number', header: 'Number', className: 'w-[150px]', cell: (r) => <span className="font-mono text-gray-700">{r.number}</span> },
            { key: 'voucher_no', header: 'Financial Voucher', className: 'w-[150px]', cell: (r) => <span className="font-mono text-gray-600">{r.voucher_no || '-'}</span> },
            { key: 'produk_kode', header: 'Kode', className: 'w-[100px]', cell: (r) => <span className="font-mono text-gray-700">{r.produk_kode}</span> },
            { key: 'produk_nama', header: 'Nama Produk', className: 'w-[220px]', cell: (r) => <span className="text-gray-800">{r.produk_nama}</span> },
            { key: 'receipt', header: 'Receipt', className: 'w-[100px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-emerald-600">{r.receipt != null ? fmtNum(r.receipt) : '-'}</span> },
            { key: 'issue', header: 'Issue', className: 'w-[100px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-red-500">{r.issue != null ? fmtNum(r.issue) : '-'}</span> },
            { key: 'qty', header: 'Quantity', className: 'w-[100px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.qty)}</span> },
            { key: 'unit', header: 'Unit', className: 'w-[80px]', cell: (r) => <span className="text-gray-600">{r.unit || '-'}</span> },
            { key: 'cost_amount', header: 'Cost Amount', className: 'w-[130px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-medium text-gray-900">{fmtNum(r.cost_amount)}</span> },
            { key: 'warehouse', header: 'Warehouse', className: 'w-[90px]', cell: (r) => <span className="font-mono text-gray-600">{r.warehouse || '-'}</span> },
            { key: 'lot_id', header: 'Lot ID', className: 'w-[160px]', cell: (r) => <span className="font-mono text-[12px] text-gray-500">{r.lot_id || '-'}</span> },
            {
              key: 'batch_number', header: 'Batch / Exp', className: 'w-[130px]',
              cell: (r) => (
                <div className="leading-tight">
                  <div className="text-[12px] font-medium text-gray-700">{r.batch_number || '-'}</div>
                  <div className="text-[11px] text-gray-400">{r.exp_date ? formatDate(r.exp_date) : '-'}</div>
                </div>
              ),
            },
            { key: 'keterangan', header: 'Keterangan', className: 'w-[260px]', cell: (r) => <span className="text-gray-500 text-[12px]">{r.keterangan || '-'}</span> },
          ]}
        />
        {searched && total > 0 && (
          <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={(p) => runSearch(p)} />
        )}
      </div>

      {searched && data.length > 0 && (
        <div className="flex items-center justify-end gap-6 px-3 py-2 border border-t-0 border-gray-200 rounded-b-lg bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
          <span>Baris di halaman ini: <span className="font-medium text-gray-800">{data.length}</span></span>
          <span>Total Quantity: <span className="font-medium text-gray-800 font-mono">{fmtNum(totalQty)}</span></span>
          <span>Total Cost Amount: <span className="font-semibold text-gray-900 font-mono">{fmtNum(totalCost)}</span></span>
        </div>
      )}
    </div>
  )
}
