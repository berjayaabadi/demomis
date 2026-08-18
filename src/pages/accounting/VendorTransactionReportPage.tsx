import { useState, useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import { Search, RefreshCw, Download, Printer } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { PageHeader, Toolbar, ToolbarDivider, ToolbarGhostButton, ToolbarSearch } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { SelectSearch, type SelectSearchOption } from '@/components/ui/select-search'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { formatDate } from '@/lib/date'

// ─── VendorTransactionReportPage ────────────────────────────────────────────
// Laporan transaksi vendor lintas SEMUA vendor pada satu cabang & rentang
// tanggal — versi "report" dari layar Vendor transactions AX D365 (yang
// aslinya hanya menampilkan satu vendor terpilih).
//
// Konvensi angka mengikuti AX/GL (backend VendorTransactionReport.php):
//   Amount  = nilai PENUH dokumen saat diposting, tidak pernah berubah.
//             Invoice NEGATIF (menaikkan hutang), Credit Note & Payment POSITIF.
//   Settled = akumulasi Credit Note / pembayaran yang men-settle invoice tsb.
//             Untuk baris Payment, Settled = nilai pembayaran itu sendiri.
//   Balance = sisa outstanding SAAT INI. Invoice minus sampai lunas lalu 0
//             (baris tetap tampil), Credit Note & Payment selalu 0.

interface TrxRow {
  pinv_id:       string | null   // null utk baris Payment (bukan purchase_invoice)
  supplier_id:   number
  supplier_kode: string | null
  supplier_nama: string
  voucher:       string
  doc_type:      string   // 'Invoice' | 'Credit Note' | 'Payment'
  doc_date:      string
  due_date:      string | null
  order_no:      string | null
  vendor_ref:    string | null
  keterangan:    string
  dpp:           number
  ppn:           number
  amount:        number
  settled:       number
  balance:       number
}

interface VendorRekapRow {
  supplier_id:   number
  supplier_kode: string | null
  supplier_nama: string
  trx_count:     number
  amount:        number
  settled:       number
  balance:       number
}

interface GrandTotal { amount: number; settled: number; balance: number; dpp: number; ppn: number }

interface ApiResponse {
  success:   boolean
  message?:  string
  date_from?: string
  date_to?:   string
  results:   TrxRow[]
  by_vendor: VendorRekapRow[]
  grand:     GrandTotal
  total?:     number
  truncated?: boolean
}

interface PrintCabang { cabang_nama: string | null; cabang_pt: string | null; cabang_alamat: string | null; cabang_kota: string | null; cabang_phone: string | null }
interface PrintDataResponse extends ApiResponse { cabang: PrintCabang | null }

type ViewMode = 'detail' | 'vendor'

function fmtRp(n: number | null | undefined): string {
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

function buildTrxPrintHtml(
  cabang: PrintCabang | null, cabangNama: string,
  dateFrom: string, dateTo: string,
  view: ViewMode, rows: TrxRow[], byVendor: VendorRekapRow[], grand: GrandTotal,
): string {
  const isDetail = view === 'detail'

  const head = isDetail
    ? `<td class="green-head" style="width:4%;">No</td>
       <td class="green-head" style="width:20%;">Vendor</td>
       <td class="green-head" style="width:12%;">Voucher</td>
       <td class="green-head" style="width:9%;">Tanggal</td>
       <td class="green-head" style="width:10%;">Tipe</td>
       <td class="green-head" style="width:12%;">Invoice Vendor</td>
       <td class="green-head" style="width:11%;">Amount</td>
       <td class="green-head" style="width:11%;">Settled</td>
       <td class="green-head" style="width:11%;">Balance</td>`
    : `<td class="green-head" style="width:5%;">No</td>
       <td class="green-head" style="width:40%;">Vendor</td>
       <td class="green-head" style="width:10%;">Jml Trx</td>
       <td class="green-head" style="width:15%;">Amount</td>
       <td class="green-head" style="width:15%;">Settled</td>
       <td class="green-head" style="width:15%;">Balance</td>`

  const body = isDetail
    ? rows.map((r, i) => `
      <tr>
        <td class="c" style="text-align:center;">${i + 1}</td>
        <td class="c">${escapeHtmlPrint((r.supplier_kode ? '[' + r.supplier_kode + '] ' : '') + r.supplier_nama)}</td>
        <td class="c">${escapeHtmlPrint(r.voucher)}</td>
        <td class="c" style="white-space:nowrap;">${escapeHtmlPrint(formatDate(r.doc_date))}</td>
        <td class="c">${escapeHtmlPrint(r.doc_type)}</td>
        <td class="c">${escapeHtmlPrint(r.vendor_ref || '-')}</td>
        <td class="c n">${fmtRp(r.amount)}</td>
        <td class="c n">${fmtRp(r.settled)}</td>
        <td class="c n">${fmtRp(r.balance)}</td>
      </tr>`).join('')
    : byVendor.map((r, i) => `
      <tr>
        <td class="c" style="text-align:center;">${i + 1}</td>
        <td class="c">${escapeHtmlPrint((r.supplier_kode ? '[' + r.supplier_kode + '] ' : '') + r.supplier_nama)}</td>
        <td class="c" style="text-align:center;">${r.trx_count}</td>
        <td class="c n">${fmtRp(r.amount)}</td>
        <td class="c n">${fmtRp(r.settled)}</td>
        <td class="c n">${fmtRp(r.balance)}</td>
      </tr>`).join('')

  const spanTotal = isDetail ? 6 : 3

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Vendor Transaction Report</title>
<style>
  * { font-family: Arial, Helvetica, sans-serif; font-size: 11px; box-sizing: border-box; }
  body { margin: 20px; color: #111; }
  table { border-collapse: collapse; width: 100%; }
  h1 { text-align: center; font-size: 17px; margin: 0 0 12px; }
  .infobox { border: 1px solid #999; }
  .infobox td { border: 1px solid #999; padding: 6px 10px; vertical-align: top; }
  .green-head { background: #2e8b57; color: #fff; font-weight: bold; text-align: center; padding: 5px 6px; border: 1px solid #999; }
  .c { border: 1px solid #999; padding: 3px 6px; }
  .n { text-align: right; white-space: nowrap; }
  tfoot td { border: 1px solid #999; padding: 5px 6px; font-weight: bold; }
</style>
</head>
<body>
  <table style="margin-bottom:8px;">
    <tr>
      <td style="width:25%;"><img src="/logo-miracle.png" onerror="this.style.display='none'" style="height:40px;" /></td>
      <td style="width:50%;text-align:center;"><h1>VENDOR TRANSACTION REPORT</h1></td>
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
        Periode : <b>${escapeHtmlPrint(fmtDatePrint(dateFrom))} s/d ${escapeHtmlPrint(fmtDatePrint(dateTo))}</b><br/>
        Tampilan : ${isDetail ? 'Detail Transaksi' : 'Rekap per Vendor'}<br/>
        Jumlah baris : ${isDetail ? rows.length : byVendor.length}<br/>
        Dicetak : ${new Date().toLocaleString('id-ID')}
      </td>
    </tr>
  </table>

  <table style="margin-top:8px;">
    <thead><tr>${head}</tr></thead>
    <tbody>${body}</tbody>
    <tfoot>
      <tr>
        <td colspan="${spanTotal}" style="text-align:right;">GRAND TOTAL</td>
        <td class="n">${fmtRp(grand.amount)}</td>
        <td class="n">${fmtRp(grand.settled)}</td>
        <td class="n">${fmtRp(grand.balance)}</td>
      </tr>
    </tfoot>
  </table>

  <script>window.onload = () => { window.print(); };</script>
</body></html>`
}

export default function VendorTransactionReportPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [dateFrom, setDateFrom] = useState(firstOfMonthISO())
  const [dateTo, setDateTo]     = useState(todayISO())

  const [supplierId, setSupplierId]     = useState('')
  const [supplierOpts, setSupplierOpts] = useState<SelectSearchOption[]>([])
  const [docType, setDocType]           = useState('')
  const [onlyOpen, setOnlyOpen]         = useState(false)

  const [view, setView] = useState<ViewMode>('detail')

  const [rows, setRows]         = useState<TrxRow[]>([])
  const [byVendor, setByVendor] = useState<VendorRekapRow[]>([])
  const [grand, setGrand]       = useState<GrandTotal | null>(null)
  const [truncated, setTruncated] = useState(false)

  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState<string | null>(null)
  const [searched, setSearched] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [printing, setPrinting]   = useState(false)

  // Filter di sisi client atas data yang SUDAH dimuat — tidak memanggil backend lagi.
  const [filterText, setFilterText] = useState('')

  const searchSupplier = useCallback(async (q: string) => {
    try {
      const r = await apiFetch<{ success: boolean; results: { value: number; label: string; supplier_kode: string }[] }>(
        API.supplierDropdown, { method: 'POST', body: toFormBody({ query: q }) }
      )
      if (r.success) {
        setSupplierOpts((r.results ?? []).map((s) => ({
          value: String(s.value),
          label: s.supplier_kode ? `${s.supplier_kode} — ${s.label}` : s.label,
        })))
      }
    } catch { setSupplierOpts([]) }
  }, [])

  const filteredRows = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((r) =>
      r.supplier_nama.toLowerCase().includes(q)
      || (r.supplier_kode || '').toLowerCase().includes(q)
      || r.voucher.toLowerCase().includes(q)
      || (r.vendor_ref || '').toLowerCase().includes(q)
      || (r.order_no || '').toLowerCase().includes(q)
      || r.keterangan.toLowerCase().includes(q)
    )
  }, [rows, filterText])

  const filteredVendors = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    if (!q) return byVendor
    return byVendor.filter((r) =>
      r.supplier_nama.toLowerCase().includes(q) || (r.supplier_kode || '').toLowerCase().includes(q)
    )
  }, [byVendor, filterText])

  // Param request dipakai bersama Cari / Export / Cetak supaya ketiganya
  // selalu memotret filter yang sama persis.
  const buildBody = useCallback((): Record<string, string> => {
    const body: Record<string, string> = { cabang: selectedCabang, date_from: dateFrom, date_to: dateTo }
    if (supplierId) body.supplier = supplierId
    if (docType)    body.doc_type = docType
    if (onlyOpen)   body.only_open = '1'
    return body
  }, [selectedCabang, dateFrom, dateTo, supplierId, docType, onlyOpen])

  const runSearch = useCallback(async () => {
    if (!dateFrom || !dateTo) { setError('Tanggal dari & sampai wajib diisi.'); return }
    if (dateFrom > dateTo) { setError('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    if (!selectedCabang) { setError('Cabang wajib dipilih.'); return }

    setLoading(true); setError(null); setSearched(true)
    try {
      const r = await apiFetch<ApiResponse>(API.vendorTrxReportList, { method: 'POST', body: toFormBody(buildBody()) })
      if (!r.success) {
        setError(r.message || 'Gagal memuat laporan.')
        setRows([]); setByVendor([]); setGrand(null); setTruncated(false)
      } else {
        setRows(r.results ?? [])
        setByVendor(r.by_vendor ?? [])
        setGrand(r.grand ?? null)
        setTruncated(!!r.truncated)
        if (r.truncated) toast.warning('Hasil dibatasi 5.000 baris. Persempit rentang tanggal atau pilih vendor tertentu.')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setRows([]); setByVendor([]); setGrand(null); setTruncated(false)
    } finally { setLoading(false) }
  }, [dateFrom, dateTo, selectedCabang, buildBody])

  function handleReset() {
    setDateFrom(firstOfMonthISO()); setDateTo(todayISO())
    setSupplierId(''); setSupplierOpts([]); setDocType(''); setOnlyOpen(false)
    setRows([]); setByVendor([]); setGrand(null); setTruncated(false)
    setSearched(false); setError(null); setFilterText(''); setView('detail')
  }

  // Export mengambil data penuh dari server (bukan baris yang kebetulan lolos
  // filter teks di layar) supaya hasilnya bisa direkonsiliasi ke GL.
  async function runExport() {
    if (!selectedCabang || !dateFrom || !dateTo) return
    setExporting(true)
    try {
      const r = await apiFetch<ApiResponse>(API.vendorTrxReportExport, { method: 'POST', body: toFormBody(buildBody()) })
      if (!r.success) { toast.error(r.message || 'Gagal mengekspor.'); return }

      const esc = (v: unknown) => {
        const s = v === null || v === undefined ? '' : String(v)
        return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
      }
      const num = (v: number | null | undefined) => esc(String(v ?? 0).replace('.', ','))

      let header: string[]
      let baris: string[]

      if (view === 'vendor') {
        if (!r.by_vendor?.length) { toast.error('Tidak ada data untuk diekspor.'); return }
        header = ['Kode Vendor', 'Nama Vendor', 'Jumlah Transaksi', 'Amount', 'Settled', 'Balance']
        baris = r.by_vendor.map((v) => [
          esc(v.supplier_kode), esc(v.supplier_nama), esc(v.trx_count),
          num(v.amount), num(v.settled), num(v.balance),
        ].join(';'))
      } else {
        if (!r.results?.length) { toast.error('Tidak ada data untuk diekspor.'); return }
        header = ['Kode Vendor', 'Nama Vendor', 'Voucher', 'Tipe Dokumen', 'Tanggal', 'Jatuh Tempo',
                  'No PO', 'Invoice Vendor', 'Keterangan', 'DPP', 'PPN', 'Amount', 'Settled', 'Balance']
        baris = r.results.map((row) => [
          esc(row.supplier_kode), esc(row.supplier_nama), esc(row.voucher), esc(row.doc_type),
          esc(row.doc_date), esc(row.due_date), esc(row.order_no), esc(row.vendor_ref), esc(row.keterangan),
          num(row.dpp), num(row.ppn), num(row.amount), num(row.settled), num(row.balance),
        ].join(';'))
      }

      const csv = [header.map(esc).join(';'), ...baris].join('\r\n')
      const blob = new Blob([String.fromCharCode(0xFEFF) + csv], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `vendor_transaction_${view}_${selectedCabang}_${dateFrom}_${dateTo}.csv`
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
      const r = await apiFetch<PrintDataResponse>(`${API.vendorTrxReportPrintData}?${params.toString()}`)
      if (!r.success) { toast.error(r.message || 'Gagal memuat data cetak.'); return }

      const html = buildTrxPrintHtml(
        r.cabang, selectedCabangNama, dateFrom, dateTo, view,
        r.results ?? [], r.by_vendor ?? [],
        r.grand ?? { amount: 0, settled: 0, balance: 0, dpp: 0, ppn: 0 },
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

  const hasData = view === 'detail' ? rows.length > 0 : byVendor.length > 0

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Report', href: '#' }, { label: 'Vendor Transaction Report' }]}
        title="Vendor Transaction Report"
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
            value={supplierId}
            options={supplierOpts}
            onChange={setSupplierId}
            onSearch={searchSupplier}
            placeholder="Semua Vendor"
            searchPlaceholder="Cari kode / nama vendor..."
          />
        </div>
        <div className="w-[150px]" style={{ zoom: '90%' }}>
          <SelectSearch
            value={docType}
            options={[
              { value: 'Invoice', label: 'Invoice' },
              { value: 'Credit Note', label: 'Credit Note' },
              { value: 'Payment', label: 'Payment' },
            ]}
            onChange={setDocType}
            placeholder="Semua Tipe"
            searchPlaceholder="Cari tipe..."
          />
        </div>
        <label className="flex items-center gap-1.5 text-[12px] text-gray-600 whitespace-nowrap cursor-pointer" style={{ zoom: '90%' }}>
          <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
          Sisa hutang saja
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
          title="Export ke Excel (CSV) sesuai tampilan aktif"
        >
          <span className="hidden sm:inline">Export</span>
        </ToolbarGhostButton>
        <ToolbarGhostButton
          icon={<Printer className="w-3.5 h-3.5 text-gray-500" />}
          onClick={runPrint}
          disabled={printing || !hasData}
          title="Cetak sesuai tampilan aktif (Detail / Rekap per Vendor)"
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
              placeholder="Vendor / voucher / invoice..."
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
            Vendor: <span className="font-medium text-gray-700">{supplierOpts.find((o) => o.value === supplierId)?.label ?? 'Semua'}</span>
            <span className="mx-2 text-gray-300">|</span>
            Tipe: <span className="font-medium text-gray-700">{docType || 'Semua'}</span>
            {filterText.trim() !== '' && (
              <>
                <span className="mx-2 text-gray-300">|</span>
                Menampilkan <span className="font-medium text-gray-700">{view === 'detail' ? filteredRows.length : filteredVendors.length}</span> dari{' '}
                <span className="font-medium text-gray-700">{view === 'detail' ? rows.length : byVendor.length}</span> baris
              </>
            )}
            {truncated && <span className="ml-2 text-orange-600">(dibatasi 5.000 baris)</span>}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setView('detail')}
              className={cn('px-3 py-1 rounded text-[12px] font-medium transition-colors', view === 'detail' ? 'bg-brand-50 text-brand-600' : 'text-gray-500 hover:bg-gray-50')}
            >
              Detail Transaksi
            </button>
            <button
              type="button"
              onClick={() => setView('vendor')}
              className={cn('px-3 py-1 rounded text-[12px] font-medium transition-colors', view === 'vendor' ? 'bg-brand-50 text-brand-600' : 'text-gray-500 hover:bg-gray-50')}
            >
              Rekap per Vendor
            </button>
          </div>
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        {view === 'detail' ? (
          <DataTable<TrxRow>
            className="border-t-0"
            rowHeight={TABLE_ROW_HEIGHT}
            fontSize={TABLE_FONT_SIZE}
            loading={loading}
            error={error}
            data={searched ? filteredRows : []}
            // Baris Payment tidak punya pinv_id (bukan dari purchase_invoice),
            // jadi kunci dibentuk dari tipe + voucher + vendor agar tetap unik.
            rowKey={(r) => r.pinv_id ?? `${r.doc_type}-${r.voucher}-${r.supplier_id}`}
            emptyMessage={searched
              ? (filterText.trim() !== '' ? 'Tidak ada baris yang cocok dengan pencarian.' : 'Tidak ada transaksi vendor pada periode & cabang ini.')
              : 'Pilih periode & cabang, lalu klik "Cari" untuk menampilkan laporan.'}
            columns={[
              {
                key: 'supplier_nama', header: 'Vendor', className: 'w-[210px]',
                cell: (r) => (
                  <div className="leading-tight">
                    <div className="text-gray-800 truncate" title={r.supplier_nama}>{r.supplier_nama}</div>
                    {r.supplier_kode && <div className="text-[11px] font-mono text-gray-400">{r.supplier_kode}</div>}
                  </div>
                ),
              },
              { key: 'voucher', header: 'Voucher', className: 'w-[140px]', cell: (r) => <span className="font-mono text-[12px] text-gray-700">{r.voucher}</span> },
              { key: 'doc_date', header: 'Tanggal', className: 'w-[100px]', cell: (r) => <span className="text-gray-600 whitespace-nowrap">{formatDate(r.doc_date)}</span> },
              {
                key: 'doc_type', header: 'Tipe', className: 'w-[110px]',
                cell: (r) => (
                  <span className={cn('px-1.5 py-0.5 rounded text-[11px] font-medium',
                    r.doc_type === 'Credit Note' ? 'bg-amber-50 text-amber-700'
                      : r.doc_type === 'Payment' ? 'bg-green-50 text-green-700'
                      : 'bg-gray-100 text-gray-600')}>
                    {r.doc_type}
                  </span>
                ),
              },
              { key: 'vendor_ref', header: 'Invoice Vendor', className: 'w-[140px]', cell: (r) => <span className="font-mono text-[12px] text-gray-700">{r.vendor_ref || '-'}</span> },
              { key: 'keterangan', header: 'Keterangan', cell: (r) => <span className="text-gray-600 truncate block" title={r.keterangan}>{r.keterangan}</span> },
              { key: 'amount', header: 'Amount', className: 'w-[140px]', align: 'right', cell: (r) => <span className={cn('tabular-nums', r.amount < 0 ? 'text-gray-700' : 'text-green-700')}>{fmtRp(r.amount)}</span> },
              { key: 'settled', header: 'Settled', className: 'w-[130px]', align: 'right', cell: (r) => <span className="tabular-nums text-gray-500">{r.settled ? fmtRp(r.settled) : '-'}</span> },
              { key: 'balance', header: 'Balance', className: 'w-[140px]', align: 'right', cell: (r) => <span className={cn('tabular-nums font-semibold', r.balance < 0 ? 'text-red-600' : 'text-gray-400')}>{fmtRp(r.balance)}</span> },
            ]}
          />
        ) : (
          <DataTable<VendorRekapRow>
            className="border-t-0"
            rowHeight={TABLE_ROW_HEIGHT}
            fontSize={TABLE_FONT_SIZE}
            loading={loading}
            error={error}
            data={searched ? filteredVendors : []}
            rowKey={(r) => r.supplier_id}
            emptyMessage={searched
              ? (filterText.trim() !== '' ? 'Tidak ada vendor yang cocok dengan pencarian.' : 'Tidak ada transaksi vendor pada periode & cabang ini.')
              : 'Pilih periode & cabang, lalu klik "Cari" untuk menampilkan laporan.'}
            columns={[
              {
                key: 'supplier_nama', header: 'Vendor',
                cell: (r) => (
                  <span className="text-gray-800">
                    {r.supplier_kode && <span className="text-gray-400 mr-1.5 font-mono text-[11px]">[{r.supplier_kode}]</span>}
                    {r.supplier_nama}
                  </span>
                ),
              },
              { key: 'trx_count', header: 'Jml Transaksi', className: 'w-[130px]', align: 'right', cell: (r) => <span className="tabular-nums text-gray-600">{r.trx_count}</span> },
              { key: 'amount', header: 'Amount', className: 'w-[160px]', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtRp(r.amount)}</span> },
              { key: 'settled', header: 'Settled', className: 'w-[150px]', align: 'right', cell: (r) => <span className="tabular-nums text-gray-500">{r.settled ? fmtRp(r.settled) : '-'}</span> },
              { key: 'balance', header: 'Balance', className: 'w-[160px]', align: 'right', cell: (r) => <span className={cn('tabular-nums font-semibold', r.balance < 0 ? 'text-red-600' : 'text-gray-400')}>{fmtRp(r.balance)}</span> },
            ]}
          />
        )}
      </div>

      {searched && grand && hasData && (
        <div className="flex items-center justify-end gap-6 px-3 py-2 border border-t-0 border-gray-200 rounded-b-lg bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
          <span>Baris: <span className="font-medium text-gray-800">{view === 'detail' ? filteredRows.length : filteredVendors.length}</span></span>
          <span>DPP: <span className="font-medium text-gray-800 font-mono">{fmtRp(grand.dpp)}</span></span>
          <span>PPN: <span className="font-medium text-gray-800 font-mono">{fmtRp(grand.ppn)}</span></span>
          <span>Amount: <span className="font-medium text-gray-800 font-mono">{fmtRp(grand.amount)}</span></span>
          <span>Settled: <span className="font-medium text-gray-800 font-mono">{fmtRp(grand.settled)}</span></span>
          <span className="text-[13px]">Balance: <span className="font-semibold text-red-600 font-mono">{fmtRp(grand.balance)}</span></span>
        </div>
      )}
    </div>
  )
}
