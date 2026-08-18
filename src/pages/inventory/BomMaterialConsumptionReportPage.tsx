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

interface KonsumsiRow {
  tanggal:          string
  reff_number:      string
  produk_jadi_kode: string | null
  produk_jadi_nama: string | null
  produk_kode:      string
  produk_nama:      string
  jumlah_keluar:    number
  satuan:           string | null
  harga_per_kecil:  number
  total_cogs:       number
  referensi:        string | null
  created_by:        string | null
}

interface ApiListResponse {
  success: boolean; message?: string; total: number; results: KonsumsiRow[]
  summary?: { total_qty: number; total_cogs: number }
}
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

export default function BomMaterialConsumptionReportPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const initRange = defaultDateRange()
  const [dateFrom, setDateFrom] = useState(initRange.from)
  const [dateTo, setDateTo]     = useState(initRange.to)

  const [produkJadiId, setProdukJadiId] = useState('')
  const [produkJadiOpts, setProdukJadiOpts] = useState<SelectSearchOption[]>([])
  const [produkId, setProdukId] = useState('')
  const [produkOpts, setProdukOpts] = useState<SelectSearchOption[]>([])

  const [data, setData]   = useState<KonsumsiRow[]>([])
  const [total, setTotal] = useState(0)
  const [summary, setSummary] = useState<{ total_qty: number; total_cogs: number }>({ total_qty: 0, total_cogs: 0 })
  const [page, setPage]   = useState(1)
  const limit = 30

  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [searched, setSearched] = useState(false)

  const searchProduk = useCallback(async (q: string, setOpts: (o: SelectSearchOption[]) => void) => {
    if (!q.trim()) { setOpts([]); return }
    try {
      const r = await apiFetch<{ success: boolean; results: ProdukOption[] }>(
        API.stokProdukSearch, { method: 'POST', body: toFormBody({ query: q, limit: '20' }) }
      )
      if (r.success) setOpts((r.results ?? []).map((p) => ({ value: p.value, label: `${p.produk_kode} — ${p.label}` })))
    } catch { setOpts([]) }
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
      if (produkJadiId) body.produk_jadi_id = produkJadiId
      if (produkId) body.produk_id = produkId
      const r = await apiFetch<ApiListResponse>(API.bomMaterialConsumptionList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError(r.message || 'Gagal memuat laporan.'); setData([]); setTotal(0); setSummary({ total_qty: 0, total_cogs: 0 }) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0); setSummary(r.summary ?? { total_qty: 0, total_cogs: 0 }); setPage(pg) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setData([]); setTotal(0); setSummary({ total_qty: 0, total_cogs: 0 })
    } finally { setLoading(false) }
  }, [dateFrom, dateTo, selectedCabang, produkJadiId, produkId])

  function handleReset() {
    const r = defaultDateRange()
    setDateFrom(r.from); setDateTo(r.to)
    setProdukJadiId(''); setProdukJadiOpts([])
    setProdukId(''); setProdukOpts([])
    setData([]); setTotal(0); setSummary({ total_qty: 0, total_cogs: 0 }); setPage(1); setError(null); setSearched(false)
  }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Laporan Konsumsi Bahan' }]}
        title="Laporan Konsumsi Bahan (BOM)"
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
        <div className="w-[220px]" style={{ zoom: '90%' }}>
          <SelectSearch
            value={produkJadiId}
            options={produkJadiOpts}
            onChange={setProdukJadiId}
            onSearch={(q) => searchProduk(q, setProdukJadiOpts)}
            placeholder="Semua Produk Jadi"
            searchPlaceholder="Cari kode / nama produk jadi..."
          />
        </div>
        <div className="w-[220px]" style={{ zoom: '90%' }}>
          <SelectSearch
            value={produkId}
            options={produkOpts}
            onChange={setProdukId}
            onSearch={(q) => searchProduk(q, setProdukOpts)}
            placeholder="Semua Bahan"
            searchPlaceholder="Cari kode / nama bahan..."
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
            Produk Jadi : <span className="font-medium text-gray-700">{produkJadiOpts.find((o) => o.value === produkJadiId)?.label ?? (produkJadiId ? produkJadiId : 'Semua')}</span>
            <span className="mx-2 text-gray-300">|</span>
            Bahan : <span className="font-medium text-gray-700">{produkOpts.find((o) => o.value === produkId)?.label ?? (produkId ? produkId : 'Semua')}</span>
            <span className="mx-2 text-gray-300">|</span>
            Periode: <span className="font-medium text-gray-700">{formatDate(dateFrom)} - {formatDate(dateTo)}</span>
          </span>
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<KonsumsiRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={searched ? data : []}
          rowKey={(r, i) => `${r.reff_number}_${r.produk_kode}_${i}`}
          emptyMessage={searched ? 'Tidak ada konsumsi bahan BOM pada periode & filter ini.' : 'Pilih periode & filter, lalu klik "Cari" untuk menampilkan laporan.'}
          columns={[
            { key: 'tanggal', header: 'Tanggal', className: 'w-[100px]', cell: (r) => <span className="text-gray-700">{formatDate(r.tanggal)}</span> },
            { key: 'reff_number', header: 'No. BOM', className: 'w-[150px]', cell: (r) => <span className="font-mono text-gray-700">{r.reff_number}</span> },
            {
              key: 'produk_jadi', header: 'Produk Jadi', className: 'w-[220px]',
              cell: (r) => (
                <div className="leading-tight">
                  <div className="text-gray-800">{r.produk_jadi_nama || '-'}</div>
                  <div className="text-[11px] font-mono text-gray-400">{r.produk_jadi_kode || ''}</div>
                </div>
              ),
            },
            {
              key: 'bahan', header: 'Bahan', className: 'w-[220px]',
              cell: (r) => (
                <div className="leading-tight">
                  <div className="text-gray-800">{r.produk_nama}</div>
                  <div className="text-[11px] font-mono text-gray-400">{r.produk_kode}</div>
                </div>
              ),
            },
            { key: 'jumlah_keluar', header: 'Qty Keluar', className: 'w-[110px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.jumlah_keluar)} {r.satuan || ''}</span> },
            { key: 'harga_per_kecil', header: 'Harga/Unit', className: 'w-[110px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.harga_per_kecil)}</span> },
            { key: 'total_cogs', header: 'Total COGS', className: 'w-[130px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-medium text-gray-900">{fmtNum(r.total_cogs)}</span> },
            { key: 'referensi', header: 'Referensi', className: 'w-[220px]', cell: (r) => <span className="text-gray-500 text-[12px]">{r.referensi || '-'}</span> },
          ]}
        />
        {searched && total > 0 && (
          <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={(p) => runSearch(p)} />
        )}
      </div>

      {searched && data.length > 0 && (
        <div className="flex items-center justify-end gap-6 px-3 py-2 border border-t-0 border-gray-200 rounded-b-lg bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
          <span>Baris di halaman ini: <span className="font-medium text-gray-800">{data.length}</span></span>
          <span>Total Qty (semua halaman): <span className="font-medium text-gray-800 font-mono">{fmtNum(summary.total_qty)}</span></span>
          <span>Total COGS (semua halaman): <span className="font-semibold text-gray-900 font-mono">{fmtNum(summary.total_cogs)}</span></span>
        </div>
      )}
    </div>
  )
}
