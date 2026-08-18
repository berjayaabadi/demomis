import { useState, useCallback, useMemo } from 'react'
import { Search, RefreshCw, Printer } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { PageHeader, Toolbar, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { SmallSelect } from '@/components/ui/small-select'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { formatDate } from '@/lib/date'

// ── Types ────────────────────────────────────────────────────────────────────

type FilterMode = 'range' | 'month' | 'year'

interface NetSalesRow {
  tanggal: string
  total: number
  [kategori: string]: string | number
}

interface ApiNetSalesResponse {
  success: boolean
  message?: string
  columns: string[]
  results: NetSalesRow[]
  grand: Record<string, number>
}

const BULAN_OPTS = [
  { value: '1', label: 'Januari' }, { value: '2', label: 'Februari' }, { value: '3', label: 'Maret' },
  { value: '4', label: 'April' }, { value: '5', label: 'Mei' }, { value: '6', label: 'Juni' },
  { value: '7', label: 'Juli' }, { value: '8', label: 'Agustus' }, { value: '9', label: 'September' },
  { value: '10', label: 'Oktober' }, { value: '11', label: 'November' }, { value: '12', label: 'Desember' },
]

function yearOpts(): { value: string; label: string }[] {
  const y = new Date().getFullYear()
  const out = []
  for (let i = y; i >= y - 6; i--) out.push({ value: String(i), label: String(i) })
  return out
}

function fmtRp(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

function pad2(n: number): string { return String(n).padStart(2, '0') }
function lastDayOfMonth(y: number, m: number): number { return new Date(y, m, 0).getDate() }

const today = new Date()
const todayStr = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`

export default function NetSalesPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [mode, setMode] = useState<FilterMode>('range')
  const [dateFrom, setDateFrom] = useState(todayStr)
  const [dateTo, setDateTo]     = useState(todayStr)
  const [bulan, setBulan] = useState(String(today.getMonth() + 1))
  const [tahun, setTahun] = useState(String(today.getFullYear()))

  const [columns, setColumns] = useState<string[]>([])
  const [data, setData]       = useState<NetSalesRow[]>([])
  const [grand, setGrand]     = useState<Record<string, number> | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [searched, setSearched] = useState(false)

  // Rentang tanggal efektif yang akan dikirim ke backend, tergantung mode aktif.
  const effectiveRange = useMemo((): { from: string; to: string } | null => {
    if (mode === 'range') {
      if (!dateFrom || !dateTo) return null
      return { from: dateFrom, to: dateTo }
    }
    if (mode === 'month') {
      const y = parseInt(tahun, 10), m = parseInt(bulan, 10)
      return { from: `${y}-${pad2(m)}-01`, to: `${y}-${pad2(m)}-${pad2(lastDayOfMonth(y, m))}` }
    }
    // year
    const y = parseInt(tahun, 10)
    return { from: `${y}-01-01`, to: `${y}-12-31` }
  }, [mode, dateFrom, dateTo, bulan, tahun])

  const runSearch = useCallback(async () => {
    if (!effectiveRange) { setError('Tanggal dari & sampai wajib diisi.'); return }
    if (effectiveRange.from > effectiveRange.to) { setError('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    if (!selectedCabang) { setError('Cabang wajib dipilih.'); return }

    setLoading(true); setError(null); setSearched(true)
    try {
      const body: Record<string, string> = { date_from: effectiveRange.from, date_to: effectiveRange.to, cabang: selectedCabang }
      const r = await apiFetch<ApiNetSalesResponse>(API.salesReportNetSales, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError(r.message || 'Gagal memuat laporan.'); setColumns([]); setData([]); setGrand(null) }
      else { setColumns(r.columns ?? []); setData(r.results ?? []); setGrand(r.grand ?? null) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setColumns([]); setData([]); setGrand(null)
    } finally { setLoading(false) }
  }, [effectiveRange, selectedCabang])

  function handleReset() {
    setMode('range')
    setDateFrom(todayStr); setDateTo(todayStr)
    setBulan(String(today.getMonth() + 1)); setTahun(String(today.getFullYear()))
    setColumns([]); setData([]); setGrand(null); setError(null); setSearched(false)
  }

  const periodeLabel = mode === 'range'
    ? `${formatDate(dateFrom)} - ${formatDate(dateTo)}`
    : mode === 'month'
      ? `${BULAN_OPTS.find((b) => b.value === bulan)?.label} ${tahun}`
      : `Tahun ${tahun}`

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Penjualan', href: '#' }, { label: 'Net Sales' }]}
        title="Net Sales"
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
        <div className="flex items-center gap-1 bg-gray-100 rounded-sm p-0.5" style={{ zoom: '90%' }}>
          {(['range', 'month', 'year'] as FilterMode[]).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`px-2.5 h-6 text-[12px] rounded-sm transition-colors ${mode === m ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'}`}
            >
              {m === 'range' ? 'Tanggal' : m === 'month' ? 'Bulan' : 'Tahun'}
            </button>
          ))}
        </div>
        <ToolbarDivider />

        {mode === 'range' && (
          <div className="flex items-center gap-1.5" style={{ zoom: '90%' }}>
            <span className="text-[12px] text-gray-500 whitespace-nowrap">Dari</span>
            <div className="w-[150px]"><DatePicker value={dateFrom} onChange={setDateFrom} placeholder="dd-mm-yyyy" /></div>
            <span className="text-[12px] text-gray-500 whitespace-nowrap">s/d</span>
            <div className="w-[150px]"><DatePicker value={dateTo} onChange={setDateTo} placeholder="dd-mm-yyyy" /></div>
          </div>
        )}
        {mode === 'month' && (
          <div className="flex items-center gap-1.5" style={{ zoom: '90%' }}>
            <div className="w-[150px]"><SmallSelect value={bulan} onChange={setBulan} options={BULAN_OPTS} /></div>
            <div className="w-[110px]"><SmallSelect value={tahun} onChange={setTahun} options={yearOpts()} /></div>
          </div>
        )}
        {mode === 'year' && (
          <div className="w-[110px]" style={{ zoom: '90%' }}>
            <SmallSelect value={tahun} onChange={setTahun} options={yearOpts()} />
          </div>
        )}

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
          <span>Periode: <span className="font-medium text-gray-700">{periodeLabel}</span></span>
          <span>Nilai: <span className="font-medium text-gray-700">DPP</span> &middot; Status: <span className="font-medium text-gray-700">Invoiced + Posted (Retur mengurangi)</span> &middot; <span className="font-medium text-gray-700">Cek Lab &amp; Gift Voucher dikecualikan</span></span>
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<NetSalesRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={searched ? data : []}
          rowKey={(r) => r.tanggal}
          emptyMessage={searched ? 'Tidak ada data penjualan pada periode & filter ini.' : 'Pilih periode & cabang, lalu klik "Cari" untuk menampilkan laporan.'}
          columns={[
            { key: 'tanggal', header: 'Date', className: 'w-[110px]', cell: (r) => <span className="text-gray-800 font-medium">{formatDate(r.tanggal)}</span> },
            ...columns.map((col) => ({
              key: col,
              header: col,
              className: 'w-[130px] text-right',
              align: 'right' as const,
              cell: (r: NetSalesRow) => <span className="tabular-nums text-gray-700">{fmtRp(r[col] as number)}</span>,
            })),
            { key: 'total', header: 'Total', className: 'w-[140px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-semibold text-gray-900">{fmtRp(r.total)}</span> },
          ]}
        />
      </div>

      {searched && grand && data.length > 0 && (
        <div className="flex items-center justify-end gap-6 px-3 py-2 border border-t-0 border-gray-200 rounded-b-lg bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
          {columns.map((col) => (
            <span key={col}>{col}: <span className="font-medium text-gray-800 font-mono">{fmtRp(grand[col])}</span></span>
          ))}
          <span>Grand Total: <span className="font-semibold text-gray-900 font-mono">{fmtRp(grand.total)}</span></span>
        </div>
      )}
    </div>
  )
}
