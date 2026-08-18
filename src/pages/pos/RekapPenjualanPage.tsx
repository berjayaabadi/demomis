import { useState, useCallback } from 'react'
import { Search, RefreshCw, Printer, ChevronRight, ChevronDown } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { PageHeader, Toolbar, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { SmallSelect } from '@/components/ui/small-select'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { formatDate } from '@/lib/date'

// ── Types ────────────────────────────────────────────────────────────────────

interface KategoriBreakdown {
  kategori: string
  dpp:    number
  diskon: number
  ppn:    number
  total:  number
}

interface RekapRow {
  tanggal: string
  kategori: KategoriBreakdown[]
  dpp:    number
  diskon: number
  ppn:    number
  total:  number
  jumlah_transaksi: number
  jumlah_retur:     number
}

interface GrandTotal {
  dpp: number; diskon: number; ppn: number; total: number
  jumlah_transaksi: number; jumlah_retur: number
}

interface ApiRekapResponse { success: boolean; message?: string; results: RekapRow[]; grand: GrandTotal }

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

// Bulan berjalan (1 s.d. hari ini) sebagai default periode — laporan tetap
// TIDAK auto-load (lihat `searched` state), ini cuma nilai awal input.
function defaultDateRange(): { from: string; to: string } {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` }
}

export default function RekapPenjualanPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const initRange = defaultDateRange()
  const [dateFrom, setDateFrom] = useState(initRange.from)
  const [dateTo, setDateTo]     = useState(initRange.to)
  const [type, setType]         = useState('')

  const [data, setData]   = useState<RekapRow[]>([])
  const [grand, setGrand] = useState<GrandTotal | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [searched, setSearched] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  const runSearch = useCallback(async () => {
    if (!dateFrom || !dateTo) { setError('Tanggal dari & sampai wajib diisi.'); return }
    if (dateFrom > dateTo) { setError('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    if (!selectedCabang) { setError('Cabang wajib dipilih.'); return }

    setLoading(true); setError(null); setSearched(true)
    try {
      const body: Record<string, string> = { date_from: dateFrom, date_to: dateTo, cabang: selectedCabang }
      if (type) body.type = type
      const r = await apiFetch<ApiRekapResponse>(API.salesReportRekap, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError(r.message || 'Gagal memuat laporan.'); setData([]); setGrand(null) }
      else { setData(r.results ?? []); setGrand(r.grand ?? null); setExpanded(new Set()) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setData([]); setGrand(null)
    } finally { setLoading(false) }
  }, [dateFrom, dateTo, selectedCabang, type])

  function handleReset() {
    const r = defaultDateRange()
    setDateFrom(r.from); setDateTo(r.to); setType('')
    setData([]); setGrand(null); setError(null); setSearched(false); setExpanded(new Set())
  }

  function toggleRow(tanggal: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(tanggal)) next.delete(tanggal); else next.add(tanggal)
      return next
    })
  }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Penjualan', href: '#' }, { label: 'Rekap Penjualan' }]}
        title="Rekap Penjualan"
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
        <Button size="sm" icon={<Search className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={runSearch} disabled={loading} style={{ zoom: '90%' }}>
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
          <span>Status: <span className="font-medium text-gray-700">Invoiced + Posted (Retur sbg pengurang)</span></span>
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<RekapRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={searched ? data : []}
          rowKey={(r) => r.tanggal}
          onRowClick={(r) => toggleRow(r.tanggal)}
          isRowExpanded={(r) => expanded.has(r.tanggal)}
          emptyMessage={searched ? 'Tidak ada data penjualan pada periode & filter ini.' : 'Pilih periode & filter, lalu klik "Cari" untuk menampilkan laporan.'}
          expandedRowRender={(r) => (
            <div className="bg-gray-50/70 px-3 py-2">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-[11px] uppercase text-gray-500">
                    <th className="text-left font-medium pb-1 pl-6">Kategori</th>
                    <th className="text-right font-medium pb-1 w-[120px]">DPP</th>
                    <th className="text-right font-medium pb-1 w-[120px]">Diskon</th>
                    <th className="text-right font-medium pb-1 w-[120px]">PPN</th>
                    <th className="text-right font-medium pb-1 w-[130px]">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {r.kategori.map((k) => (
                    <tr key={k.kategori} className="border-t border-gray-200/70">
                      <td className="py-1 pl-6 text-gray-700">{k.kategori}</td>
                      <td className="py-1 text-right tabular-nums text-gray-700">{fmtRp(k.dpp)}</td>
                      <td className="py-1 text-right tabular-nums text-gray-700">{fmtRp(k.diskon)}</td>
                      <td className="py-1 text-right tabular-nums text-gray-700">{fmtRp(k.ppn)}</td>
                      <td className="py-1 text-right tabular-nums font-medium text-gray-900">{fmtRp(k.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          columns={[
            {
              key: 'expand', header: '', className: 'w-[28px]', cell: (r) => (
                expanded.has(r.tanggal)
                  ? <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
                  : <ChevronRight className="w-3.5 h-3.5 text-gray-400" />
              ),
            },
            { key: 'tanggal', header: 'Tanggal', className: 'w-[110px]', cell: (r) => <span className="text-gray-800 font-medium">{formatDate(r.tanggal)}</span> },
            { key: 'jumlah_transaksi', header: 'Trx', className: 'w-[70px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{r.jumlah_transaksi}</span> },
            { key: 'jumlah_retur', header: 'Retur', className: 'w-[70px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-red-500">{r.jumlah_retur || '-'}</span> },
            { key: 'dpp', header: 'DPP', className: 'w-[130px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtRp(r.dpp)}</span> },
            { key: 'diskon', header: 'Diskon', className: 'w-[130px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtRp(r.diskon)}</span> },
            { key: 'ppn', header: 'PPN', className: 'w-[120px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtRp(r.ppn)}</span> },
            { key: 'total', header: 'Total', className: 'w-[140px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-semibold text-gray-900">{fmtRp(r.total)}</span> },
          ]}
        />
      </div>

      {searched && grand && data.length > 0 && (
        <div className="flex items-center justify-end gap-6 px-3 py-2 border border-t-0 border-gray-200 rounded-b-lg bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
          <span>Total Transaksi: <span className="font-medium text-gray-800">{grand.jumlah_transaksi}</span></span>
          <span>Total Retur: <span className="font-medium text-red-500">{grand.jumlah_retur}</span></span>
          <span>DPP: <span className="font-medium text-gray-800">{fmtRp(grand.dpp)}</span></span>
          <span>Diskon: <span className="font-medium text-gray-800">{fmtRp(grand.diskon)}</span></span>
          <span>PPN: <span className="font-medium text-gray-800">{fmtRp(grand.ppn)}</span></span>
          <span>Grand Total: <span className="font-semibold text-gray-900">{fmtRp(grand.total)}</span></span>
        </div>
      )}
    </div>
  )
}
