import { useState, useCallback } from 'react'
import { toast } from 'sonner'
import { Search, RefreshCw, Download, ChevronDown } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { PageHeader, Toolbar, ToolbarDivider, ToolbarGhostButton } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { TABLE_FONT_SIZE, TABLE_ROW_HEIGHT, TABLE_HEADER_HEIGHT } from '@/components/ui/data-table'

// ─── CategorySalesReportPage ────────────────────────────────────────────────
// Rekap penjualan hulu-ke-hilir: Category -> Group (2 level asli di sistem
// ini — meniru layout "Category sales report" AX D365). Baris Category bisa
// di-collapse/expand; baris Group tampil sebagai anak di dalamnya. Setiap
// baris (Category maupun Group) sudah berupa agregat qty/sales/COGS/margin
// dari backend, jadi frontend tinggal render tree-nya.

interface AggRow {
  name:       string
  qty:        number
  sales:      number
  cogs:       number
  margin:     number
  margin_pct: number
}

interface CategoryRow extends AggRow {
  groups: AggRow[]
}

interface ApiResponse {
  success:  boolean
  message?: string
  results:  CategoryRow[]
  grand:    AggRow
}

function fmtRp(n: number | null | undefined): string {
  if (n == null) return '-'
  return n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function fmtQty(n: number | null | undefined): string {
  if (n == null) return '-'
  return n.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

function fmtPct(n: number | null | undefined): string {
  if (n == null) return '-'
  return `${n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
}

function todayISO(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function firstOfMonthISO(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

export default function CategorySalesReportPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [dateFrom, setDateFrom] = useState(firstOfMonthISO())
  const [dateTo, setDateTo]     = useState(todayISO())

  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [grand, setGrand]           = useState<AggRow | null>(null)
  const [collapsed, setCollapsed]   = useState<Set<string>>(new Set())

  const [loading, setLoading]     = useState(false)
  const [error, setError]         = useState<string | null>(null)
  const [searched, setSearched]   = useState(false)
  const [exporting, setExporting] = useState(false)

  const buildBody = useCallback((): Record<string, string> => (
    { cabang: selectedCabang, date_from: dateFrom, date_to: dateTo }
  ), [selectedCabang, dateFrom, dateTo])

  const runSearch = useCallback(async () => {
    if (!dateFrom || !dateTo) { setError('Tanggal dari & sampai wajib diisi.'); return }
    if (dateFrom > dateTo) { setError('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    if (!selectedCabang) { setError('Cabang wajib dipilih.'); return }

    setLoading(true); setError(null); setSearched(true)
    try {
      const r = await apiFetch<ApiResponse>(API.categorySalesReportList, { method: 'POST', body: toFormBody(buildBody()) })
      if (!r.success) {
        setError(r.message || 'Gagal memuat laporan.')
        setCategories([]); setGrand(null)
      } else {
        setCategories(r.results ?? [])
        setGrand(r.grand ?? null)
        setCollapsed(new Set())
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setCategories([]); setGrand(null)
    } finally { setLoading(false) }
  }, [dateFrom, dateTo, selectedCabang, buildBody])

  function handleReset() {
    setDateFrom(firstOfMonthISO()); setDateTo(todayISO())
    setCategories([]); setGrand(null); setCollapsed(new Set())
    setSearched(false); setError(null)
  }

  function toggleCollapse(name: string) {
    setCollapsed(prev => {
      const next = new Set(prev)
      next.has(name) ? next.delete(name) : next.add(name)
      return next
    })
  }

  function collapseAll() { setCollapsed(new Set(categories.map(c => c.name))) }
  function expandAll() { setCollapsed(new Set()) }

  async function runExport() {
    if (!selectedCabang || !dateFrom || !dateTo) return
    setExporting(true)
    try {
      const r = await apiFetch<ApiResponse>(API.categorySalesReportExport, { method: 'POST', body: toFormBody(buildBody()) })
      if (!r.success) { toast.error(r.message || 'Gagal mengekspor.'); return }
      if (!r.results?.length) { toast.error('Tidak ada data untuk diekspor.'); return }

      const esc = (v: unknown) => {
        const s = v === null || v === undefined ? '' : String(v)
        return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
      }
      const num = (v: number) => esc(String(v ?? 0).replace('.', ','))

      const header = ['Category name', 'Group', 'Quantity', 'Sales amount', 'COGS', 'Gross profit margin', 'Margin percentage']
      const baris: string[] = []
      for (const cat of r.results) {
        baris.push([esc(cat.name), '', num(cat.qty), num(cat.sales), num(cat.cogs), num(cat.margin), num(cat.margin_pct)].join(';'))
        for (const grp of cat.groups) {
          baris.push([esc(cat.name), esc(grp.name), num(grp.qty), num(grp.sales), num(grp.cogs), num(grp.margin), num(grp.margin_pct)].join(';'))
        }
      }

      const csv = [header.map(esc).join(';'), ...baris].join('\r\n')
      const blob = new Blob([String.fromCharCode(0xFEFF) + csv], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `category_sales_report_${selectedCabang}_${dateFrom}_${dateTo}.csv`
      a.click()
      URL.revokeObjectURL(url)

      toast.success(`${r.results.length} kategori diekspor.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengekspor.')
    } finally { setExporting(false) }
  }

  const hasData = categories.length > 0

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Report', href: '#' }, { label: 'Category Sales Report' }]}
        title="Category Sales Report"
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
        <ToolbarDivider />
        <ToolbarGhostButton
          icon={<Download className="w-3.5 h-3.5 text-gray-500" />}
          onClick={runExport}
          disabled={exporting || !hasData}
          title="Export ke Excel (CSV)"
        >
          <span className="hidden sm:inline">Export</span>
        </ToolbarGhostButton>
        {hasData && (
          <>
            <ToolbarDivider />
            <button className="text-xs text-gray-500 hover:text-gray-700 px-1" onClick={collapseAll}>Tutup Semua</button>
            <button className="text-xs text-gray-500 hover:text-gray-700 px-1" onClick={expandAll}>Buka Semua</button>
          </>
        )}
      </Toolbar>

      {searched && (
        <div className="flex items-center justify-between px-1 py-1.5 text-[12px] text-gray-500 flex-shrink-0">
          <span>
            Periode: <span className="font-medium text-gray-700">{dateFrom} — {dateTo}</span>
          </span>
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 min-w-0 overflow-auto scrollbar-thin flex flex-col border border-gray-200 rounded-lg bg-white">
        <table className="w-full border-collapse" style={{ minWidth: 760, fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
          <thead className="sticky top-0 z-10 bg-white border-b border-gray-200">
            <tr style={{ height: TABLE_HEADER_HEIGHT }}>
              <th className="px-3 text-left font-semibold text-gray-600">Category name</th>
              <th className="px-3 text-right font-semibold text-gray-600 w-[110px]">Quantity</th>
              <th className="px-3 text-right font-semibold text-gray-600 w-[160px]">Sales amount</th>
              <th className="px-3 text-right font-semibold text-gray-600 w-[150px]">COGS</th>
              <th className="px-3 text-right font-semibold text-gray-600 w-[160px]">Gross profit margin</th>
              <th className="px-3 text-right font-semibold text-gray-600 w-[130px]">Margin percentage</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} className="text-center py-16 text-gray-400 text-sm">Memuat data...</td></tr>
            ) : !searched ? (
              <tr><td colSpan={6} className="text-center py-16 text-gray-400 text-sm">Pilih periode &amp; cabang, lalu klik "Cari" untuk menampilkan laporan.</td></tr>
            ) : error ? (
              <tr><td colSpan={6} className="text-center py-16 text-red-500 text-sm">{error}</td></tr>
            ) : !hasData ? (
              <tr><td colSpan={6} className="text-center py-16 text-gray-400 text-sm">Tidak ada penjualan pada periode &amp; cabang ini.</td></tr>
            ) : (
              categories.map(cat => {
                const isCollapsed = collapsed.has(cat.name)
                return (
                  <>
                    <tr key={`hdr-${cat.name}`}
                      style={{ height: TABLE_ROW_HEIGHT }}
                      className="bg-blue-50 border-t border-blue-200 cursor-pointer select-none hover:bg-blue-100 transition-colors"
                      onClick={() => toggleCollapse(cat.name)}>
                      <td className="px-3">
                        <span className="inline-flex items-center gap-1 text-blue-700 font-semibold">
                          <ChevronDown
                            size={13}
                            className={`transition-transform duration-200 ease-out ${isCollapsed ? '-rotate-90' : 'rotate-0'}`}
                          />
                          {cat.name}
                        </span>
                      </td>
                      <td className="px-3 text-right font-mono font-semibold text-blue-700">{fmtQty(cat.qty)}</td>
                      <td className="px-3 text-right font-mono font-semibold text-blue-700">{fmtRp(cat.sales)}</td>
                      <td className="px-3 text-right font-mono font-semibold text-blue-700">{fmtRp(cat.cogs)}</td>
                      <td className="px-3 text-right font-mono font-semibold text-blue-700">{fmtRp(cat.margin)}</td>
                      <td className="px-3 text-right font-mono font-semibold text-blue-700">{fmtPct(cat.margin_pct)}</td>
                    </tr>

                    <tr key={`body-${cat.name}`}>
                      <td colSpan={6} className="p-0 border-b-2 border-gray-200">
                        <div
                          className="grid transition-[grid-template-rows] duration-200 ease-out"
                          style={{ gridTemplateRows: isCollapsed ? '0fr' : '1fr' }}>
                          <div className="overflow-hidden min-h-0">
                            <table className="w-full border-collapse" style={{ tableLayout: 'fixed', fontSize: TABLE_FONT_SIZE }}>
                              <colgroup>
                                <col />
                                <col style={{ width: 110 }} />
                                <col style={{ width: 160 }} />
                                <col style={{ width: 150 }} />
                                <col style={{ width: 160 }} />
                                <col style={{ width: 130 }} />
                              </colgroup>
                              <tbody>
                                {cat.groups.map(grp => (
                                  <tr key={`${cat.name}-${grp.name}`}
                                    style={{ height: TABLE_ROW_HEIGHT }}
                                    className="border-b border-gray-100 hover:bg-gray-50/60 transition-colors">
                                    <td className="pl-8 pr-3 text-gray-700">{grp.name}</td>
                                    <td className="px-3 text-right font-mono text-gray-700">{fmtQty(grp.qty)}</td>
                                    <td className="px-3 text-right font-mono text-gray-700">{fmtRp(grp.sales)}</td>
                                    <td className="px-3 text-right font-mono text-gray-700">{fmtRp(grp.cogs)}</td>
                                    <td className="px-3 text-right font-mono text-gray-700">{fmtRp(grp.margin)}</td>
                                    <td className="px-3 text-right font-mono text-gray-700">{fmtPct(grp.margin_pct)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </td>
                    </tr>
                  </>
                )
              })
            )}
          </tbody>
          {searched && grand && hasData && (
            <tfoot className="sticky bottom-0 bg-gray-50 border-t-2 border-gray-300">
              <tr style={{ height: TABLE_ROW_HEIGHT }}>
                <td className="px-3 font-semibold text-gray-800">Grand Total</td>
                <td className="px-3 text-right font-mono font-semibold text-gray-800">{fmtQty(grand.qty)}</td>
                <td className="px-3 text-right font-mono font-semibold text-gray-800">{fmtRp(grand.sales)}</td>
                <td className="px-3 text-right font-mono font-semibold text-gray-800">{fmtRp(grand.cogs)}</td>
                <td className="px-3 text-right font-mono font-semibold text-gray-800">{fmtRp(grand.margin)}</td>
                <td className="px-3 text-right font-mono font-semibold text-gray-800">{fmtPct(grand.margin_pct)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  )
}
