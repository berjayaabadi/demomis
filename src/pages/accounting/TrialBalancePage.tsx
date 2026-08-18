import { useState, useCallback } from 'react'
import { Search, RefreshCw, Printer } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { PageHeader, Toolbar, ToolbarDivider, ToolbarSearch } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { formatDate } from '@/lib/date'
import TrialBalanceDetailModal, { type DrilldownMode } from '@/components/ui/trial-balance-detail-modal'

// ── Types ────────────────────────────────────────────────────────────────────

interface TrialBalanceRow {
  akun_kode: string
  akun_nama: string
  opening:   number
  debit:     number
  kredit:    number
  closing:   number
}

interface GrandTotal { debit: number; kredit: number; closing: number }

interface ApiListResponse {
  success: boolean
  message?: string
  results: TrialBalanceRow[]
  grand: GrandTotal
}

// Notasi akuntansi: nilai negatif dibungkus tanda kurung (D365 F&O style),
// bukan diawali minus — memudahkan pembaca laporan langsung kenal saldo Kredit.
function fmtRp(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  if (n === 0) return '0.00'
  const formatted = Math.abs(n).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return n < 0 ? `(${formatted})` : formatted
}

function defaultDateRange(): { from: string; to: string } {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` }
}

export default function TrialBalancePage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const initRange = defaultDateRange()
  const [dateFrom, setDateFrom] = useState(initRange.from)
  const [dateTo, setDateTo]     = useState(initRange.to)

  const [data, setData]   = useState<TrialBalanceRow[]>([])
  const [grand, setGrand] = useState<GrandTotal | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [searched, setSearched] = useState(false)

  // Filter di sisi client atas data yang SUDAH dimuat — tidak memanggil backend lagi.
  const [filterText, setFilterText] = useState('')

  // Drilldown modal: klik angka opening/debit/kredit/closing -> lihat transaksi buku_besar terkait.
  const [drilldown, setDrilldown] = useState<{ akunKode: string; akunNama: string; mode: DrilldownMode } | null>(null)

  function openDrilldown(row: TrialBalanceRow, mode: DrilldownMode) {
    setDrilldown({ akunKode: row.akun_kode, akunNama: row.akun_nama, mode })
  }
  const filteredData = data.filter((r) => {
    const q = filterText.trim().toLowerCase()
    if (!q) return true
    return r.akun_kode.toLowerCase().includes(q) || r.akun_nama.toLowerCase().includes(q)
  })

  const runSearch = useCallback(async () => {
    if (!dateFrom || !dateTo) { setError('Tanggal dari & sampai wajib diisi.'); return }
    if (dateFrom > dateTo) { setError('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    if (!selectedCabang) { setError('Cabang wajib dipilih.'); return }

    setLoading(true); setError(null); setSearched(true)
    try {
      const body: Record<string, string> = { date_from: dateFrom, date_to: dateTo, cabang: selectedCabang }
      const r = await apiFetch<ApiListResponse>(API.trialBalanceList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError(r.message || 'Gagal memuat laporan.'); setData([]); setGrand(null) }
      else { setData(r.results ?? []); setGrand(r.grand ?? null) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setData([]); setGrand(null)
    } finally { setLoading(false) }
  }, [dateFrom, dateTo, selectedCabang])

  function handleReset() {
    const r = defaultDateRange()
    setDateFrom(r.from); setDateTo(r.to)
    setData([]); setGrand(null); setError(null); setSearched(false); setFilterText('')
  }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Accounting', href: '#' }, { label: 'Trial Balance' }]}
        title="Trial Balance"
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
              placeholder="Kode / nama akun..."
              style={{ zoom: '90%' }}
            />
          </>
        )}
      </Toolbar>

      {searched && (
        <div className="flex items-center justify-between px-1 py-1.5 text-[12px] text-gray-500 flex-shrink-0">
          <span>
            Periode: <span className="font-medium text-gray-700">{formatDate(dateFrom)} - {formatDate(dateTo)}</span>
            {filterText.trim() !== '' && (
              <>
                <span className="mx-2 text-gray-300">|</span>
                Menampilkan <span className="font-medium text-gray-700">{filteredData.length}</span> dari <span className="font-medium text-gray-700">{data.length}</span> akun
              </>
            )}
          </span>
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<TrialBalanceRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={searched ? filteredData : []}
          rowKey={(r) => r.akun_kode}
          emptyMessage={searched ? (filterText.trim() !== '' ? 'Tidak ada akun yang cocok dengan pencarian.' : 'Tidak ada data pada periode & cabang ini.') : 'Pilih periode & cabang, lalu klik "Cari" untuk menampilkan laporan.'}
          columns={[
            { key: 'akun_kode', header: 'Main Account', className: 'w-[130px]', cell: (r) => <span className="font-mono text-gray-700">{r.akun_kode}</span> },
            { key: 'akun_nama', header: 'Name', className: 'w-[260px]', cell: (r) => <span className="text-gray-800">{r.akun_nama}</span> },
            {
              key: 'opening', header: 'Opening Balance', className: 'w-[150px] text-right', align: 'right',
              cell: (r) => (
                <button
                  className="tabular-nums text-gray-700 hover:text-blue-600 hover:underline decoration-dotted underline-offset-2 disabled:no-underline disabled:hover:text-gray-700 disabled:cursor-default"
                  onClick={() => openDrilldown(r, 'opening')}
                  disabled={!r.opening}
                >
                  {fmtRp(r.opening)}
                </button>
              ),
            },
            {
              key: 'debit', header: 'Debit', className: 'w-[150px] text-right', align: 'right',
              cell: (r) => (
                <button
                  className="tabular-nums text-gray-700 hover:text-blue-600 hover:underline decoration-dotted underline-offset-2 disabled:no-underline disabled:hover:text-gray-700 disabled:cursor-default"
                  onClick={() => openDrilldown(r, 'debit')}
                  disabled={!r.debit}
                >
                  {fmtRp(r.debit)}
                </button>
              ),
            },
            {
              key: 'kredit', header: 'Credit', className: 'w-[150px] text-right', align: 'right',
              cell: (r) => (
                <button
                  className="tabular-nums text-gray-700 hover:text-blue-600 hover:underline decoration-dotted underline-offset-2 disabled:no-underline disabled:hover:text-gray-700 disabled:cursor-default"
                  onClick={() => openDrilldown(r, 'kredit')}
                  disabled={!r.kredit}
                >
                  {fmtRp(r.kredit)}
                </button>
              ),
            },
            {
              key: 'closing', header: 'Closing Balance', className: 'w-[150px] text-right', align: 'right',
              cell: (r) => (
                <button
                  className="tabular-nums font-semibold text-gray-900 hover:text-blue-600 hover:underline decoration-dotted underline-offset-2 disabled:no-underline disabled:hover:text-gray-900 disabled:cursor-default"
                  onClick={() => openDrilldown(r, 'all')}
                  disabled={!r.closing}
                >
                  {fmtRp(r.closing)}
                </button>
              ),
            },
          ]}
        />
      </div>

      {searched && grand && data.length > 0 && (
        <div className="flex items-center justify-end gap-6 px-3 py-2 border border-t-0 border-gray-200 rounded-b-lg bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
          <span>Total Debit: <span className="font-medium text-gray-800 font-mono">{fmtRp(grand.debit)}</span></span>
          <span>Total Credit: <span className="font-medium text-gray-800 font-mono">{fmtRp(grand.kredit)}</span></span>
          <span>Total Closing Balance: <span className="font-semibold text-gray-900 font-mono">{fmtRp(grand.closing)}</span></span>
        </div>
      )}

      {drilldown && (
        <TrialBalanceDetailModal
          open={!!drilldown}
          onClose={() => setDrilldown(null)}
          dateFrom={dateFrom}
          dateTo={dateTo}
          cabang={selectedCabang}
          akunKode={drilldown.akunKode}
          akunNama={drilldown.akunNama}
          mode={drilldown.mode}
        />
      )}
    </div>
  )
}
