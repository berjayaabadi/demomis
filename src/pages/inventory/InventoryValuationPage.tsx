import { useState, useCallback } from 'react'
import { toast } from 'sonner'
import { Search, RefreshCw, Download, Printer } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { PageHeader, Toolbar, ToolbarDivider, ToolbarGhostButton } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { SelectSearch, type SelectSearchOption } from '@/components/ui/select-search'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { formatDate } from '@/lib/date'

interface DetailRow {
  produk_id:   number
  produk_kode: string
  produk_nama: string
  gudang_kode: string
  gudang_nama: string
  kategori:    string
  qty:         number
  avg_cost:    number
  nilai:       number
}

interface GudangRow   { gudang_kode: string; gudang_nama: string; qty: number; nilai: number }
interface KategoriRow { kategori: string; qty: number; nilai: number }

interface ApiResponse {
  success: boolean
  message?: string
  as_of_date?: string
  detail: DetailRow[]
  by_gudang: GudangRow[]
  by_kategori: KategoriRow[]
  grand_total: number
}

interface GudangOption { value: string; label: string }

interface PrintCabang { cabang_nama: string | null; cabang_pt: string | null; cabang_alamat: string | null; cabang_kota: string | null; cabang_phone: string | null }
interface PrintDataResponse extends ApiResponse { cabang: PrintCabang | null }

function fmtNum(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

function escapeHtmlPrint(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function buildValuationPrintHtml(
  cabang: PrintCabang | null, cabangNama: string, asOfDate: string,
  view: ViewMode, rekapRows: (GudangRow | KategoriRow)[], grandTotal: number,
): string {
  const labelKolom = view === 'gudang' ? 'Gudang' : 'Kategori'
  const trs = rekapRows.map((r, i) => {
    const label = view === 'gudang' ? (r as GudangRow).gudang_nama : (r as KategoriRow).kategori
    return `
    <tr>
      <td style="border:1px solid #999;padding:4px 8px;text-align:center;">${i + 1}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(label)}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtNum(r.qty)}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtNum(r.nilai)}</td>
    </tr>`
  }).join('')

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Inventory Valuation Report</title>
<style>
  * { font-family: Arial, Helvetica, sans-serif; font-size: 12px; box-sizing: border-box; }
  body { margin: 24px; color: #111; }
  table { border-collapse: collapse; width: 100%; }
  h1 { text-align: center; font-size: 18px; margin: 0 0 16px; }
  .infobox { border: 1px solid #999; }
  .infobox td { border: 1px solid #999; padding: 6px 10px; vertical-align: top; }
  .green-head { background: #2e8b57; color: #fff; font-weight: bold; text-align: center; padding: 5px 8px; border: 1px solid #999; }
</style>
</head>
<body>
  <table style="margin-bottom:8px;">
    <tr>
      <td style="width:33%;"><img src="/logo-miracle.png" onerror="this.style.display='none'" style="height:40px;" /></td>
      <td style="width:34%;text-align:center;"><h1>INVENTORY VALUATION REPORT</h1></td>
      <td style="width:33%;"></td>
    </tr>
  </table>

  <table class="infobox" style="margin-bottom:-1px;">
    <tr>
      <td style="width:50%;">
        <div>Cabang :</div><br/>
        <b>${escapeHtmlPrint(cabang?.cabang_nama || cabangNama)}${cabang?.cabang_pt ? ' - ' + escapeHtmlPrint(cabang.cabang_pt) : ''}</b><br/>
        ${escapeHtmlPrint(cabang?.cabang_alamat || '')}<br/>
        ${escapeHtmlPrint(cabang?.cabang_kota || '')}<br/>
        Telp : ${escapeHtmlPrint(cabang?.cabang_phone || '')}
      </td>
      <td style="width:50%;">
        As of: <b>${escapeHtmlPrint(new Date(asOfDate).toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' }))}</b><br/>
        Rekap: ${escapeHtmlPrint(labelKolom)}<br/>
        Dicetak: ${new Date().toLocaleString('id-ID')}
      </td>
    </tr>
  </table>

  <table style="margin-top:8px;">
    <tr>
      <td class="green-head" style="width:6%;">No</td>
      <td class="green-head" style="width:44%;">${escapeHtmlPrint(labelKolom)}</td>
      <td class="green-head" style="width:20%;">Total Qty</td>
      <td class="green-head" style="width:30%;">Nilai Persediaan</td>
    </tr>
    ${trs}
    <tr>
      <td colspan="3" style="border:1px solid #999;padding:5px 8px;text-align:right;font-weight:bold;">GRAND TOTAL</td>
      <td style="border:1px solid #999;padding:5px 8px;text-align:right;font-weight:bold;white-space:nowrap;">${fmtNum(grandTotal)}</td>
    </tr>
  </table>

  <script>window.onload = () => { window.print(); };</script>
</body></html>`
}

function todayISO(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

type ViewMode = 'gudang' | 'kategori'

export default function InventoryValuationPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [asOfDate, setAsOfDate] = useState(todayISO())

  const [gudangId, setGudangId] = useState('')
  const [gudangOpts, setGudangOpts] = useState<GudangOption[]>([])
  const [groupId, setGroupId] = useState('')
  const [groupOpts, setGroupOpts] = useState<SelectSearchOption[]>([])

  const [view, setView] = useState<ViewMode>('gudang')
  const [expanded, setExpanded] = useState<string | null>(null)

  const [detail, setDetail]         = useState<DetailRow[]>([])
  const [byGudang, setByGudang]     = useState<GudangRow[]>([])
  const [byKategori, setByKategori] = useState<KategoriRow[]>([])
  const [grandTotal, setGrandTotal] = useState(0)

  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState<string | null>(null)
  const [searched, setSearched] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [printing, setPrinting]   = useState(false)

  const searchGudang = useCallback(async (q: string) => {
    if (!q.trim()) { setGudangOpts([]); return }
    try {
      const r = await apiFetch<{ success: boolean; results: GudangOption[] }>(
        API.mutasiProdukGudangDropdown + `?cabang=${encodeURIComponent(selectedCabang)}`
      )
      if (r.success) {
        const lower = q.toLowerCase()
        setGudangOpts((r.results ?? []).filter((o) => o.label.toLowerCase().includes(lower)))
      }
    } catch { setGudangOpts([]) }
  }, [selectedCabang])

  const searchGroup = useCallback(async (q: string) => {
    try {
      const r = await apiFetch<{ success: boolean; results: { group_id: number; group_kode: string; group_nama: string }[] }>(
        API.produkGroupList, { method: 'POST', body: toFormBody({ query: q, limit: '30' }) }
      )
      if (r.success) setGroupOpts((r.results ?? []).map((g) => ({ value: String(g.group_id), label: `${g.group_kode} — ${g.group_nama}` })))
    } catch { setGroupOpts([]) }
  }, [])

  const runSearch = useCallback(async () => {
    if (!asOfDate) { setError('Tanggal (as of) wajib diisi.'); return }
    if (!selectedCabang) { setError('Cabang wajib dipilih.'); return }

    setLoading(true); setError(null); setSearched(true); setExpanded(null)
    try {
      const body: Record<string, string> = { as_of_date: asOfDate, cabang: selectedCabang }
      if (gudangId) body.gudang = gudangId
      if (groupId)  body.produk_group = groupId
      const r = await apiFetch<ApiResponse>(API.inventoryValuationList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) {
        setError(r.message || 'Gagal memuat laporan.')
        setDetail([]); setByGudang([]); setByKategori([]); setGrandTotal(0)
      } else {
        setDetail(r.detail ?? [])
        setByGudang(r.by_gudang ?? [])
        setByKategori(r.by_kategori ?? [])
        setGrandTotal(r.grand_total ?? 0)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setDetail([]); setByGudang([]); setByKategori([]); setGrandTotal(0)
    } finally { setLoading(false) }
  }, [asOfDate, selectedCabang, gudangId, groupId])

  function handleReset() {
    setAsOfDate(todayISO())
    setGudangId(''); setGudangOpts([])
    setGroupId(''); setGroupOpts([])
    setDetail([]); setByGudang([]); setByKategori([]); setGrandTotal(0)
    setSearched(false); setError(null); setExpanded(null)
  }

  const rekapRows: (GudangRow | KategoriRow)[] = view === 'gudang' ? byGudang : byKategori
  const detailFor = (key: string) => detail.filter((d) => (view === 'gudang' ? d.gudang_kode === key : d.kategori === key))

  // Export detail (per produk+gudang) sbg CSV — ini yg dibutuhkan untuk
  // dicocokkan ke GL, bukan baris rekap yg sudah teragregasi di layar.
  async function runExport() {
    if (!asOfDate || !selectedCabang) return
    setExporting(true)
    try {
      const body: Record<string, string> = { as_of_date: asOfDate, cabang: selectedCabang }
      if (gudangId) body.gudang = gudangId
      if (groupId)  body.produk_group = groupId
      const r = await apiFetch<ApiResponse & { total?: number; truncated?: boolean }>(API.inventoryValuationExport, { method: 'POST', body: toFormBody(body) })
      if (!r.success || !r.detail?.length) { toast.error(r.message || 'Tidak ada data untuk diekspor.'); return }

      const kolom: [keyof DetailRow, string][] = [
        ['produk_kode', 'Kode Produk'], ['produk_nama', 'Nama Produk'],
        ['gudang_kode', 'Kode Gudang'], ['gudang_nama', 'Nama Gudang'], ['kategori', 'Kategori'],
        ['qty', 'Qty'], ['avg_cost', 'Avg Cost'], ['nilai', 'Nilai'],
      ]
      const esc = (v: unknown) => {
        const s = v === null || v === undefined ? '' : String(v)
        return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
      }
      const numCols = new Set(['qty', 'avg_cost', 'nilai'])
      const baris = [
        kolom.map((k) => esc(k[1])).join(';'),
        ...r.detail.map((row) => kolom.map((k) => {
          const v = row[k[0]]
          return numCols.has(k[0]) ? esc(String(v ?? '').replace('.', ',')) : esc(v)
        }).join(';')),
      ]
      const blob = new Blob([String.fromCharCode(0xFEFF) + baris.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `inventory_valuation_${asOfDate}.csv`
      a.click()
      URL.revokeObjectURL(url)

      toast.success(`${r.detail.length} baris diekspor.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengekspor.')
    } finally {
      setExporting(false)
    }
  }

  async function runPrint() {
    if (!asOfDate || !selectedCabang) return
    setPrinting(true)
    try {
      const params = new URLSearchParams({ as_of_date: asOfDate, cabang: selectedCabang })
      if (gudangId) params.set('gudang', gudangId)
      if (groupId)  params.set('produk_group', groupId)
      const r = await apiFetch<PrintDataResponse>(`${API.inventoryValuationPrintData}?${params.toString()}`)
      if (!r.success) { toast.error(r.message || 'Gagal memuat data cetak.'); return }
      const rows = view === 'gudang' ? (r.by_gudang ?? []) : (r.by_kategori ?? [])
      const html = buildValuationPrintHtml(r.cabang, selectedCabangNama, asOfDate, view, rows, r.grand_total ?? 0)
      const win = window.open('', '_blank')
      if (!win) { toast.error('Popup diblokir browser. Izinkan popup untuk mencetak.'); return }
      win.document.open()
      win.document.write(html)
      win.document.close()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal mencetak.')
    } finally {
      setPrinting(false)
    }
  }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Inventory Valuation' }]}
        title="Inventory Valuation Report"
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
        <div className="w-[200px]" style={{ zoom: '90%' }}>
          <SelectSearch
            value={gudangId}
            options={gudangOpts}
            onChange={setGudangId}
            onSearch={searchGudang}
            placeholder="Semua Gudang"
            searchPlaceholder="Cari gudang..."
          />
        </div>
        <div className="w-[220px]" style={{ zoom: '90%' }}>
          <SelectSearch
            value={groupId}
            options={groupOpts}
            onChange={setGroupId}
            onSearch={searchGroup}
            placeholder="Semua Kategori"
            searchPlaceholder="Cari kategori/group..."
          />
        </div>
        <ToolbarDivider />
        <Button size="sm" icon={<Search className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={runSearch} disabled={loading} style={{ zoom: '90%' }}>
          {loading ? 'Menghitung...' : 'Cari'}
        </Button>
        <Button variant="outline" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={handleReset} style={{ zoom: '90%' }}>
          Reset
        </Button>
        <ToolbarDivider />
        <ToolbarGhostButton
          icon={<Download className="w-3.5 h-3.5 text-gray-500" />}
          onClick={runExport}
          disabled={exporting || !detail.length}
          title="Export detail (per produk+gudang) ke Excel (CSV)"
        >
          <span className="hidden sm:inline">Export</span>
        </ToolbarGhostButton>
        <ToolbarGhostButton
          icon={<Printer className="w-3.5 h-3.5 text-gray-500" />}
          onClick={runPrint}
          disabled={printing || !rekapRows.length}
          title="Cetak rekap sesuai tampilan aktif (Per Gudang / Per Kategori)"
        >
          <span className="hidden sm:inline">Cetak</span>
        </ToolbarGhostButton>
      </Toolbar>

      {searched && (
        <div className="flex items-center justify-between px-1 py-1.5 text-[12px] text-gray-500 flex-shrink-0">
          <span>
            As of: <span className="font-medium text-gray-700">{formatDate(asOfDate)}</span>
            <span className="mx-2 text-gray-300">|</span>
            Gudang: <span className="font-medium text-gray-700">{gudangOpts.find((o) => o.value === gudangId)?.label ?? 'Semua'}</span>
            <span className="mx-2 text-gray-300">|</span>
            Kategori: <span className="font-medium text-gray-700">{groupOpts.find((o) => o.value === groupId)?.label ?? 'Semua'}</span>
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => { setView('gudang'); setExpanded(null) }}
              className={cn('px-3 py-1 rounded text-[12px] font-medium transition-colors', view === 'gudang' ? 'bg-brand-50 text-brand-600' : 'text-gray-500 hover:bg-gray-50')}
            >
              Per Gudang
            </button>
            <button
              type="button"
              onClick={() => { setView('kategori'); setExpanded(null) }}
              className={cn('px-3 py-1 rounded text-[12px] font-medium transition-colors', view === 'kategori' ? 'bg-brand-50 text-brand-600' : 'text-gray-500 hover:bg-gray-50')}
            >
              Per Kategori
            </button>
          </div>
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0 overflow-y-auto">
        <DataTable<GudangRow | KategoriRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={searched ? rekapRows : []}
          rowKey={(r) => view === 'gudang' ? (r as GudangRow).gudang_kode : (r as KategoriRow).kategori}
          emptyMessage={searched ? 'Tidak ada persediaan pada tanggal & filter ini.' : 'Pilih tanggal & cabang, lalu klik "Cari" untuk menampilkan laporan.'}
          onRowClick={(r) => {
            const key = view === 'gudang' ? (r as GudangRow).gudang_kode : (r as KategoriRow).kategori
            setExpanded((prev) => (prev === key ? null : key))
          }}
          columns={
            view === 'gudang'
              ? [
                  { key: 'gudang_nama', header: 'Gudang', cell: (r) => <span className="font-medium text-gray-800">{(r as GudangRow).gudang_nama}</span> },
                  { key: 'qty', header: 'Total Qty', className: 'w-[130px]', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.qty)}</span> },
                  { key: 'nilai', header: 'Nilai Persediaan', className: 'w-[180px]', align: 'right', cell: (r) => <span className="tabular-nums font-semibold text-gray-900">{fmtNum(r.nilai)}</span> },
                ]
              : [
                  { key: 'kategori', header: 'Kategori', cell: (r) => <span className="font-medium text-gray-800">{(r as KategoriRow).kategori}</span> },
                  { key: 'qty', header: 'Total Qty', className: 'w-[130px]', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.qty)}</span> },
                  { key: 'nilai', header: 'Nilai Persediaan', className: 'w-[180px]', align: 'right', cell: (r) => <span className="tabular-nums font-semibold text-gray-900">{fmtNum(r.nilai)}</span> },
                ]
          }
        />

        {searched && expanded && (
          <div className="border border-t-0 border-gray-200 rounded-b-lg bg-gray-50/60 flex-shrink-0">
            <div className="px-3 py-1.5 text-[11px] font-medium text-gray-500 border-b border-gray-200">
              Detail — {expanded}
            </div>
            <DataTable<DetailRow>
              className="border-0"
              rowHeight={TABLE_ROW_HEIGHT}
              fontSize={TABLE_FONT_SIZE}
              loading={false}
              error={null}
              data={detailFor(expanded)}
              rowKey={(r) => `${r.produk_id}_${r.gudang_kode}`}
              columns={[
                {
                  key: 'produk', header: 'Produk', className: 'w-[260px]',
                  cell: (r) => (
                    <div className="leading-tight">
                      <div className="text-gray-800">{r.produk_nama}</div>
                      <div className="text-[11px] font-mono text-gray-400">{r.produk_kode}</div>
                    </div>
                  ),
                },
                ...(view === 'kategori'
                  ? [{ key: 'gudang_nama', header: 'Gudang', className: 'w-[150px]', cell: (r: DetailRow) => <span className="text-gray-600">{r.gudang_nama}</span> }]
                  : [{ key: 'kategori', header: 'Kategori', className: 'w-[150px]', cell: (r: DetailRow) => <span className="text-gray-600">{r.kategori}</span> }]
                ),
                { key: 'qty', header: 'Qty', className: 'w-[100px]', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.qty)}</span> },
                { key: 'avg_cost', header: 'Avg Cost', className: 'w-[120px]', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.avg_cost)}</span> },
                { key: 'nilai', header: 'Nilai', className: 'w-[140px]', align: 'right', cell: (r) => <span className="tabular-nums font-medium text-gray-900">{fmtNum(r.nilai)}</span> },
              ]}
            />
          </div>
        )}
      </div>

      {searched && rekapRows.length > 0 && (
        <div className="flex items-center justify-end gap-6 px-3 py-2.5 border border-t-0 border-gray-200 rounded-b-lg bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
          <span>Baris: <span className="font-medium text-gray-800">{rekapRows.length}</span></span>
          <span className="text-[13px]">Grand Total Nilai Persediaan: <span className="font-semibold text-gray-900 font-mono">{fmtNum(grandTotal)}</span></span>
        </div>
      )}
    </div>
  )
}
