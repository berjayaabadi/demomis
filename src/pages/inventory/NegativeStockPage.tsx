import { useState, useCallback, useEffect } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Search, Download, Printer } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDateTime } from '@/lib/date'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarSearch, ToolbarGhostButton, ToolbarDivider } from '@/components/ui/page-layout'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'

interface NegativeStockRow {
  stok_id:          string
  stok_produk:      string
  produk_kode:      string
  produk_nama:      string
  stok_gudang:      string
  gudang_nama:      string | null
  satuan_nama:      string | null
  stok_jumlah:      number | string | null
  stok_reserved:    number | string | null
  stok_available:   number | string | null
  stok_cabang:      string
  stok_date_update: string | null
}

interface Summary { jumlah_produk_negatif: number; total_qty_negatif: number }

interface ApiResponse { success: boolean; message?: string; total: number; results: NegativeStockRow[]; summary?: Summary }
interface ExportResponse { success: boolean; message?: string; total: number; truncated: boolean; results: NegativeStockRow[] }
interface PrintCabang { cabang_nama: string | null; cabang_pt: string | null; cabang_alamat: string | null; cabang_kota: string | null; cabang_phone: string | null }
interface PrintDataResponse { success: boolean; message?: string; cabang: PrintCabang | null; results: NegativeStockRow[] }

function fmtNum(v: number | string | null | undefined) {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

function escapeHtmlPrint(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function buildNegativeStockPrintHtml(cabang: PrintCabang | null, cabangNama: string, rows: NegativeStockRow[]): string {
  const trs = rows.map((r, i) => `
    <tr>
      <td style="border:1px solid #999;padding:4px 8px;text-align:center;">${i + 1}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(r.produk_kode || '')} — ${escapeHtmlPrint(r.produk_nama || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(r.gudang_nama || r.stok_gudang || '-')}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtNum(r.stok_jumlah)}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtNum(r.stok_reserved)}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtNum(r.stok_available)}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(r.satuan_nama || '-')}</td>
    </tr>`).join('')

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Negative Stock Report</title>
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
      <td style="width:34%;text-align:center;"><h1>NEGATIVE STOCK REPORT</h1></td>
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
        Dicetak: ${new Date().toLocaleString('id-ID')}<br/>
        Total baris: ${rows.length}
      </td>
    </tr>
  </table>

  <table style="margin-top:8px;">
    <tr>
      <td class="green-head" style="width:4%;">No</td>
      <td class="green-head" style="width:30%;">Produk</td>
      <td class="green-head" style="width:16%;">Gudang</td>
      <td class="green-head" style="width:12%;">Physical</td>
      <td class="green-head" style="width:12%;">Reserved</td>
      <td class="green-head" style="width:12%;">Available</td>
      <td class="green-head" style="width:9%;">Satuan</td>
    </tr>
    ${trs}
  </table>

  <script>window.onload = () => { window.print(); };</script>
</body></html>`
}

export default function NegativeStockPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [data, setData]   = useState<NegativeStockRow[]>([])
  const [total, setTotal] = useState(0)
  const [summary, setSummary] = useState<Summary>({ jumlah_produk_negatif: 0, total_qty_negatif: 0 })
  const [page, setPage]   = useState(1)
  const limit = 30

  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [printing, setPrinting]   = useState(false)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')

  const fetchData = useCallback(async (pg: number, cab: string, q: string) => {
    if (!cab) return
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = {
        start:  String((pg - 1) * limit),
        limit:  String(limit),
        cabang: cab,
      }
      if (q) body.query = q
      const r = await apiFetch<ApiResponse>(API.negativeStockList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) {
        setError(r.message || 'Gagal memuat data.')
        setData([]); setTotal(0); setSummary({ jumlah_produk_negatif: 0, total_qty_negatif: 0 })
      } else {
        setData(r.results ?? [])
        setTotal(r.total ?? 0)
        setSummary(r.summary ?? { jumlah_produk_negatif: 0, total_qty_negatif: 0 })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setData([]); setTotal(0); setSummary({ jumlah_produk_negatif: 0, total_qty_negatif: 0 })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData(page, selectedCabang, search)
  }, [fetchData, page, selectedCabang, search])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset()  { setSearchInput(''); setSearch(''); setPage(1) }

  // Export CSV dengan BOM UTF-8 — dibuka langsung oleh Excel tanpa perlu
  // library tambahan di frontend, mengikuti filter yang sedang aktif di layar.
  async function runExport() {
    if (!selectedCabang) return
    setExporting(true)
    try {
      const body: Record<string, string> = { cabang: selectedCabang }
      if (search) body.query = search
      const r = await apiFetch<ExportResponse>(API.negativeStockExport, { method: 'POST', body: toFormBody(body) })
      if (!r.success || !r.results?.length) { toast.error(r.message || 'Tidak ada data untuk diekspor.'); return }

      const kolom: [keyof NegativeStockRow, string][] = [
        ['produk_kode', 'Kode Produk'], ['produk_nama', 'Nama Produk'],
        ['stok_gudang', 'Kode Gudang'], ['gudang_nama', 'Nama Gudang'],
        ['stok_jumlah', 'Physical'], ['stok_reserved', 'Reserved'], ['stok_available', 'Available'],
        ['satuan_nama', 'Satuan'], ['stok_date_update', 'Update Terakhir'],
      ]
      const esc = (v: unknown) => {
        const s = v === null || v === undefined ? '' : String(v)
        return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
      }
      const numCols = new Set(['stok_jumlah', 'stok_reserved', 'stok_available'])
      const baris = [
        kolom.map((k) => esc(k[1])).join(';'),
        ...r.results.map((row) => kolom.map((k) => {
          const v = row[k[0]]
          // Koma desimal supaya Excel lokal Indonesia membacanya sebagai angka
          return numCols.has(k[0]) ? esc(String(v ?? '').replace('.', ',')) : esc(v)
        }).join(';')),
      ]
      const blob = new Blob([String.fromCharCode(0xFEFF) + baris.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `negative_stock_${new Date().toISOString().slice(0, 10)}.csv`
      a.click()
      URL.revokeObjectURL(url)

      toast.success(`${r.total} baris diekspor.${r.truncated ? ' Dibatasi 10.000 baris pertama — persempit filter untuk data lengkap.' : ''}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengekspor.')
    } finally {
      setExporting(false)
    }
  }

  async function runPrint() {
    if (!selectedCabang) return
    setPrinting(true)
    try {
      const params = new URLSearchParams({ cabang: selectedCabang })
      if (search) params.set('query', search)
      const r = await apiFetch<PrintDataResponse>(`${API.negativeStockPrintData}?${params.toString()}`)
      if (!r.success) { toast.error(r.message || 'Gagal memuat data cetak.'); return }
      const html = buildNegativeStockPrintHtml(r.cabang, selectedCabangNama, r.results ?? [])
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
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Negative Stock' }]}
        title="Negative Stock Report"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={(kode) => { setSelectedCabang(kode); setPage(1) }}
          />
        }
      />

      <Toolbar className="border-gray-300">
        <ToolbarSearch
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          placeholder="Cari nama / kode / gudang..."
        />
        <ToolbarGhostButton
          icon={<Search className="w-3.5 h-3.5 text-gray-500" />}
          onClick={handleSearch}
        />
        <ToolbarGhostButton
          icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}
          onClick={handleReset}
        >
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton
          icon={<Download className="w-3.5 h-3.5 text-gray-500" />}
          onClick={runExport}
          disabled={exporting || !data.length}
          title="Export ke Excel (CSV) sesuai filter aktif"
        >
          <span className="hidden sm:inline">Export</span>
        </ToolbarGhostButton>
        <ToolbarGhostButton
          icon={<Printer className="w-3.5 h-3.5 text-gray-500" />}
          onClick={runPrint}
          disabled={printing || !data.length}
          title="Cetak sesuai filter aktif"
        >
          <span className="hidden sm:inline">Cetak</span>
        </ToolbarGhostButton>
        <ToolbarDivider />
        <span className="text-[12px] text-gray-500">
          {summary.jumlah_produk_negatif > 0 ? (
            <>
              <span className="font-semibold text-red-600">{summary.jumlah_produk_negatif}</span> baris stok minus
              <span className="mx-1.5 text-gray-300">|</span>
              Total qty: <span className="font-semibold text-red-600">{fmtNum(summary.total_qty_negatif)}</span>
            </>
          ) : !loading && 'Tidak ada stok minus untuk cabang ini.'}
        </span>
      </Toolbar>

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<NegativeStockRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.stok_id}
          emptyMessage="Tidak ada produk dengan stok minus."
          columns={[
            {
              key: 'produk_kode',
              header: 'Kode Produk',
              className: 'w-[120px]',
              cell: (r) => <span className="text-brand-600 font-medium text-xs">{r.produk_kode || '-'}</span>,
            },
            {
              key: 'produk_nama',
              header: 'Nama Produk',
              cell: (r) => <span className="font-medium">{r.produk_nama || '-'}</span>,
            },
            {
              key: 'stok_gudang',
              header: 'Gudang',
              className: 'w-[160px]',
              cell: (r) => <span className="text-gray-700">{r.gudang_nama || r.stok_gudang || '-'}</span>,
            },
            {
              key: 'stok_jumlah',
              header: 'Physical',
              className: 'w-[90px]',
              align: 'right',
              cell: (r) => <span className="font-semibold text-red-600 tabular-nums">{fmtNum(r.stok_jumlah)}</span>,
            },
            {
              key: 'stok_reserved',
              header: 'Reserved',
              className: 'w-[90px]',
              align: 'right',
              cell: (r) => {
                const v = parseFloat(String(r.stok_reserved ?? 0))
                return <span className={cn('font-medium tabular-nums', v > 0 ? 'text-orange-600' : 'text-gray-400')}>{fmtNum(r.stok_reserved)}</span>
              },
            },
            {
              key: 'stok_available',
              header: 'Available',
              className: 'w-[90px]',
              align: 'right',
              cell: (r) => <span className="font-semibold text-red-600 tabular-nums">{fmtNum(r.stok_available)}</span>,
            },
            {
              key: 'satuan_nama',
              header: 'Satuan',
              className: 'w-[90px]',
              cell: (r) => <span className="text-gray-600">{r.satuan_nama || '-'}</span>,
            },
            {
              key: 'stok_date_update',
              header: 'Update Terakhir',
              className: 'w-[140px]',
              cell: (r) => <span className="text-gray-400 text-xs">{formatDateTime(r.stok_date_update)}</span>,
            },
          ]}
        />
      </div>

      <Pagination
        page={page}
        total={total}
        limit={limit}
        loading={loading}
        onPageChange={setPage}
        onRefresh={() => fetchData(page, selectedCabang, search)}
      />

    </div>
  )
}
