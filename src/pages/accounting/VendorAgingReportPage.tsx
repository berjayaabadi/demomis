import { useState, useCallback } from 'react'
import { Search, RefreshCw, Printer } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { PageHeader, Toolbar, ToolbarDivider, ToolbarSearch } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { formatDate } from '@/lib/date'
import VendorAgingDetailModal, { type VendorAgingInvoiceRow } from '@/components/ui/vendor-aging-detail-modal'

// ── Types ────────────────────────────────────────────────────────────────────

interface VendorAgingRow {
  supplier_id:   number
  supplier_kode: string | null
  supplier_nama: string
  current:       number
  b31_60:        number
  b61_90:        number
  b90_plus:      number
  total:         number
  invoices:      VendorAgingInvoiceRow[]
}

interface GrandTotal { current: number; b31_60: number; b61_90: number; b90_plus: number; total: number }

interface ApiListResponse {
  success: boolean
  message?: string
  as_of:   string
  results: VendorAgingRow[]
  grand:   GrandTotal
}

function fmtRp(n: number): string {
  if (!n) return '-'
  return n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10)
}

export default function VendorAgingReportPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [asOfDate, setAsOfDate] = useState(todayStr())

  const [data, setData]   = useState<VendorAgingRow[]>([])
  const [grand, setGrand] = useState<GrandTotal | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [searched, setSearched] = useState(false)

  // Filter di sisi client atas data yang SUDAH dimuat — tidak memanggil backend lagi.
  const [filterText, setFilterText] = useState('')

  // Drilldown modal: klik nama vendor -> lihat daftar invoice penyusun angka aging-nya.
  const [drilldown, setDrilldown] = useState<VendorAgingRow | null>(null)

  const filteredData = data.filter((r) => {
    const q = filterText.trim().toLowerCase()
    if (!q) return true
    return (r.supplier_kode ?? '').toLowerCase().includes(q) || r.supplier_nama.toLowerCase().includes(q)
  })

  const runSearch = useCallback(async () => {
    if (!asOfDate) { setError('As of Date wajib diisi.'); return }
    if (!selectedCabang) { setError('Cabang wajib dipilih.'); return }

    setLoading(true); setError(null); setSearched(true)
    try {
      const body: Record<string, string> = { as_of_date: asOfDate, cabang: selectedCabang }
      const r = await apiFetch<ApiListResponse>(API.vendorAgingReportList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError(r.message || 'Gagal memuat laporan.'); setData([]); setGrand(null) }
      else { setData(r.results ?? []); setGrand(r.grand ?? null) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setData([]); setGrand(null)
    } finally { setLoading(false) }
  }, [asOfDate, selectedCabang])

  function handleReset() {
    setAsOfDate(todayStr())
    setData([]); setGrand(null); setError(null); setSearched(false); setFilterText('')
  }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Accounting', href: '#' }, { label: 'Vendor Aging Report' }]}
        title="Vendor Aging Report"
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
          <span className="text-[12px] text-gray-500 whitespace-nowrap">As of</span>
          <div className="w-[150px]">
            <DatePicker value={asOfDate} onChange={setAsOfDate} placeholder="dd-mm-yyyy" />
          </div>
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
        {searched && data.length > 0 && (
          <>
            <ToolbarDivider />
            <ToolbarSearch
              label="Cari :"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Kode / nama vendor..."
              style={{ zoom: '90%' }}
            />
          </>
        )}
      </Toolbar>

      {searched && (
        <div className="flex items-center justify-between px-1 py-1.5 text-[12px] text-gray-500 flex-shrink-0">
          <span>
            Per tanggal: <span className="font-medium text-gray-700">{formatDate(asOfDate)}</span>
            {filterText.trim() !== '' && (
              <>
                <span className="mx-2 text-gray-300">|</span>
                Menampilkan <span className="font-medium text-gray-700">{filteredData.length}</span> dari <span className="font-medium text-gray-700">{data.length}</span> vendor
              </>
            )}
          </span>
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<VendorAgingRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={searched ? filteredData : []}
          rowKey={(r) => r.supplier_id}
          emptyMessage={searched ? (filterText.trim() !== '' ? 'Tidak ada vendor yang cocok dengan pencarian.' : 'Tidak ada invoice outstanding pada tanggal & cabang ini.') : 'Pilih As of Date & cabang, lalu klik "Cari" untuk menampilkan laporan.'}
          columns={[
            {
              key: 'supplier_nama', header: 'Vendor', className: 'w-[260px]',
              cell: (r) => (
                <button
                  className="text-left text-gray-800 hover:text-blue-600 hover:underline decoration-dotted underline-offset-2"
                  onClick={() => setDrilldown(r)}
                >
                  {r.supplier_kode && <span className="text-gray-400 mr-1.5">[{r.supplier_kode}]</span>}
                  {r.supplier_nama}
                </button>
              ),
            },
            { key: 'current', header: '0-30 Hari', className: 'w-[130px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtRp(r.current)}</span> },
            { key: 'b31_60', header: '31-60 Hari', className: 'w-[130px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-yellow-700">{fmtRp(r.b31_60)}</span> },
            { key: 'b61_90', header: '61-90 Hari', className: 'w-[130px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-orange-700">{fmtRp(r.b61_90)}</span> },
            { key: 'b90_plus', header: '90+ Hari', className: 'w-[130px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-red-600">{fmtRp(r.b90_plus)}</span> },
            { key: 'total', header: 'Total', className: 'w-[150px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-semibold text-gray-900">{fmtRp(r.total)}</span> },
          ]}
        />
      </div>

      {searched && grand && data.length > 0 && (
        <div className="flex items-center justify-end gap-6 px-3 py-2 border border-t-0 border-gray-200 rounded-b-lg bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
          <span>0-30: <span className="font-medium text-gray-800 font-mono">{fmtRp(grand.current)}</span></span>
          <span>31-60: <span className="font-medium text-yellow-700 font-mono">{fmtRp(grand.b31_60)}</span></span>
          <span>61-90: <span className="font-medium text-orange-700 font-mono">{fmtRp(grand.b61_90)}</span></span>
          <span>90+: <span className="font-medium text-red-600 font-mono">{fmtRp(grand.b90_plus)}</span></span>
          <span>Total: <span className="font-semibold text-gray-900 font-mono">{fmtRp(grand.total)}</span></span>
        </div>
      )}

      {drilldown && (
        <VendorAgingDetailModal
          open={!!drilldown}
          onClose={() => setDrilldown(null)}
          supplierNama={drilldown.supplier_nama}
          invoices={drilldown.invoices}
        />
      )}
    </div>
  )
}
