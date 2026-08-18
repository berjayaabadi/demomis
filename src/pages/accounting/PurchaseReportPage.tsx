import { useState, useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import { Search, RefreshCw, Download, Printer } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { PageHeader, Toolbar, ToolbarDivider, ToolbarGhostButton, ToolbarSearch } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { formatDate } from '@/lib/date'

// ─── PurchaseReportPage ─────────────────────────────────────────────────────
// Laporan penerimaan barang (goods receipt) per item, lintas semua vendor &
// PO pada satu cabang & rentang tanggal, lengkap dengan info invoice &
// pembayaran (bila sudah ada). Retur dicatat di tabel penerimaan yang sama
// (qty & nominal negatif, order_type = 'Returned Order') — parameter
// "Include retur" menentukan apakah baris tsb ikut ditampilkan.

interface PurchaseRow {
  dterima_id:     number
  terima_id:      number
  terima_no:      string | null
  terima_tanggal: string
  order_no:       string | null
  supplier_kode:  string | null
  supplier_nama:  string
  produk_kode:    string | null
  produk_nama:    string
  satuan:         string | null
  qty:            number
  nominal:        number
  tax:            number
  total:          number
  is_retur:       boolean
  invoice_no:     string | null
  tanggal_bayar:  string | null
  bank_kode:      string | null
  bank_nama:      string | null
}

interface GrandTotal { qty: number; nominal: number; tax: number; total: number }

interface ApiResponse {
  success:    boolean
  message?:   string
  date_from?: string
  date_to?:   string
  results:    PurchaseRow[]
  grand:      GrandTotal
  total?:     number
  truncated?: boolean
}

interface PrintCabang { cabang_nama: string | null; cabang_pt: string | null; cabang_alamat: string | null; cabang_kota: string | null; cabang_phone: string | null }
interface PrintDataResponse extends ApiResponse { cabang: PrintCabang | null }

function fmtRp(n: number | null | undefined): string {
  if (n == null) return '-'
  return n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function fmtQty(n: number | null | undefined): string {
  if (n == null) return '-'
  return n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function todayISO(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function firstOfMonthISO(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

function escapeHtmlPrint(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function fmtDatePrint(iso: string): string {
  return new Date(iso).toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' })
}

function buildPurchasePrintHtml(
  cabang: PrintCabang | null, cabangNama: string,
  dateFrom: string, dateTo: string, includeRetur: boolean,
  rows: PurchaseRow[], grand: GrandTotal,
): string {
  const head = `<td class="green-head" style="width:8%;">Tgl Terima</td>
    <td class="green-head" style="width:9%;">No Internal</td>
    <td class="green-head" style="width:9%;">No PO</td>
    <td class="green-head" style="width:7%;">Kode Vendor</td>
    <td class="green-head" style="width:13%;">Nama Vendor</td>
    <td class="green-head" style="width:6%;">Kode Item</td>
    <td class="green-head" style="width:14%;">Nama Item</td>
    <td class="green-head" style="width:4%;">Qty</td>
    <td class="green-head" style="width:8%;">Nominal</td>
    <td class="green-head" style="width:6%;">Tax</td>
    <td class="green-head" style="width:8%;">Total</td>
    <td class="green-head" style="width:8%;">Invoice</td>
    <td class="green-head" style="width:7%;">Tgl Bayar</td>
    <td class="green-head" style="width:6%;">Bank/Cash</td>`

  const body = rows.map((r) => `
    <tr>
      <td class="c" style="white-space:nowrap;">${escapeHtmlPrint(formatDate(r.terima_tanggal))}</td>
      <td class="c">${escapeHtmlPrint(r.terima_no || '-')}</td>
      <td class="c">${escapeHtmlPrint(r.order_no || '-')}</td>
      <td class="c">${escapeHtmlPrint(r.supplier_kode || '-')}</td>
      <td class="c">${escapeHtmlPrint(r.supplier_nama)}</td>
      <td class="c">${escapeHtmlPrint(r.produk_kode || '-')}</td>
      <td class="c">${escapeHtmlPrint(r.produk_nama)}</td>
      <td class="c n">${fmtQty(r.qty)}</td>
      <td class="c n">${fmtRp(r.nominal)}</td>
      <td class="c n">${fmtRp(r.tax)}</td>
      <td class="c n">${fmtRp(r.total)}</td>
      <td class="c">${escapeHtmlPrint(r.invoice_no || '-')}</td>
      <td class="c" style="white-space:nowrap;">${r.tanggal_bayar ? escapeHtmlPrint(formatDate(r.tanggal_bayar)) : '-'}</td>
      <td class="c">${escapeHtmlPrint(r.bank_kode || '-')}</td>
    </tr>`).join('')

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Purchase Report</title>
<style>
  * { font-family: Arial, Helvetica, sans-serif; font-size: 10px; box-sizing: border-box; }
  body { margin: 20px; color: #111; }
  table { border-collapse: collapse; width: 100%; }
  h1 { text-align: center; font-size: 17px; margin: 0 0 12px; }
  .infobox { border: 1px solid #999; }
  .infobox td { border: 1px solid #999; padding: 6px 10px; vertical-align: top; }
  .green-head { background: #2e8b57; color: #fff; font-weight: bold; text-align: center; padding: 5px 4px; border: 1px solid #999; }
  .c { border: 1px solid #999; padding: 3px 4px; }
  .n { text-align: right; white-space: nowrap; }
  tfoot td { border: 1px solid #999; padding: 5px 4px; font-weight: bold; }
</style>
</head>
<body>
  <table style="margin-bottom:8px;">
    <tr>
      <td style="width:25%;"><img src="/logo-miracle.png" onerror="this.style.display='none'" style="height:40px;" /></td>
      <td style="width:50%;text-align:center;"><h1>PURCHASE REPORT</h1></td>
      <td style="width:25%;"></td>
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
        From date : <b>${escapeHtmlPrint(fmtDatePrint(dateFrom))}</b><br/>
        To date : <b>${escapeHtmlPrint(fmtDatePrint(dateTo))}</b><br/>
        Include retur : ${includeRetur ? 'Yes' : 'No'}<br/>
        Dicetak : ${new Date().toLocaleString('id-ID')}
      </td>
    </tr>
  </table>

  <table style="margin-top:8px;">
    <thead><tr>${head}</tr></thead>
    <tbody>${body}</tbody>
    <tfoot>
      <tr>
        <td colspan="7" style="text-align:right;">GRAND TOTAL</td>
        <td class="n">${fmtQty(grand.qty)}</td>
        <td class="n">${fmtRp(grand.nominal)}</td>
        <td class="n">${fmtRp(grand.tax)}</td>
        <td class="n">${fmtRp(grand.total)}</td>
        <td colspan="3"></td>
      </tr>
    </tfoot>
  </table>

  <script>window.onload = () => { window.print(); };</script>
</body></html>`
}

export default function PurchaseReportPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [dateFrom, setDateFrom] = useState(firstOfMonthISO())
  const [dateTo, setDateTo]     = useState(todayISO())
  const [includeRetur, setIncludeRetur] = useState(false)

  const [rows, setRows]           = useState<PurchaseRow[]>([])
  const [grand, setGrand]         = useState<GrandTotal | null>(null)
  const [truncated, setTruncated] = useState(false)

  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState<string | null>(null)
  const [searched, setSearched] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [printing, setPrinting]   = useState(false)

  const [filterText, setFilterText] = useState('')

  const filteredRows = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((r) =>
      r.supplier_nama.toLowerCase().includes(q)
      || (r.supplier_kode || '').toLowerCase().includes(q)
      || (r.terima_no || '').toLowerCase().includes(q)
      || (r.order_no || '').toLowerCase().includes(q)
      || (r.produk_kode || '').toLowerCase().includes(q)
      || r.produk_nama.toLowerCase().includes(q)
      || (r.invoice_no || '').toLowerCase().includes(q)
    )
  }, [rows, filterText])

  // Param request dipakai bersama Cari / Export / Cetak supaya ketiganya
  // selalu memotret filter yang sama persis.
  const buildBody = useCallback((): Record<string, string> => {
    const body: Record<string, string> = { cabang: selectedCabang, date_from: dateFrom, date_to: dateTo }
    if (includeRetur) body.include_retur = '1'
    return body
  }, [selectedCabang, dateFrom, dateTo, includeRetur])

  const runSearch = useCallback(async () => {
    if (!dateFrom || !dateTo) { setError('Tanggal dari & sampai wajib diisi.'); return }
    if (dateFrom > dateTo) { setError('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    if (!selectedCabang) { setError('Cabang wajib dipilih.'); return }

    setLoading(true); setError(null); setSearched(true)
    try {
      const r = await apiFetch<ApiResponse>(API.purchaseReportList, { method: 'POST', body: toFormBody(buildBody()) })
      if (!r.success) {
        setError(r.message || 'Gagal memuat laporan.')
        setRows([]); setGrand(null); setTruncated(false)
      } else {
        setRows(r.results ?? [])
        setGrand(r.grand ?? null)
        setTruncated(!!r.truncated)
        if (r.truncated) toast.warning('Hasil dibatasi 5.000 baris. Persempit rentang tanggal.')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setRows([]); setGrand(null); setTruncated(false)
    } finally { setLoading(false) }
  }, [dateFrom, dateTo, selectedCabang, buildBody])

  function handleReset() {
    setDateFrom(firstOfMonthISO()); setDateTo(todayISO())
    setIncludeRetur(false)
    setRows([]); setGrand(null); setTruncated(false)
    setSearched(false); setError(null); setFilterText('')
  }

  async function runExport() {
    if (!selectedCabang || !dateFrom || !dateTo) return
    setExporting(true)
    try {
      const r = await apiFetch<ApiResponse>(API.purchaseReportExport, { method: 'POST', body: toFormBody(buildBody()) })
      if (!r.success) { toast.error(r.message || 'Gagal mengekspor.'); return }
      if (!r.results?.length) { toast.error('Tidak ada data untuk diekspor.'); return }

      const esc = (v: unknown) => {
        const s = v === null || v === undefined ? '' : String(v)
        return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
      }
      const num = (v: number | null | undefined) => esc(String(v ?? 0).replace('.', ','))

      const header = ['Tanggal Penerimaan', 'No Internal', 'No PO', 'Kode Vendor', 'Nama Vendor',
        'Kode Item', 'Nama Item', 'Qty', 'Nominal Before Tax', 'Tax', 'Total',
        'Invoice', 'Tanggal Bayar', 'Kode Bank/Cash', 'Nama Bank/Cash']
      const baris = r.results.map((row) => [
        esc(row.terima_tanggal), esc(row.terima_no), esc(row.order_no), esc(row.supplier_kode), esc(row.supplier_nama),
        esc(row.produk_kode), esc(row.produk_nama), num(row.qty), num(row.nominal), num(row.tax), num(row.total),
        esc(row.invoice_no), esc(row.tanggal_bayar), esc(row.bank_kode), esc(row.bank_nama),
      ].join(';'))

      const csv = [header.map(esc).join(';'), ...baris].join('\r\n')
      const blob = new Blob([String.fromCharCode(0xFEFF) + csv], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `purchase_report_${selectedCabang}_${dateFrom}_${dateTo}.csv`
      a.click()
      URL.revokeObjectURL(url)

      toast.success(`${baris.length} baris diekspor.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengekspor.')
    } finally { setExporting(false) }
  }

  async function runPrint() {
    if (!selectedCabang || !dateFrom || !dateTo) return
    setPrinting(true)
    try {
      const params = new URLSearchParams(buildBody())
      const r = await apiFetch<PrintDataResponse>(`${API.purchaseReportPrintData}?${params.toString()}`)
      if (!r.success) { toast.error(r.message || 'Gagal memuat data cetak.'); return }

      const html = buildPurchasePrintHtml(
        r.cabang, selectedCabangNama, dateFrom, dateTo, includeRetur,
        r.results ?? [], r.grand ?? { qty: 0, nominal: 0, tax: 0, total: 0 },
      )
      const win = window.open('', '_blank')
      if (!win) { toast.error('Popup diblokir browser. Izinkan popup untuk mencetak.'); return }
      win.document.open()
      win.document.write(html)
      win.document.close()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal mencetak.')
    } finally { setPrinting(false) }
  }

  const hasData = rows.length > 0

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Report', href: '#' }, { label: 'Purchase Report' }]}
        title="Purchase Report"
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
        <label className="flex items-center gap-1.5 text-[12px] text-gray-600 whitespace-nowrap cursor-pointer" style={{ zoom: '90%' }}>
          <input type="checkbox" checked={includeRetur} onChange={(e) => setIncludeRetur(e.target.checked)} />
          Include retur
        </label>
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
        <ToolbarGhostButton
          icon={<Printer className="w-3.5 h-3.5 text-gray-500" />}
          onClick={runPrint}
          disabled={printing || !hasData}
          title="Cetak laporan"
        >
          <span className="hidden sm:inline">Cetak</span>
        </ToolbarGhostButton>
        {searched && hasData && (
          <>
            <ToolbarDivider />
            <ToolbarSearch
              label="Cari :"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Vendor / no internal / PO / item / invoice..."
              style={{ zoom: '90%' }}
            />
          </>
        )}
      </Toolbar>

      {searched && (
        <div className="flex items-center justify-between px-1 py-1.5 text-[12px] text-gray-500 flex-shrink-0">
          <span>
            Periode: <span className="font-medium text-gray-700">{formatDate(dateFrom)} — {formatDate(dateTo)}</span>
            <span className="mx-2 text-gray-300">|</span>
            Include retur: <span className="font-medium text-gray-700">{includeRetur ? 'Yes' : 'No'}</span>
            {filterText.trim() !== '' && (
              <>
                <span className="mx-2 text-gray-300">|</span>
                Menampilkan <span className="font-medium text-gray-700">{filteredRows.length}</span> dari{' '}
                <span className="font-medium text-gray-700">{rows.length}</span> baris
              </>
            )}
            {truncated && <span className="ml-2 text-orange-600">(dibatasi 5.000 baris)</span>}
          </span>
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<PurchaseRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={searched ? filteredRows : []}
          rowKey={(r) => r.dterima_id}
          emptyMessage={searched
            ? (filterText.trim() !== '' ? 'Tidak ada baris yang cocok dengan pencarian.' : 'Tidak ada penerimaan barang pada periode & cabang ini.')
            : 'Pilih periode & cabang, lalu klik "Cari" untuk menampilkan laporan.'}
          columns={[
            { key: 'terima_tanggal', header: 'Tgl Terima', className: 'w-[100px]', cell: (r) => <span className="text-gray-600 whitespace-nowrap">{formatDate(r.terima_tanggal)}</span> },
            { key: 'terima_no', header: 'No Internal', className: 'w-[130px]', cell: (r) => <span className="font-mono text-[12px] text-gray-700">{r.terima_no || '-'}</span> },
            { key: 'order_no', header: 'No PO', className: 'w-[130px]', cell: (r) => <span className="font-mono text-[12px] text-gray-700">{r.order_no || '-'}</span> },
            {
              key: 'supplier_nama', header: 'Vendor', className: 'w-[200px]',
              cell: (r) => (
                <div className="leading-tight">
                  <div className="text-gray-800 truncate" title={r.supplier_nama}>{r.supplier_nama}</div>
                  {r.supplier_kode && <div className="text-[11px] font-mono text-gray-400">{r.supplier_kode}</div>}
                </div>
              ),
            },
            {
              key: 'produk_nama', header: 'Item', className: 'w-[220px]',
              cell: (r) => (
                <div className="leading-tight">
                  <div className="text-gray-800 truncate" title={r.produk_nama}>{r.produk_nama}</div>
                  {r.produk_kode && <div className="text-[11px] font-mono text-gray-400">{r.produk_kode}</div>}
                </div>
              ),
            },
            { key: 'qty', header: 'Qty', className: 'w-[80px]', align: 'right', cell: (r) => <span className={cn('tabular-nums', r.is_retur && 'text-red-600')}>{fmtQty(r.qty)}</span> },
            { key: 'nominal', header: 'Nominal Before Tax', className: 'w-[140px]', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtRp(r.nominal)}</span> },
            { key: 'tax', header: 'Tax', className: 'w-[120px]', align: 'right', cell: (r) => <span className="tabular-nums text-gray-500">{fmtRp(r.tax)}</span> },
            { key: 'total', header: 'Total', className: 'w-[140px]', align: 'right', cell: (r) => <span className={cn('tabular-nums font-semibold', r.is_retur ? 'text-red-600' : 'text-gray-800')}>{fmtRp(r.total)}</span> },
            { key: 'invoice_no', header: 'Invoice', className: 'w-[130px]', cell: (r) => <span className="font-mono text-[12px] text-gray-700">{r.invoice_no || '-'}</span> },
            { key: 'tanggal_bayar', header: 'Tgl Bayar', className: 'w-[100px]', cell: (r) => <span className="text-gray-600 whitespace-nowrap">{r.tanggal_bayar ? formatDate(r.tanggal_bayar) : '-'}</span> },
            {
              key: 'bank_kode', header: 'Bank/Cash', className: 'w-[160px]',
              cell: (r) => (
                r.bank_kode
                  ? <div className="leading-tight"><div className="font-mono text-[12px] text-gray-700">{r.bank_kode}</div><div className="text-[11px] text-gray-400 truncate" title={r.bank_nama || ''}>{r.bank_nama}</div></div>
                  : <span className="text-gray-400">-</span>
              ),
            },
          ]}
        />
      </div>

      {searched && grand && hasData && (
        <div className="flex items-center justify-end gap-6 px-3 py-2 border border-t-0 border-gray-200 rounded-b-lg bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
          <span>Baris: <span className="font-medium text-gray-800">{filteredRows.length}</span></span>
          <span>Qty: <span className="font-medium text-gray-800 font-mono">{fmtQty(grand.qty)}</span></span>
          <span>Nominal: <span className="font-medium text-gray-800 font-mono">{fmtRp(grand.nominal)}</span></span>
          <span>Tax: <span className="font-medium text-gray-800 font-mono">{fmtRp(grand.tax)}</span></span>
          <span className="text-[13px]">Total: <span className="font-semibold text-gray-900 font-mono">{fmtRp(grand.total)}</span></span>
        </div>
      )}
    </div>
  )
}
