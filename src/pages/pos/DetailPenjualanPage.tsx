import { useState, useCallback } from 'react'
import { Search, RefreshCw, Printer } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { SmallSelect } from '@/components/ui/small-select'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { formatDate } from '@/lib/date'

// ── Types ────────────────────────────────────────────────────────────────────

interface DetailRow {
  pos_tanggal:           string
  pos_no:                string
  pos_status:            string
  pos_cust_acc:          string | null
  pos_cust_nama:         string | null
  pos_creator:           string | null
  posline_kode:          string
  posline_nama:          string
  posline_type:          string
  posline_kategori:      string | null
  posline_qty:           string | number
  posline_harga:         string | number
  posline_diskon_value:  string | number
  posline_diskon_ref:    string | null
  posline_subtotal:      string | number
  posline_ppn:           string | number
  posline_total:         string | number
}

interface ApiDetailResponse { success: boolean; message?: string; total: number; results: DetailRow[] }

const TYPE_OPTS = [
  { value: '', label: 'Semua Kategori' },
  { value: 'Treatment', label: 'Treatment' },
  { value: 'Produk', label: 'Produk' },
  { value: 'Paket', label: 'Paket' },
]

function fmtRp(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

// Baris Retur di detail() TIDAK di-sign-flip oleh backend (nominal asli tetap
// ditampilkan) — tanda minus & warna merah di sini murni penanda visual bahwa
// baris ini mengurangi Gross Sales, bukan hasil perhitungan ulang.
function fmtRpSigned(v: number | string | null | undefined, isRetur: boolean): string {
  const formatted = fmtRp(v)
  if (!isRetur || formatted === '-') return formatted
  return `-${formatted}`
}

// Nominal apa pun yang > 0 dibungkus tanda kurung — notasi akuntansi standar
// untuk pengurang (diskon, atau baris Retur secara umum).
function fmtParen(v: number | string | null | undefined): string {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  if (isNaN(n) || n === 0) return '-'
  return `(${fmtRp(Math.abs(n))})`
}

function statusBadge(s: string): string {
  switch (s) {
    case 'Invoiced': return 'bg-green-100 text-green-700'
    case 'Posted':   return 'bg-emerald-100 text-emerald-700'
    case 'Retur':    return 'bg-orange-100 text-orange-700'
    default:         return 'bg-gray-100 text-gray-500'
  }
}

function defaultDateRange(): { from: string; to: string } {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` }
}

export default function DetailPenjualanPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const initRange = defaultDateRange()
  const [dateFrom, setDateFrom] = useState(initRange.from)
  const [dateTo, setDateTo]     = useState(initRange.to)
  const [type, setType]         = useState('')
  const [queryInput, setQueryInput] = useState('')

  const [data, setData]   = useState<DetailRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const limit = 25

  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [searched, setSearched] = useState(false)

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
      if (type) body.type = type
      if (queryInput.trim()) body.query = queryInput.trim()
      const r = await apiFetch<ApiDetailResponse>(API.salesReportDetail, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError(r.message || 'Gagal memuat laporan.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0); setPage(pg) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setData([]); setTotal(0)
    } finally { setLoading(false) }
  }, [dateFrom, dateTo, selectedCabang, type, queryInput])

  function handleReset() {
    const r = defaultDateRange()
    setDateFrom(r.from); setDateTo(r.to); setType(''); setQueryInput('')
    setData([]); setTotal(0); setPage(1); setError(null); setSearched(false)
  }

  // Summary total per kolom nominal — Retur mengurangi (net), konsisten dengan
  // cara Retur ditampilkan di baris (merah + minus).
  function netSum(field: 'posline_harga' | 'posline_diskon_value' | 'posline_subtotal' | 'posline_ppn' | 'posline_total') {
    return data.reduce((s, r) => s + (r.pos_status === 'Retur' ? -1 : 1) * Number(r[field] || 0), 0)
  }
  const totalHarga  = netSum('posline_harga')
  const totalDiskon = netSum('posline_diskon_value')
  const totalDpp    = netSum('posline_subtotal')
  const totalPpn    = netSum('posline_ppn')
  const totalTotal  = netSum('posline_total')

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Penjualan', href: '#' }, { label: 'Detail Penjualan' }]}
        title="Detail Penjualan"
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
        <div style={{ zoom: '90%' }} className="w-[190px]">
          <SmallSelect value={type} onChange={setType} options={TYPE_OPTS} placeholder="Semua Kategori" />
        </div>
        <ToolbarDivider />
        <input
          type="text"
          value={queryInput}
          onChange={(e) => setQueryInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && runSearch(1)}
          placeholder="Cari kode / nama item..."
          style={{ zoom: '90%' }}
          className="h-7 px-2 border border-gray-300 bg-white text-[13px] text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[200px]"
        />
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
            Kategori : <span className="font-medium text-gray-700">{type || 'Semua Kategori'}</span>
            <span className="mx-2 text-gray-300">|</span>
            Periode: <span className="font-medium text-gray-700">{formatDate(dateFrom)} - {formatDate(dateTo)}</span>
          </span>
          <span>Status: <span className="font-medium text-gray-700">Invoiced + Posted + Retur</span></span>
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<DetailRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={searched ? data : []}
          rowKey={(r, i) => `${r.pos_no}_${r.posline_kode}_${i}`}
          emptyMessage={searched ? 'Tidak ada data penjualan pada periode & filter ini.' : 'Pilih periode & filter, lalu klik "Cari" untuk menampilkan laporan.'}
          rowClassName={(r) => r.pos_status === 'Retur' ? 'bg-orange-50/40' : undefined}
          columns={[
            { key: 'pos_tanggal', header: 'Tanggal', className: 'w-[95px]', cell: (r) => <span className="text-gray-700">{formatDate(r.pos_tanggal)}</span> },
            { key: 'pos_no', header: 'No SO', className: 'w-[120px]', cell: (r) => <span className="font-mono text-gray-700">{r.pos_no}</span> },
            { key: 'pos_cust_acc', header: 'Cust Account', className: 'w-[110px]', cell: (r) => <span className="font-mono text-gray-700">{r.pos_cust_acc || '-'}</span> },
            { key: 'pos_cust_nama', header: 'Nama Customer', className: 'w-[160px]', cell: (r) => <span className="text-gray-800">{r.pos_cust_nama || '-'}</span> },
            { key: 'posline_kode', header: 'Kode', className: 'w-[100px]', cell: (r) => <span className="font-mono text-gray-700">{r.posline_kode}</span> },
            { key: 'posline_nama', header: 'Nama Item', cell: (r) => <span className="text-gray-800">{r.posline_nama}</span> },
            { key: 'posline_type', header: 'Kategori', className: 'w-[90px]', cell: (r) => <span className="text-gray-600">{r.posline_type}</span> },
            { key: 'posline_qty', header: 'Qty', className: 'w-[60px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtRp(r.posline_qty)}</span> },
            { key: 'posline_harga', header: 'Harga', className: 'w-[110px] text-right', align: 'right', cell: (r) => <span className={`tabular-nums ${r.pos_status === 'Retur' ? 'text-red-600' : 'text-gray-700'}`}>{fmtRpSigned(r.posline_harga, r.pos_status === 'Retur')}</span> },
            {
              key: 'posline_diskon_value', header: 'Diskon', className: 'w-[110px] text-right', align: 'right', cell: (r) => (
                <span className={`tabular-nums ${r.pos_status === 'Retur' ? 'text-red-600' : 'text-gray-700'}`}>
                  {fmtParen(r.posline_diskon_value)}
                </span>
              ),
            },
            { key: 'posline_subtotal', header: 'DPP', className: 'w-[110px] text-right', align: 'right', cell: (r) => <span className={`tabular-nums ${r.pos_status === 'Retur' ? 'text-red-600' : 'text-gray-700'}`}>{fmtRpSigned(r.posline_subtotal, r.pos_status === 'Retur')}</span> },
            { key: 'posline_ppn', header: 'PPN', className: 'w-[100px] text-right', align: 'right', cell: (r) => <span className={`tabular-nums ${r.pos_status === 'Retur' ? 'text-red-600' : 'text-gray-700'}`}>{fmtRpSigned(r.posline_ppn, r.pos_status === 'Retur')}</span> },
            { key: 'posline_total', header: 'Total', className: 'w-[120px] text-right', align: 'right', cell: (r) => <span className={`tabular-nums font-semibold ${r.pos_status === 'Retur' ? 'text-red-600' : 'text-gray-900'}`}>{fmtRpSigned(r.posline_total, r.pos_status === 'Retur')}</span> },
            { key: 'posline_diskon_ref', header: 'Kode Promo', className: 'w-[140px]', cell: (r) => <span className="text-gray-500 text-[12px]">{r.posline_diskon_ref || '-'}</span> },
            {
              key: 'pos_status', header: 'Status', className: 'w-[90px]', align: 'center', cell: (r) => (
                <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${statusBadge(r.pos_status)}`}>{r.pos_status}</span>
              ),
            },
            { key: 'pos_creator', header: 'Kasir', className: 'w-[100px]', cell: (r) => <span className="text-gray-600">{r.pos_creator || '-'}</span> },
          ]}
        />
        {searched && total > 0 && (
          <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={(p) => runSearch(p)} />
        )}
      </div>

      {searched && data.length > 0 && (
        <div className="flex items-center justify-between px-3 py-2 border border-t-0 border-gray-200 rounded-b-lg bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
          <span>Baris di halaman ini: <span className="font-medium text-gray-800">{data.length}</span></span>
          <div className="flex items-center gap-6">
            <span>Harga: <span className="font-medium text-gray-800 font-mono">{fmtRp(totalHarga)}</span></span>
            <span>Diskon: <span className="font-medium text-gray-800 font-mono">{fmtParen(totalDiskon)}</span></span>
            <span>DPP: <span className="font-medium text-gray-800 font-mono">{fmtRp(totalDpp)}</span></span>
            <span>PPN: <span className="font-medium text-gray-800 font-mono">{fmtRp(totalPpn)}</span></span>
            <span>Total: <span className="font-semibold text-gray-900 font-mono">{fmtRp(totalTotal)}</span></span>
          </div>
        </div>
      )}
    </div>
  )
}
