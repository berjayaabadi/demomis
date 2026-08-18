import { useState, useEffect, useCallback, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import {
  Plus, RefreshCw, Search, Trash2,
  ChevronDown, Check, History,
  X, CheckCircle, XCircle, Calculator, Printer, PackageCheck, Lock, ListChecks, FileMinus, Paperclip
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import {
  PageHeader, Toolbar, ToolbarGhostButton,
  ToolbarSearch, ToolbarDivider
} from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import ItemGrid, { GridSearchTrigger, cellInputCls, type GridSearchOption } from '@/components/ui/item-grid'
import { type Cabang } from '@/components/ui/cabang-select'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import ReceiveFromPoModal, { type ReceiveFromPoTarget } from '@/pages/inventory/ReceiveFromPoModal'
import ReceiveCreditNoteModal, { type ReceiveCreditNoteTarget } from '@/pages/inventory/ReceiveCreditNoteModal'
import ReceiptListModal from '@/pages/inventory/ReceiptListModal'
import GenerateInvoiceModal, { type GenerateInvoiceTarget } from '@/pages/inventory/GenerateInvoiceModal'
import InvoiceCreditNoteModal, { type InvoiceCreditNoteTarget } from '@/pages/inventory/InvoiceCreditNoteModal'
import CreditNotePickerModal, { type CreditNotePickedLine } from '@/pages/inventory/CreditNotePickerModal'
import InvoiceJournalModal from '@/pages/inventory/InvoiceJournalModal'
import { usePagePerm } from '@/hooks/usePagePerm'

// ─── Types ────────────────────────────────────────────────────────────────────

interface OrderRow {
  order_id:          string
  order_no:          string
  order_tanggal:     string
  order_supplier:    string
  supplier_nama:     string | null
  supplier_kode:     string | null
  order_carabayar:   string | null
  order_keterangan:  string | null
  order_status:      string
  order_status_acc:  string
  order_ppn:         string | null
  order_bpom:        string | null
  order_diskon:      string | null
  order_biaya:       string | null
  order_bayar:       string | null
  order_revised:     string | null
  order_pesanan:     string | null
  pesanan_no:        string | null
  order_bu:          string
  order_type:        string | null
  order_creator:     string | null
  order_date_create: string | null
  order_update:      string | null
  order_date_update: string | null
}

interface SatuanOpt { value: string; label: string }

interface DetailItem {
  dorder_id?:     string
  dorder_produk:  number
  dorder_satuan:  string
  dorder_jumlah:  number
  dorder_harga:   number
  dorder_diskon:  number
  dorder_total:   number
  dorder_gudang:  string
  dorder_status?: string
  dorder_received?: number
  /** PPN nominal baris (Credit Note: proporsional dari invoice asal, negatif). */
  dorder_ppn_value?: number
  produk_kode?:   string
  produk_nama?:   string
  fromPesanan?:   boolean
  satuanOpts?:    SatuanOpt[]
  // Credit Note: referensi ke invoice & baris invoice yang diretur.
  // Baris ber-ref seperti ini tidak dapat diedit manual (berasal dari picker CN).
  dorder_ref_invoice?: string
  dorder_ref_line?:    string
  refInvoiceNo?:       string
}

interface ProdukOption {
  value:               string
  label:               string
  produk_kode:         string
  produk_satuan_pakai: string
  produk_satuan_beli?: string
  purchase_price?:     number
}

interface SupplierOption { value: string; label: string }
interface GudangOption   { value: string; label: string; gudang_kode: string }
interface PesananOption  { value: string; label: string; omutasi_id: string; tanggal: string; keterangan: string }
interface PesananAttachment {
  attachment_id: string
  file_name:     string
  file_size:     number | string | null
}

function fmtFileSize(v: number | string | null | undefined): string {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  if (isNaN(n) || n <= 0) return '-'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

interface FormState {
  order_id:         string
  order_tanggal:    string
  order_supplier:   string
  order_carabayar:  string
  order_keterangan:  string
  order_status:      string
  order_type:        string
  order_ppn:         number
  order_ppn_nominal: number
  order_bpom:        number
}

// ─── Constants ───────────────────────────────────────────────────────────────

const STATUS_OPTS = [
  { value: 'Open Order', label: 'Open Order' },
  { value: 'Diproses',   label: 'Diproses' },
  { value: 'Closed',     label: 'Closed' },
  { value: 'Batal',      label: 'Batal' },
]

// Purchase Type (pola AX): Purchase Order = pembelian biasa,
// Returned Order = retur/Credit Note atas invoice yang sudah diposting.
const PURCHASE_TYPE_OPTS = [
  { value: 'Purchase Order', label: 'Purchase Order' },
  { value: 'Returned Order', label: 'Returned Order' },
]

// Kolom checkbox + nomor urut + 8 kolom data + aksi — dipakai sinkron di header & DetailRowBeli.
const DETAIL_GRID_COLS = '28px 24px 80px 2.5fr 1.2fr 1fr 90px 110px 70px 110px 28px'

const STATUS_COLOR: Record<string, string> = {
  'Open Order': 'bg-blue-50 text-blue-600',
  Diproses:     'bg-yellow-50 text-yellow-700',
  Confirmed:    'bg-purple-50 text-purple-700',
  Closed:       'bg-green-50 text-green-700',
  Batal:        'bg-red-50 text-red-600',
}

const EMPTY_FORM: FormState = {
  order_id:         '',
  order_tanggal:    new Date().toISOString().slice(0, 10),
  order_supplier:   '',
  order_carabayar:  'Tunai',
  order_keterangan:  '',
  order_status:      'Open Order',
  order_type:        'Purchase Order',
  order_ppn:         0,
  order_ppn_nominal: 0,
  order_bpom:        0,
}

function emptyDetail(): DetailItem {
  return { dorder_produk: 0, dorder_satuan: '', dorder_jumlah: 1, dorder_harga: 0, dorder_diskon: 0, dorder_total: 0, dorder_gudang: '', dorder_status: 'Open' }
}

// ─── Detail row sub-component (portal dropdown fixes clipping) ────────────────
interface DetailRowBeliProps {
  idx:        number
  row:        DetailItem
  selected:   boolean
  onSelectRow: (idx: number) => void
  checked:    boolean
  onToggleCheck: (idx: number) => void
  gudangOpts: GudangOption[]
  hargaFocusedSet: Set<number>
  onSetHargaFocus: (idx: number, focused: boolean) => void
  onChange:   (idx: number, field: keyof DetailItem, value: DetailItem[keyof DetailItem]) => void
  onProduk:   (idx: number, opt: ProdukOption, satuanOpts: SatuanOpt[]) => void
  onRemove:   (idx: number) => void
  // Delivery remainder per baris — aktif untuk baris Open / Partial Received pada PO tersimpan.
  canSettle?: boolean
  onSettle?:  (idx: number) => void
  // Seluruh grid dibuat read-only, mis. saat Purchase Type = Returned Order
  // (baris hanya boleh berasal dari picker Credit Note, tidak diedit manual).
  readOnly?:  boolean
}

function DetailRowBeli({ idx, row, selected, onSelectRow, checked, onToggleCheck, gudangOpts, hargaFocusedSet, onSetHargaFocus, onChange, onProduk, onRemove, canSettle, onSettle, readOnly }: DetailRowBeliProps) {
  async function searchProduk(q: string): Promise<GridSearchOption<ProdukOption>[]> {
    const res = await apiFetch<{ success: boolean; results: ProdukOption[] }>(
      API.orderBeliProdukSearch, { method: 'POST', body: toFormBody({ query: q }) }
    )
    return (res.results ?? []).map((opt) => ({
      value: opt.value,
      label: opt.label,
      code: opt.produk_kode,
      sublabel: opt.purchase_price && opt.purchase_price > 0
        ? `Harga Beli: ${new Intl.NumberFormat('id-ID').format(opt.purchase_price)}`
        : undefined,
      data: opt,
    }))
  }

  function selectProduk(picked: GridSearchOption<ProdukOption>) {
    const opt = picked.data
    if (!opt) return
    const opts: SatuanOpt[] = []
    if (opt.produk_satuan_beli)  opts.push({ value: opt.produk_satuan_beli,  label: opt.produk_satuan_beli  + ' (Beli)'  })
    if (opt.produk_satuan_pakai && opt.produk_satuan_pakai !== opt.produk_satuan_beli)
      opts.push({ value: opt.produk_satuan_pakai, label: opt.produk_satuan_pakai + ' (Pakai)' })
    onProduk(idx, opt, opts)
  }

  const isHargaFocused = hargaFocusedSet.has(idx)
  // Baris terkunci jika sudah punya status selain Open (mis. Partial Received / Received /
  // Cancel dari penerimaan barang) — tidak boleh diedit atau dihapus.
  // Baris Credit Note (punya dorder_ref_line) juga terkunci: produk/qty/harga
  // wajib mengikuti baris invoice asal yang diretur. `readOnly` mengunci SELURUH
  // grid (mis. saat Purchase Type = Returned Order), lepas dari status baris.
  const isCreditNoteRow = !!row.dorder_ref_line
  const locked = !!readOnly || isCreditNoteRow || (!!row.dorder_status && row.dorder_status !== 'Open')
  const satuanDisabled = locked || row.fromPesanan === true || !row.satuanOpts?.length
  // Gudang TIDAK ikut terkunci oleh readOnly/Credit Note — bisa dipilih gudang
  // tujuan retur meski Purchase Type = Returned Order. Tetap terkunci untuk
  // baris yang statusnya sudah bukan Open (sudah diterima/dibatalkan).
  const gudangDisabled = !!row.dorder_status && row.dorder_status !== 'Open'
  // Hapus baris TIDAK ikut terkunci oleh readOnly — baris CN yang belum
  // diterima (status masih Open) tetap boleh dihapus, supaya baris invoice
  // yang direferensikannya kembali "lepas" dan bisa dipilih lagi di Credit
  // Note lain untuk vendor yang sama.
  const canDeleteRow = !row.dorder_status || row.dorder_status === 'Open'

  return (
    <ItemGrid.Row
      gridCols={DETAIL_GRID_COLS}
      selected={selected} onSelect={() => onSelectRow(idx)}
      checked={checked} onToggleCheck={() => onToggleCheck(idx)}
    >
      <ItemGrid.Cell align="right" className="text-[11px] text-gray-400 justify-center select-none">{idx + 1}</ItemGrid.Cell>

      {/* Status (readonly) */}
      <input type="text" readOnly value={row.dorder_status ?? 'Open'}
        className={cn(cellInputCls, 'border-r border-gray-300 text-gray-500 cursor-default')} />

      {/* Produk — klik buka panel search (search box + kartu hasil) */}
      <GridSearchTrigger
        displayValue={row.produk_nama ?? ''}
        placeholder="Ketik atau cari produk..."
        disabled={locked}
        searchPlaceholder="Ketik nama / kode produk..."
        onSearch={searchProduk}
        onSelect={selectProduk}
        className="border-r border-gray-300"
      />

      {/* Gudang — tetap bisa diedit meski baris terkunci/readOnly (lihat gudangDisabled) */}
      <select value={row.dorder_gudang}
        onChange={(e) => onChange(idx, 'dorder_gudang', e.target.value)}
        disabled={gudangDisabled}
        className={cn(cellInputCls, 'border-r border-gray-300 pl-1.5 pr-5')}>
        <option value="">— Pilih —</option>
        {gudangOpts.map((g) => <option key={g.value} value={g.gudang_kode}>{g.label}</option>)}
      </select>

      {/* Satuan */}
      <select
        value={row.dorder_satuan}
        onChange={(e) => onChange(idx, 'dorder_satuan', e.target.value)}
        disabled={satuanDisabled}
        className={cn(cellInputCls, 'border-r border-gray-300 pl-1.5 pr-5')}
      >
        <option value="">— Satuan —</option>
        {(row.satuanOpts ?? []).map((s) => (
          <option key={s.value} value={s.value}>{s.label}</option>
        ))}
      </select>

      {/* Jumlah — baris Credit Note bernilai negatif (retur = pengurang), jadi
          tidak dibatasi min={0} supaya tampilan angka minusnya tidak dikoreksi browser. */}
      <input type="number" value={row.dorder_jumlah} min={isCreditNoteRow ? undefined : 0} disabled={locked}
        onChange={(e) => onChange(idx, 'dorder_jumlah', parseFloat(e.target.value) || 0)}
        className={cn(cellInputCls, 'border-r border-gray-300 text-right')} />

      {/* Harga — currency format */}
      <input
        type={isHargaFocused ? 'number' : 'text'}
        value={isHargaFocused ? row.dorder_harga : new Intl.NumberFormat('id-ID').format(row.dorder_harga)}
        min={0} disabled={locked}
        onFocus={() => onSetHargaFocus(idx, true)}
        onBlur={() => onSetHargaFocus(idx, false)}
        onChange={(e) => onChange(idx, 'dorder_harga', parseFloat(e.target.value) || 0)}
        className={cn(cellInputCls, 'border-r border-gray-300 text-right font-google-sans')}
      />

      {/* Diskon % */}
      <input type="number" value={row.dorder_diskon} min={0} max={100} disabled={locked}
        onChange={(e) => onChange(idx, 'dorder_diskon', parseFloat(e.target.value) || 0)}
        className={cn(cellInputCls, 'border-r border-gray-300 text-right')} />

      {/* Total (readonly) */}
      <input type="text" readOnly
        value={new Intl.NumberFormat('id-ID').format(row.dorder_total)}
        className={cn(cellInputCls, 'border-r border-gray-300 text-right font-google-sans text-gray-500 cursor-default')} />

      {/* Aksi kolom terakhir:
          - Open / Partial Received pada PO tersimpan → tombol Tutup Sisa Qty (delivery remainder)
          - Baris sudah diterima (bukan Open) → ikon Lock, tidak bisa dihapus
          - Selain itu (termasuk baris CN yang masih Open) → tombol hapus, lepaskan
            referensi invoice-nya supaya bisa dipilih lagi di Credit Note lain */}
      {canSettle && (row.dorder_status === 'Open' || row.dorder_status === 'Partial Received') ? (
        <button type="button" onClick={() => onSettle?.(idx)}
          title={row.dorder_status === 'Open'
            ? 'Tutup Sisa Qty: baris ini akan dibatalkan (Cancel)'
            : 'Tutup Sisa Qty: sisa qty yang belum diterima dibatalkan, baris menjadi Received'}
          className="text-amber-500 hover:text-amber-700 transition-colors flex items-center justify-center">
          <PackageCheck className="w-4 h-4" />
        </button>
      ) : !canDeleteRow ? (
        <span className="flex items-center justify-center" title="Baris sudah diterima, tidak dapat dihapus">
          <Lock className="w-3.5 h-3.5 text-gray-300" />
        </span>
      ) : (
        <button type="button" onClick={() => onRemove(idx)}
          className="text-gray-400 hover:text-red-500 transition-colors flex items-center justify-center">
          <X className="w-4 h-4" />
        </button>
      )}
    </ItemGrid.Row>
  )
}

// ─── Print Purchase Order ──────────────────────────────────────────────────────

interface PrintMaster {
  order_no:          string
  order_tanggal:     string
  order_keterangan:  string | null
  order_ppn:         string | number | null
  order_ppn_nominal: string | number | null
  pesanan_no:        string | null
}
interface PrintSupplier {
  supplier_nama:   string | null
  supplier_alamat: string | null
  supplier_kota:   string | null
  supplier_negara: string | null
  supplier_notelp: string | null
  supplier_nofax:  string | null
}
interface PrintCabang {
  cabang_nama:   string | null
  cabang_pt:     string | null
  cabang_alamat: string | null
  cabang_kota:   string | null
  cabang_phone:  string | null
  cabang_fax:    string | null
}
interface PrintDetail {
  dorder_jumlah: string | number
  dorder_satuan: string | null
  dorder_harga:  string | number
  dorder_total:  string | number
  produk_nama:   string | null
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function buildPrintHtml(
  master: PrintMaster, supplier: PrintSupplier | null, cabang: PrintCabang | null,
  details: PrintDetail[], withPrice: boolean
): string {
  const fmtIdr = (v: string | number) => new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v) || 0)
  const dt = new Date(master.order_tanggal)
  const tanggalStr = isNaN(dt.getTime()) ? master.order_tanggal
    : `${dt.getMonth() + 1}/${dt.getDate()}/${dt.getFullYear()} 12:00:00 AM`

  const subtotal  = details.reduce((s, d) => s + (Number(d.dorder_total) || 0), 0)
  const ppnActive = Number(master.order_ppn) === 1
  const ppnValue  = ppnActive ? subtotal * (Number(master.order_ppn_nominal) || 0) / 100 : 0
  const total     = subtotal + ppnValue

  const rows = details.map((d, i) => `
    <tr>
      <td style="border:1px solid #999;padding:4px 8px;text-align:center;">${i + 1}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:center;white-space:nowrap;">${fmtIdr(d.dorder_jumlah)} ${escapeHtml(d.dorder_satuan || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtml(d.produk_nama || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;"></td>
      ${withPrice ? `
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">IDR&nbsp;&nbsp;${fmtIdr(d.dorder_harga)}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">IDR&nbsp;&nbsp;${fmtIdr(d.dorder_total)}</td>` : ''}
    </tr>`).join('')

  const colspanBeforeTotal = 4

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>PO ${escapeHtml(master.order_no)}</title>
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
      <td style="width:34%;text-align:center;"><h1>PURCHASE ORDER</h1></td>
      <td style="width:33%;"></td>
    </tr>
  </table>

  <table class="infobox">
    <tr>
      <td style="width:16%;">Date</td>
      <td style="width:34%;">${escapeHtml(tanggalStr)}</td>
      <td style="width:16%;">No. PO</td>
      <td style="width:34%;">${escapeHtml(master.order_no)}${master.pesanan_no ? ` (${escapeHtml(master.pesanan_no)})` : ''}</td>
    </tr>
  </table>

  <table class="infobox" style="margin-top:-1px;">
    <tr>
      <td style="width:33.33%;">
        <div>Dibeli dari ( Purchased from ) :</div><br/>
        <b>${escapeHtml(supplier?.supplier_nama || '-')}</b><br/>
        ${escapeHtml(supplier?.supplier_alamat || '')}<br/>
        ${escapeHtml(supplier?.supplier_kota || '')}<br/>
        ${escapeHtml(supplier?.supplier_negara || '')}<br/>
        Telp : ${escapeHtml(supplier?.supplier_notelp || '')}<br/>
        Fax : ${escapeHtml(supplier?.supplier_nofax || '')}
      </td>
      <td style="width:33.33%;">
        <div>Diorder oleh ( ordered by ) :</div><br/>
        <b>${escapeHtml(cabang?.cabang_nama || '-')}${cabang?.cabang_pt ? ' - ' + escapeHtml(cabang.cabang_pt) : ''}</b><br/>
        ${escapeHtml(cabang?.cabang_alamat || '')}<br/>
        ${escapeHtml(cabang?.cabang_kota || '')}<br/>
        IDN<br/>
        Telp : ${escapeHtml(cabang?.cabang_phone || '')}<br/>
        Fax : ${escapeHtml(cabang?.cabang_fax || '')}
      </td>
      <td style="width:33.33%;">
        <div>Dikirim ke ( Deliver to ) :</div><br/>
        <b>${escapeHtml(cabang?.cabang_nama || '-')}</b><br/>
        ${escapeHtml(cabang?.cabang_alamat || '')}<br/>
        ${escapeHtml(cabang?.cabang_kota || '')},<br/>
        IDN
      </td>
    </tr>
  </table>

  <table class="infobox" style="margin-top:-1px;">
    <tr><td>UP :</td></tr>
  </table>

  <table style="margin-top:-1px;">
    <tr>
      <td class="green-head" style="width:4%;">No</td>
      <td class="green-head" style="width:10%;">Qty.</td>
      <td class="green-head" style="width:${withPrice ? '42%' : '58%'};">Descriptions</td>
      <td class="green-head" style="width:10%;">Dept</td>
      ${withPrice ? `
      <td class="green-head" style="width:17%;">Unit Price/set</td>
      <td class="green-head" style="width:17%;">Total</td>` : ''}
    </tr>
    ${rows}
    <tr>
      <td colspan="${colspanBeforeTotal}" style="border:1px solid #999;padding:4px 8px;">${escapeHtml(master.order_keterangan || '')}</td>
      ${withPrice ? `
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;font-weight:bold;">SUBTOTAL</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">IDR&nbsp;&nbsp;${fmtIdr(subtotal)}</td>` : ''}
    </tr>
    ${withPrice ? `
    <tr>
      <td colspan="${colspanBeforeTotal}" style="border:1px solid #999;padding:4px 8px;"></td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;font-weight:bold;">PPN</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">IDR&nbsp;&nbsp;${fmtIdr(ppnValue)}</td>
    </tr>
    <tr>
      <td colspan="${colspanBeforeTotal}" style="border:1px solid #999;padding:4px 8px;"></td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;font-weight:bold;">TOTAL</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">IDR&nbsp;&nbsp;${fmtIdr(total)}</td>
    </tr>` : ''}
  </table>

  <div style="margin-top:12px;">Note :</div>

  <table style="margin-top:32px;">
    <tr>
      <td style="width:50%;">
        <div>Dibuat oleh</div>
        <div style="height:90px;"></div>
        <div style="border-top:1px solid #111;width:180px;">&nbsp;</div>
      </td>
      <td style="width:50%;">
        <div>Menyetujui</div>
        <div style="height:90px;"></div>
        <div style="border-top:1px solid #111;width:180px;">&nbsp;</div>
      </td>
    </tr>
  </table>

  <script>window.onload = () => { window.print(); };</script>
</body></html>`
}

async function fetchAndPrintPO(orderId: string, withPrice: boolean) {
  try {
    const r = await apiFetch<{ success: boolean; master: any; supplier: any; cabang: any; details: PrintDetail[]; message?: string }>(
      `${API.orderBeliPrintData}?order_id=${orderId}`
    )
    if (!r.success) { toast.error(r.message || 'Gagal memuat data cetak.'); return }
    const html = buildPrintHtml(r.master, r.supplier, r.cabang, r.details ?? [], withPrice)
    const win = window.open('', '_blank')
    if (!win) { toast.error('Popup diblokir browser. Izinkan popup untuk mencetak.'); return }
    win.document.open()
    win.document.write(html)
    win.document.close()
  } catch { toast.error('Gagal memuat data cetak.') }
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function OrderBeliPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { user } = useAuth()
  // Hak akses halaman ini. 'S' (Show/Status) = wewenang meng-Confirm PO —
  // Confirm adalah gerbang menuju penerimaan barang, jadi dibatasi terpisah
  // dari Create/Update. Backend tetap perlu memeriksa sendiri (lihat catatan
  // di usePagePerm) agar tidak bisa dilewati lewat request langsung.
  const { canShow } = usePagePerm()

  // ── Table state ───────────────────────────────────────────────────────────
  const [data, setData]       = useState<OrderRow[]>([])
  const [total, setTotal]     = useState(0)
  const [page, setPage]       = useState(1)
  const [limit, setLimit]     = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [sort, setSort]       = useState<{ field: string; dir: SortDir } | null>(null)

  const [search, setSearch]             = useState('')
  const [searchInput, setSearchInput]   = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [filterFrom, setFilterFrom]     = useState('')
  const [filterTo, setFilterTo]         = useState('')

  // ── Cabang ────────────────────────────────────────────────────────────────
  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  // ── Selection & ctx menu ──────────────────────────────────────────────────
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu]         = useState<{ x: number; y: number; row: OrderRow } | null>(null)
  // Row hasil fetch mandiri by ID — dipakai saat restore selection dari URL
  // param (lihat `restoredOrder` fallback di singleSelectedOrder & useEffect
  // restore-from-URL di bawah).
  const [restoredOrder, setRestoredOrder] = useState<OrderRow | null>(null)

  // ── Action dropdown (Confirmed / Cetak PO / Cetak PO dengan Harga / Cancel PO) ──
  const [actionDropOpen, setActionDropOpen] = useState(false)
  const actionDropRef = useRef<HTMLDivElement>(null)
  const [confirmStatusOpen, setConfirmStatusOpen] = useState(false)
  const [confirmingStatus, setConfirmingStatus] = useState(false)
  const [cancelPoOpen, setCancelPoOpen] = useState(false)
  const [cancellingPo, setCancellingPo] = useState(false)

  // ── Receive dropdown (Generate Product Receipt / Receipt List) ────────────
  const [receiveDropOpen, setReceiveDropOpen] = useState(false)
  const receiveDropRef = useRef<HTMLDivElement>(null)
  const [receiveTarget,   setReceiveTarget]   = useState<ReceiveFromPoTarget | null>(null)
  const [receiveCnTarget, setReceiveCnTarget] = useState<ReceiveCreditNoteTarget | null>(null)
  const [receiptListOpen, setReceiptListOpen] = useState(false)
  // Baris receipt yang sedang di-expand di dalam Receipt List — dilaporkan balik
  // oleh modal via onExpandedChange, disimpan ke URL supaya ikut ter-restore.
  const [receiptListExpandedId, setReceiptListExpandedId] = useState<string | null>(null)
  // Restore: guard 3-state ('idle'|'pending'|'done') supaya efek restore-from-URL
  // cuma jalan sekali saat mount, dan efek sinkron URL tidak race dgn fetch-nya.
  const receiptListRestoredRef = useRef<'idle' | 'pending' | 'done'>('idle')

  // ── Invoice dropdown (Generate Invoice / Invoice Journal) ─────────────────
  const [invoiceDropOpen, setInvoiceDropOpen] = useState(false)
  const invoiceDropRef = useRef<HTMLDivElement>(null)
  const [invoiceTarget,   setInvoiceTarget]   = useState<GenerateInvoiceTarget | null>(null)
  const [invoiceCnTarget, setInvoiceCnTarget] = useState<InvoiceCreditNoteTarget | null>(null)
  const [invoiceJournalOpen, setInvoiceJournalOpen] = useState(false)

  const [invoiceJournalTarget, setInvoiceJournalTarget] = useState<{ order_no: string; cabang: string } | null>(null)

  // ── Form ──────────────────────────────────────────────────────────────────
  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState<FormState>(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)
  const [details, setDetails]       = useState<DetailItem[]>([])
  const [auditRow, setAuditRow]     = useState<OrderRow | null>(null)

  // ── Dropdowns ────────────────────────────────────────────────────────────
  const [gudangOpts, setGudangOpts]       = useState<GudangOption[]>([])
  // Default Gudang: auto-isi kolom Gudang saat Add line (tetap bisa diubah manual per baris).
  const [defaultGudang, setDefaultGudang] = useState('')
  // Credit Note picker — hanya relevan saat Purchase Type = Returned Order.
  const [cnPickerOpen, setCnPickerOpen] = useState(false)
  const [supplierOpts, setSupplierOpts]   = useState<SupplierOption[]>([])
  const [supplierSearch, setSupplierSearch]       = useState('')
  const [supplierDropOpen, setSupplierDropOpen]   = useState(false)
  const [supplierLoading, setSupplierLoading]     = useState(false)
  const supplierTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── No. Pesanan (Surat Pesanan Approved) ──────────────────────────────────
  const [pesananOpts, setPesananOpts]         = useState<PesananOption[]>([])
  const [pesananSearch, setPesananSearch]     = useState('')
  const [pesananDropOpen, setPesananDropOpen] = useState(false)
  const [pesananLoading, setPesananLoading]   = useState(false)
  const [selectedPesanan, setSelectedPesanan] = useState<PesananOption | null>(null)
  const [pesananAttachments, setPesananAttachments] = useState<PesananAttachment[]>([])
  const pesananTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [hargaFocused, setHargaFocused] = useState<Set<number>>(new Set())
  const [selectedRowIdx, setSelectedRowIdx] = useState<number | null>(null)
  const [checkedRows, setCheckedRows] = useState<Set<number>>(new Set())

  // ── Delete ────────────────────────────────────────────────────────────────
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)
  // Delivery remainder per baris: baris PO yang akan dibereskan (idx dalam `details`)
  const [settleLineIdx, setSettleLineIdx] = useState<number | null>(null)
  const [settlingLine, setSettlingLine]   = useState(false)

  // ── Audit trail ───────────────────────────────────────────────────────────
  const [auditOpen, setAuditOpen]             = useState(false)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  // ── Totals modal (subtotal / tax / grand total) ───────────────────────────
  const [totalsOpen, setTotalsOpen] = useState(false)

  // ── Print dropdown ────────────────────────────────────────────────────────
  const [printDropOpen, setPrintDropOpen] = useState(false)
  const printDropRef = useRef<HTMLDivElement>(null)

  const tableContainerRef = useRef<HTMLDivElement>(null)

  // ── Dynamic limit ─────────────────────────────────────────────────────────
  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const obs = new ResizeObserver((entries) => {
      const h    = entries[0]?.contentRect.height ?? el.clientHeight
      const rows = calcPageLimit(h)
      setLimit((prev) => { if (prev === rows) return prev; setPage(1); return rows })
    })
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  // ── Load cabang ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return
    setSelectedCabang(user.user_cabang)
    if (user.user_groupid === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then((r) => setCabangList((r.results ?? []).filter((c) => c.cabang_kode !== 'ALL')))
        .catch(() => {})
    } else {
      apiFetch<{ success: boolean; results: Cabang[] }>(API.cabangList)
        .then((res) => { if (res.success) setCabangList(res.results ?? []) })
        .catch(() => {})
    }
  }, [user])

  // ── Outside click handlers ────────────────────────────────────────────────
  useEffect(() => {
    if (!cabangOpen) return
    const h = (e: MouseEvent) => {
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [cabangOpen])

  useEffect(() => {
    if (!printDropOpen) return
    const h = (e: MouseEvent) => {
      if (printDropRef.current && !printDropRef.current.contains(e.target as Node)) setPrintDropOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [printDropOpen])

  useEffect(() => {
    if (!actionDropOpen) return
    const h = (e: MouseEvent) => {
      if (actionDropRef.current && !actionDropRef.current.contains(e.target as Node)) setActionDropOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [actionDropOpen])

  useEffect(() => {
    if (!receiveDropOpen) return
    const h = (e: MouseEvent) => {
      if (receiveDropRef.current && !receiveDropRef.current.contains(e.target as Node)) setReceiveDropOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [receiveDropOpen])

  useEffect(() => {
    if (!invoiceDropOpen) return
    const h = (e: MouseEvent) => {
      if (invoiceDropRef.current && !invoiceDropRef.current.contains(e.target as Node)) setInvoiceDropOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [invoiceDropOpen])

  useEffect(() => {
    if (!ctxMenu) return
    const close = () => setCtxMenu(null)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCtxMenu(null) }
    document.addEventListener('mousedown', close)
    document.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [ctxMenu])

  // ── Fetch list ────────────────────────────────────────────────────────────
  const fetchData = useCallback(async (
    pg: number, cab: string, q: string, lim: number,
    st: string, from: string, to: string,
    srt: { field: string; dir: SortDir } | null = null
  ) => {
    if (!cab) return
    setLoading(true); setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim), cabang: cab }
      if (q)    body.query         = q
      if (st)   body.filter_status = st
      if (from) body.filter_from   = from
      if (to)   body.filter_to     = to
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir ?? 'asc' }
      const r = await apiFetch<{ success: boolean; total: number; results: OrderRow[] }>(
        API.orderBeliList, { method: 'POST', body: toFormBody(body) }
      )
      if (r.success) { setData(r.results ?? []); setTotal(r.total ?? 0) }
      else { setError('Gagal memuat data.'); setData([]); setTotal(0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)
  }, [fetchData, page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort])

  // ── Load gudang & supplier saat form terbuka ──────────────────────────────
  useEffect(() => {
    if (!formOpen || !selectedCabang) return
    apiFetch<{ success: boolean; results: any[] }>(API.gudangList, {
      method: 'POST', body: toFormBody({ limit: '100', gudang_cabang: selectedCabang }),
    }).then((r) => {
      if (!r.success) return
      const opts: GudangOption[] = (r.results ?? []).map((g: any) => ({
        value: String(g.gudang_id), label: g.gudang_nama, gudang_kode: g.gudang_kode ?? '',
      }))
      setGudangOpts(opts)
      setDefaultGudang((prev) => prev || opts.find((g) => g.label === 'Gudang Besar')?.gudang_kode || '')
    }).catch(() => {})
  }, [formOpen, selectedCabang])

  // ── Supplier search debounce ──────────────────────────────────────────────
  useEffect(() => {
    if (!formOpen) return
    if (supplierTimerRef.current) clearTimeout(supplierTimerRef.current)
    supplierTimerRef.current = setTimeout(() => {
      setSupplierLoading(true)
      apiFetch<{ success: boolean; results: SupplierOption[] }>(API.orderBeliSupplierDropdown, {
        method: 'POST', body: toFormBody({ query: supplierSearch }),
      }).then((r) => { if (r.success) setSupplierOpts(r.results ?? []) })
        .catch(() => {}).finally(() => setSupplierLoading(false))
    }, 300)
  }, [supplierSearch, formOpen])

  // ── No. Pesanan search debounce ──────────────────────────────────────────
  useEffect(() => {
    if (!formOpen || !selectedCabang) return
    if (pesananTimerRef.current) clearTimeout(pesananTimerRef.current)
    pesananTimerRef.current = setTimeout(() => {
      setPesananLoading(true)
      apiFetch<{ success: boolean; results: any[] }>(API.suratPesananList, {
        method: 'POST',
        body: toFormBody({
          start: '0', limit: '50',
          cabang: selectedCabang,
          filter_status: 'Approved',
          query: pesananSearch,
        }),
      }).then((r) => {
        if (r.success) {
          setPesananOpts((r.results ?? []).map((o: any) => ({
            value:      String(o.omutasi_id),
            label:      o.omutasi_no,
            omutasi_id: String(o.omutasi_id),
            tanggal:    o.omutasi_tanggal ?? '',
            keterangan: o.omutasi_keterangan ?? '',
          })))
        }
      }).catch(() => {}).finally(() => setPesananLoading(false))
    }, 300)
  }, [pesananSearch, formOpen, selectedCabang])

  // ─── Helpers ──────────────────────────────────────────────────────────────
  const selectedCabangNama =
    cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama ||
    user?.user_cabangnama || '—'

  function handleRowContextMenu(e: React.MouseEvent, row: OrderRow) {
    e.preventDefault()
    const menuW = 240, menuH = 240
    const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
    const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
    setCtxMenu({ x, y, row })
  }

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() {
    setSearchInput(''); setSearch('')
    setFilterStatus(''); setFilterFrom(''); setFilterTo('')
    setPage(1)
    setSort(null)
  }

  // ── Clear form ────────────────────────────────────────────────────────────
  function clearForm() {
    setFormData(EMPTY_FORM)
    setDetails([emptyDetail()])
    setSupplierSearch('')
    setSelectedPesanan(null)
    setPesananSearch('')
    setPesananOpts([])
    setPesananAttachments([])
    setSelectedRowIdx(null)
    setCheckedRows(new Set())
    setDefaultGudang('')
  }

  // ── Lampiran surat pesanan (read-only, ikut No. Pesanan yang dipilih) ─────
  async function fetchPesananAttachments(orderId: string) {
    try {
      const r = await apiFetch<{ success: boolean; results: PesananAttachment[] }>(
        API.suratPesananAttachmentList + `?order_id=${orderId}`)
      setPesananAttachments(r.success ? (r.results ?? []) : [])
    } catch { setPesananAttachments([]) }
  }

  // ── Select No. Pesanan → load detail_order_mutasi + harga Purchase ────────
  async function applyPesanan(opt: PesananOption) {
    setPesananDropOpen(false)
    setSelectedPesanan(opt)
    setPesananSearch(opt.label)
    fetchPesananAttachments(opt.omutasi_id)
    try {
      const r = await apiFetch<{ success: boolean; master: any; details: any[] }>(
        `${API.suratPesananDetail}?order_id=${opt.omutasi_id}`
      )
      if (!r.success) { toast.error('Gagal memuat detail surat pesanan.'); return }

      const rawDetails = r.details ?? []
      const kodes = rawDetails.map((d: any) => d.produk_kode).filter(Boolean) as string[]

      // Bulk fetch Purchase prices
      let priceMap: Record<string, number> = {}
      if (kodes.length > 0) {
        const pr = await apiFetch<{ success: boolean; prices: Record<string, number> }>(
          API.orderBeliProdukPrice, { method: 'POST', body: toFormBody({ kodes: JSON.stringify(kodes) }) }
        )
        if (pr.success) priceMap = pr.prices
      }

      setDetails(rawDetails.length > 0 ? rawDetails.map((d: any) => {
        const harga  = priceMap[d.produk_kode] ?? 0
        const jumlah = Number(d.domutasi_jumlah)
        return {
          dorder_produk: Number(d.domutasi_produk),
          dorder_satuan: d.domutasi_satuan ?? '',
          dorder_jumlah: jumlah,
          dorder_harga:  harga,
          dorder_diskon: 0,
          dorder_total:  jumlah * harga,
          dorder_gudang: d.domutasi_gudang ?? '',
          produk_kode:   d.produk_kode,
          produk_nama:   d.produk_nama,
          fromPesanan:   true,
          satuanOpts:    d.domutasi_satuan ? [{ value: d.domutasi_satuan, label: d.domutasi_satuan }] : [],
        }
      }) : [emptyDetail()])
    } catch { toast.error('Gagal memuat detail surat pesanan.') }
  }

  // ── Open add ──────────────────────────────────────────────────────────────
  async function openAdd() {
    setFormData(EMPTY_FORM)
    setDetails([emptyDetail()])
    setSupplierSearch('')
    setSelectedPesanan(null)
    setPesananSearch('')
    setPesananOpts([])
    setPesananAttachments([])
    setAuditRow(null)
    setSelectedRowIdx(null)
    setCheckedRows(new Set())
    setDefaultGudang('')
    setFormOpen(true)
    // PPN default tercentang, nilai diambil dari app_setting (tax_po)
    try {
      const r = await apiFetch<{ success: boolean; ppn: number }>(API.orderBeliPpnSetting)
      setFormData((f) => ({ ...f, order_ppn: 1, order_ppn_nominal: r.success ? r.ppn : 0 }))
    } catch {
      setFormData((f) => ({ ...f, order_ppn: 1 }))
    }
  }

  // ── Open edit ─────────────────────────────────────────────────────────────
  async function openEdit(row: OrderRow) {
    setCtxMenu(null)
    setSelectedRowIdx(null)
    setCheckedRows(new Set())
    setDefaultGudang('')
    try {
      const r = await apiFetch<{ success: boolean; master: any; details: DetailItem[] }>(
        `${API.orderBeliDetail}?order_id=${row.order_id}`
      )
      if (!r.success) { toast.error('Gagal memuat detail.'); return }
      setFormData({
        order_id:         row.order_id,
        order_tanggal:    r.master.order_tanggal?.slice(0, 10) ?? '',
        order_supplier:   String(r.master.order_supplier ?? ''),
        order_carabayar:  r.master.order_carabayar ?? 'Tunai',
        order_keterangan:  r.master.order_keterangan ?? '',
        order_status:      r.master.order_status ?? 'Open Order',
        order_type:        r.master.order_type ?? 'Purchase Order',
        order_ppn:         Number(r.master.order_ppn ?? 0),
        order_ppn_nominal: Number(r.master.order_ppn_nominal ?? 0),
        order_bpom:        Number(r.master.order_bpom ?? 0),
      })
      setSupplierSearch(r.master.supplier_nama ?? '')
      if (r.master.order_pesanan && r.master.pesanan_no) {
        const pesOpt: PesananOption = {
          value:      String(r.master.order_pesanan),
          label:      r.master.pesanan_no,
          omutasi_id: String(r.master.order_pesanan),
          tanggal:    r.master.pesanan_tanggal ?? '',
          keterangan: r.master.pesanan_keterangan ?? '',
        }
        setSelectedPesanan(pesOpt)
        setPesananSearch(r.master.pesanan_no)
        fetchPesananAttachments(pesOpt.omutasi_id)
      } else {
        setSelectedPesanan(null)
        setPesananSearch('')
        setPesananAttachments([])
      }
      setDetails(r.details.length > 0 ? r.details.map((d) => {
        const sat = d.dorder_satuan ?? ''
        return {
          dorder_id:      d.dorder_id,
          dorder_produk:  Number(d.dorder_produk),
          dorder_satuan:  sat,
          dorder_jumlah:  Number(d.dorder_jumlah),
          dorder_harga:   Number(d.dorder_harga),
          dorder_diskon:  Number(d.dorder_diskon ?? 0),
          dorder_total:   Number(d.dorder_total ?? 0),
          dorder_gudang:  d.dorder_gudang ?? '',
          dorder_status:  d.dorder_status,
          dorder_received: Number(d.dorder_received ?? 0),
          produk_kode:    d.produk_kode,
          produk_nama:    d.produk_nama,
          satuanOpts:     sat ? [{ value: sat, label: sat }] : [],
        }
      }) : [emptyDetail()])
      setAuditRow(row)
      setFormOpen(true)
    } catch { toast.error('Gagal memuat data.') }
  }

  // ── Detail helpers ────────────────────────────────────────────────────────
  function addDetailRow() {
    setDetails((p) => { setSelectedRowIdx(p.length); return [...p, { ...emptyDetail(), dorder_gudang: defaultGudang }] })
  }

  // Credit Note: isi grid dari baris invoice yang dipilih di picker. Baris hasil
  // CN tidak dapat diedit manual (produk/qty/harga terkunci ke invoice asal) dan
  // masih bersifat sementara sampai user menekan Simpan.
  function applyCreditNoteLines(picked: CreditNotePickedLine[]) {
    setDetails((prev) => {
      // Baris kosong bawaan form baru (belum diisi produk) dibuang — bukan
      // baris CN sungguhan, jadi tidak perlu dipertahankan begitu picker dipakai.
      const existing = prev.filter((d) => d.dorder_produk > 0)
      const existingRefLines = new Set(existing.map((d) => d.dorder_ref_line).filter(Boolean))

      // Tambahkan HANYA baris yang belum ada di grid (hindari duplikat kalau
      // user membuka picker lagi dan memilih baris invoice yang sama).
      // Qty & Total disimpan NEGATIF — CN adalah pengurang: stok inventory
      // berkurang saat posting, dan tagihan/AP terbalik (kredit) di invoice.
      const newRows: DetailItem[] = picked
        .filter((p) => !existingRefLines.has(p.ref_line))
        .map((p) => {
          const qty   = -Math.abs(p.qty)
          const harga = p.harga
          return {
            dorder_produk:  parseInt(p.produk_id),
            dorder_satuan:  p.satuan,
            dorder_jumlah:  qty,
            dorder_harga:   harga,
            dorder_diskon:  0,
            dorder_total:   qty * harga,
            dorder_ppn_value: -Math.abs(p.ppn),
            dorder_gudang:  p.gudang,
            dorder_status:  'Open',
            produk_kode:    p.produk_kode,
            produk_nama:    p.produk_nama,
            satuanOpts:     p.satuan ? [{ value: p.satuan, label: p.satuan }] : [],
            dorder_ref_invoice: p.ref_invoice,
            dorder_ref_line:    p.ref_line,
            refInvoiceNo:       p.invoice_no,
          }
        })

      const skipped = picked.length - newRows.length
      if (skipped > 0) toast.info(`${skipped} baris dilewati karena sudah ada di daftar.`)
      toast.success(`${newRows.length} baris ditambahkan dari invoice. Klik Simpan untuk menyimpan Credit Note.`)

      setSelectedRowIdx(existing.length) // pilih baris pertama yang baru ditambahkan
      return [...existing, ...newRows]
    })
    setCheckedRows(new Set())
  }
  function removeDetailRow(idx: number) {
    setDetails((p) => p.filter((_, i) => i !== idx))
    setSelectedRowIdx((s) => (s === idx ? null : s !== null && s > idx ? s - 1 : s))
    setCheckedRows((prev) => {
      const n = new Set<number>()
      prev.forEach((i) => { if (i < idx) n.add(i); else if (i > idx) n.add(i - 1) })
      return n
    })
  }

  function removeCheckedRows() {
    if (checkedRows.size === 0) return
    setDetails((p) => p.filter((_, i) => !checkedRows.has(i)))
    setSelectedRowIdx(null)
    setCheckedRows(new Set())
    setDefaultGudang('')
  }
  function toggleCheckedRow(idx: number) {
    setCheckedRows((prev) => { const n = new Set(prev); n.has(idx) ? n.delete(idx) : n.add(idx); return n })
  }
  function updateDetailField<K extends keyof DetailItem>(idx: number, field: K, value: DetailItem[K]) {
    setDetails((p) => {
      const n = [...p]
      const row = { ...n[idx], [field]: value }
      // recalculate total whenever harga/jumlah/diskon changes
      if (field === 'dorder_harga' || field === 'dorder_jumlah' || field === 'dorder_diskon') {
        const jumlah = field === 'dorder_jumlah' ? Number(value) : Number(row.dorder_jumlah)
        const harga  = field === 'dorder_harga'  ? Number(value) : Number(row.dorder_harga)
        const diskon = field === 'dorder_diskon' ? Number(value) : Number(row.dorder_diskon)
        row.dorder_total = jumlah * harga * (1 - diskon / 100)
      }
      n[idx] = row
      return n
    })
  }
  function applyProdukToRow(idx: number, opt: ProdukOption, satuanOpts: SatuanOpt[]) {
    const harga       = opt.purchase_price ?? 0
    const jumlah      = 1
    const defaultSat  = opt.produk_satuan_beli || opt.produk_satuan_pakai || ''
    setDetails((p) => {
      const n = [...p]
      n[idx] = {
        ...n[idx],
        dorder_produk: parseInt(opt.value),
        dorder_satuan: defaultSat,
        satuanOpts,
        produk_kode:   opt.produk_kode,
        produk_nama:   opt.label,
        dorder_harga:  harga,
        dorder_total:  jumlah * harga * (1 - (n[idx].dorder_diskon || 0) / 100),
      }
      return n
    })
  }

  const subtotal    = details.reduce((sum, d) => sum + (d.dorder_total || 0), 0)
  const taxTotal    = formData.order_ppn === 1 ? subtotal * (formData.order_ppn_nominal / 100) : 0
  const grandTotal  = subtotal + taxTotal

  // PO terkunci: sedang mengedit PO yang statusnya bukan Open Order (sudah ada penerimaan/invoice).
  // Header masih boleh diubah, tapi item/PPN/Clear/Tambah Baris dibekukan.
  const poLocked = !!formData.order_id && formData.order_status !== 'Open Order'
  // Baris item tetap bisa ditambah/dihapus selama Open Order ATAU Confirmed (belum ada
  // penerimaan/invoice). Kalau PO Confirmed diubah barisnya lalu disimpan, backend akan
  // menurunkan status kembali ke Open Order supaya harus di-Confirm ulang.
  const canEditLines = !formData.order_id || ['Open Order', 'Confirmed'].includes(formData.order_status)
  // Returned Order = dokumen retur / Credit Note atas invoice yang sudah diposting.
  const isReturnedOrder = formData.order_type === 'Returned Order'
  // Simpan tersedia untuk semua status kecuali Batal/Invoiced (backend menolak keduanya).
  // Untuk status selain Open Order/Confirmed, Simpan hanya menyimpan field header — baris
  // item tetap terkunci (canEditLines=false) dan diabaikan backend.
  const canSaveForm = !formData.order_id || !['Batal', 'Invoiced'].includes(formData.order_status)

  // ── Save (returns saved order_id or null on failure) ─────────────────────
  async function doSave(): Promise<string | null> {
    if (!formData.order_supplier) { toast.error('Supplier wajib dipilih.'); return null }
    const validDetails = details.filter((d) => d.dorder_produk > 0)
    if (validDetails.length === 0) {
      toast.error(isReturnedOrder
        ? 'Pilih minimal satu item lewat Credit Note sebelum menyimpan.'
        : 'Minimal satu item produk harus diisi.')
      return null
    }
    const isEdit = formData.order_id !== ''
    const r = await apiFetch<{ success: boolean; message: string; order_id?: number }>(
      isEdit ? API.orderBeliUpdate : API.orderBeliCreate,
      {
        method: 'POST',
        body: toFormBody({
          order_id:          formData.order_id,
          order_tanggal:     formData.order_tanggal,
          order_supplier:    formData.order_supplier,
          order_pesanan:     selectedPesanan?.omutasi_id ?? '',
          order_carabayar:   formData.order_carabayar,
          order_keterangan:  formData.order_keterangan,
          order_status:      formData.order_status,
          order_type:        formData.order_type,
          order_ppn:         String(formData.order_ppn),
          order_ppn_nominal: String(formData.order_ppn_nominal),
          order_bpom:        String(formData.order_bpom),
          order_bu:          selectedCabang,
          details:           JSON.stringify(validDetails),
        }),
      }
    )
    if (!r.success) { toast.error(r.message); return null }
    // return the saved id (for create: r.order_id; for edit: formData.order_id)
    return isEdit ? formData.order_id : String(r.order_id ?? '')
  }

  async function handleSave() {
    setFormSaving(true)
    try {
      const savedId = await doSave()
      if (savedId) {
        toast.success(formData.order_id ? 'Order Beli berhasil diperbarui.' : 'Order Beli berhasil dibuat.')
        setFormOpen(false)
        fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)
      }
    } catch { toast.error('Gagal menyimpan data.')
    } finally { setFormSaving(false) }
  }

  // ── Delete ────────────────────────────────────────────────────────────────
  function promptDelete(ids: string[]) { setDeleteIds(ids); setDeleteConfirm(true); setCtxMenu(null) }

  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.orderBeliDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(deleteIds.map(Number)) }),
      })
      if (r.success) {
        toast.success(r.message); setSelectedIds(new Set())
        fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)
      } else { toast.error(r.message) }
    } catch { toast.error('Gagal menghapus data.')
    } finally { setDeleting(false); setDeleteConfirm(false) }
  }

  // Delivery remainder per baris — buka konfirmasi untuk baris idx.
  function promptSettleLine(idx: number) { setSettleLineIdx(idx) }

  async function handleSettleLine() {
    if (settleLineIdx === null) return
    const line = details[settleLineIdx]
    if (!line?.dorder_id) { toast.error('Baris belum tersimpan.'); setSettleLineIdx(null); return }
    setSettlingLine(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string; order_status?: string }>(API.orderBeliCloseLine, {
        method: 'POST', body: toFormBody({ order_id: formData.order_id, dorder_id: line.dorder_id }),
      })
      if (r.success) {
        toast.success(r.message)
        // Sinkronkan status PO di form + refresh baris dari server.
        if (r.order_status) setFormData((f) => ({ ...f, order_status: r.order_status! }))
        await refreshEditLines()
        fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)
      } else { toast.error(r.message) }
    } catch { toast.error('Gagal menutup sisa quantity baris.')
    } finally { setSettlingLine(false); setSettleLineIdx(null) }
  }

  // Muat ulang baris detail PO yang sedang dibuka di modal (setelah settle).
  async function refreshEditLines() {
    if (!formData.order_id) return
    try {
      const r = await apiFetch<{ success: boolean; details: DetailItem[] }>(
        `${API.orderBeliDetail}?order_id=${formData.order_id}`
      )
      if (!r.success) return
      setDetails(r.details.map((d) => {
        const sat = d.dorder_satuan ?? ''
        return {
          dorder_id:     d.dorder_id,
          dorder_produk: Number(d.dorder_produk),
          dorder_satuan: sat,
          dorder_jumlah: Number(d.dorder_jumlah),
          dorder_harga:  Number(d.dorder_harga),
          dorder_diskon: Number(d.dorder_diskon ?? 0),
          dorder_total:  Number(d.dorder_total ?? 0),
          dorder_gudang: d.dorder_gudang ?? '',
          dorder_status: d.dorder_status,
          dorder_received: Number(d.dorder_received ?? 0),
          produk_kode:   d.produk_kode,
          produk_nama:   d.produk_nama,
          satuanOpts:    sat ? [{ value: sat, label: sat }] : [],
        }
      }))
    } catch { /* diamkan — status form sudah di-update dari respons */ }
  }

  // ── Quick status ──────────────────────────────────────────────────────────
  async function quickUpdateStatus(orderId: string, status: string) {
    setCtxMenu(null)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.orderBeliUpdateStatus, {
        method: 'POST', body: toFormBody({ order_id: orderId, order_status: status }),
      })
      if (r.success) { toast.success(r.message); fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort) }
      else { toast.error(r.message) }
    } catch { toast.error('Gagal mengubah status.') }
  }

  // ── Action: Confirmed (dengan dialog konfirmasi) ────────────────────────────
  async function handleConfirmStatus() {
    if (!singleSelectedOrder) return
    setConfirmingStatus(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.orderBeliUpdateStatus, {
        method: 'POST', body: toFormBody({ order_id: singleSelectedOrder.order_id, order_status: 'Confirmed' }),
      })
      if (r.success) {
        toast.success(r.message)
        fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)
      } else { toast.error(r.message) }
    } catch { toast.error('Gagal mengubah status.')
    } finally { setConfirmingStatus(false); setConfirmStatusOpen(false) }
  }

  // ── Action: Cancel PO (hanya Open Order / Confirmed) ─────────────────────────
  async function handleCancelPo() {
    if (!singleSelectedOrder) return
    setCancellingPo(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.orderBeliCancel, {
        method: 'POST', body: toFormBody({ order_id: singleSelectedOrder.order_id }),
      })
      if (r.success) {
        toast.success(r.message)
        setSelectedIds(new Set())
        fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)
      } else { toast.error(r.message) }
    } catch { toast.error('Gagal membatalkan PO.')
    } finally { setCancellingPo(false); setCancelPoOpen(false) }
  }

  // ── Selection ─────────────────────────────────────────────────────────────
  // Seleksi hanya boleh satu baris — mencentang baris lain menggantikan yang sebelumnya.
  function toggleSelect(id: string) {
    setSelectedIds((prev) => prev.has(id) ? new Set() : new Set([id]))
  }

  // ── Receive dropdown: aktif hanya jika ada baris PO yang dicentang ─────────
  // Fallback ke `restoredOrder` (fetch mandiri by ID) kalau row-nya tidak ada
  // di `data` (list halaman saat ini) — mis. setelah restore dari URL param
  // saat navigate(-1) dari InventoryDetailPage, sebelum `data` sempat memuat
  // ulang halaman yang memuat baris tsb.
  const singleSelectedOrder = selectedIds.size === 1
    ? data.find((r) => selectedIds.has(r.order_id))
      ?? (restoredOrder && selectedIds.has(restoredOrder.order_id) ? restoredOrder : null)
    : null
  const canGenerateReceipt = singleSelectedOrder != null
    && ['Confirmed', 'Partial Received'].includes(singleSelectedOrder.order_status)
  // PO Returned Order (Credit Note) memakai alur Receive terpisah (ReceiveCreditNoteModal) —
  // lebih sederhana, tidak ada input qty/batch/No. Surat Jalan.
  const isSelectedReturnedOrder = singleSelectedOrder?.order_type === 'Returned Order'
  // Generate Invoice hanya aktif saat PO sudah/sebagian diterima barangnya
  const canGenerateInvoice = singleSelectedOrder != null
    && ['Received', 'Partial Received'].includes(singleSelectedOrder.order_status)
  // Dropdown Invoice tetap menyala saat sudah Invoiced (untuk akses Invoice Journal),
  // walau Generate Invoice-nya di-disable.
  const canOpenInvoiceMenu = singleSelectedOrder != null
    && ['Received', 'Partial Received', 'Invoiced'].includes(singleSelectedOrder.order_status)
  // Hapus hanya untuk PO Open Order
  const canDeleteSelected = singleSelectedOrder != null && singleSelectedOrder.order_status === 'Open Order'
  // Confirmed hanya untuk PO yang masih Open Order (belum diproses lebih lanjut)
  // DAN hanya oleh user yang punya hak akses 'S' atas halaman ini.
  const canConfirm = canShow && singleSelectedOrder != null && singleSelectedOrder.order_status === 'Open Order'
  // Cancel PO hanya untuk PO yang belum ada penerimaan/invoice sama sekali
  const canCancelPo = singleSelectedOrder != null
    && ['Open Order', 'Confirmed'].includes(singleSelectedOrder.order_status)
  // Cancel Remaining Qty: bereskan sisa order di modal edit — hanya PO Partial Received
  // (guard invoice-posted diverifikasi di backend saat aksi dijalankan)
  const canCancelRemaining = !!formData.order_id && formData.order_status === 'Partial Received'

  // selected supplier label for display
  const selectedSupplierLabel = supplierOpts.find((o) => o.value === formData.order_supplier)?.label
    ?? (formData.order_supplier ? supplierSearch : '')

  // ── Restore Receipt List dari URL (?receipt_list=<order_id>&receipt_expand=<receipt_id>) ──
  // Dipicu saat navigate(-1) dari InventoryDetailPage (atau halaman lain)
  // mengembalikan URL ini persis seperti sebelum modal Receipt List dibuka —
  // browser history TIDAK menyimpan state modal (itu cuma useState lokal), jadi
  // param URL inilah yang jadi sumber kebenaran utk memulihkannya. Fetch row PO
  // MANDIRI by ID (bukan bergantung pada `data`/list halaman saat ini, yang
  // mungkin beda halaman/filter saat kembali) via param backend `order_id` baru.
  //
  // `receiptListRestoredRef` dipakai 2 tahap: begin (cegah efek ini jalan dua
  // kali) lalu done (baru di-set SETELAH proses restore benar2 selesai —
  // termasuk kasus tanpa param sama sekali) — supaya efek sinkron URL di bawah
  // tidak sempat menghapus param sebelum fetch restore selesai (race).
  useEffect(() => {
    if (receiptListRestoredRef.current !== 'idle') return
    if (!selectedCabang) return // tunggu cabang siap (dibutuhkan endpoint list)
    receiptListRestoredRef.current = 'pending'
    const orderId = searchParams.get('receipt_list')
    if (!orderId) { receiptListRestoredRef.current = 'done'; return }
    apiFetch<{ success: boolean; results: OrderRow[] }>(
      API.orderBeliList, { method: 'POST', body: toFormBody({ order_id: orderId, start: '0', limit: '1' }) }
    ).then((r) => {
      const row = r.success ? (r.results ?? [])[0] : null
      if (row) {
        setRestoredOrder(row)
        setSelectedIds(new Set([row.order_id]))
        setReceiptListExpandedId(searchParams.get('receipt_expand'))
        setReceiptListOpen(true)
      } else {
        setSearchParams((sp) => { sp.delete('receipt_list'); sp.delete('receipt_expand'); return sp }, { replace: true })
      }
    }).catch(() => {
      setSearchParams((sp) => { sp.delete('receipt_list'); sp.delete('receipt_expand'); return sp }, { replace: true })
    }).finally(() => { receiptListRestoredRef.current = 'done' })
  }, [selectedCabang, searchParams, setSearchParams])

  // ── Sinkron URL saat Receipt List dibuka/ditutup atau expand berubah (arah sebaliknya) ──
  useEffect(() => {
    if (receiptListRestoredRef.current !== 'done') return // hindari race dgn efek restore di atas
    setSearchParams((sp) => {
      if (receiptListOpen && singleSelectedOrder) {
        sp.set('receipt_list', singleSelectedOrder.order_id)
        if (receiptListExpandedId) sp.set('receipt_expand', receiptListExpandedId)
        else sp.delete('receipt_expand')
      } else {
        sp.delete('receipt_list')
        sp.delete('receipt_expand')
      }
      return sp
    }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receiptListOpen, singleSelectedOrder?.order_id, receiptListExpandedId])

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Order Pembelian' }]}
        title={
          <div className="flex items-center gap-3 leading-none">
            <span>Order Pembelian (PO)</span>

            {/* ── Grup toolbar Action / Receive / Invoice / Cetak — satu unit menyatu ── */}
            <div className="flex items-stretch self-center rounded-lg border border-gray-300 divide-x divide-gray-300 bg-white">
              {/* ── Action dropdown (Confirmed / Cetak PO / Cetak PO dengan Harga) ── */}
              <div className="relative" ref={actionDropRef}>
                <button
                  type="button"
                  disabled={!singleSelectedOrder}
                  onClick={() => setActionDropOpen((v) => !v)}
                  className={cn(
                    'flex items-center gap-1.5 h-8 px-3 text-[13px] font-medium transition-colors rounded-l-[7px]',
                    'disabled:text-gray-300 disabled:cursor-not-allowed',
                    singleSelectedOrder
                      ? 'text-gray-900 bg-gray-100 hover:bg-gray-200'
                      : 'text-gray-700 hover:bg-gray-50'
                  )}
                >
                  <ListChecks className="w-3.5 h-3.5" />
                  Action
                  <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', actionDropOpen && 'rotate-180')} />
                </button>
                {actionDropOpen && (
                  <div className="absolute left-0 top-full mt-1.5 w-[240px] bg-white border border-gray-200 rounded-lg shadow-theme-lg z-50 py-1 overflow-hidden">
                    <button
                      type="button"
                      disabled={!canConfirm}
                      title={!canShow ? 'Anda tidak punya wewenang meng-Confirm PO.'
                        : singleSelectedOrder && !canConfirm ? 'Hanya tersedia untuk PO berstatus Open Order' : undefined}
                      onClick={() => {
                        if (!canConfirm) return
                        setConfirmStatusOpen(true)
                        setActionDropOpen(false)
                      }}
                      className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                    >
                      Confirmed
                    </button>
                    <div className="h-px bg-gray-100 mx-1" />
                    <button
                      type="button"
                      onClick={() => {
                        if (!singleSelectedOrder) return
                        fetchAndPrintPO(singleSelectedOrder.order_id, false)
                        setActionDropOpen(false)
                      }}
                      className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors"
                    >
                      Cetak PO
                    </button>
                    <div className="h-px bg-gray-100 mx-1" />
                    <button
                      type="button"
                      onClick={() => {
                        if (!singleSelectedOrder) return
                        fetchAndPrintPO(singleSelectedOrder.order_id, true)
                        setActionDropOpen(false)
                      }}
                      className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors"
                    >
                      Cetak PO dengan Harga
                    </button>
                    <div className="h-px bg-gray-200 mt-1.5 mb-1 mx-1" />
                    <button
                      type="button"
                      disabled={!canCancelPo}
                      title={singleSelectedOrder && !canCancelPo ? 'Hanya tersedia untuk PO berstatus Open Order atau Confirmed' : undefined}
                      onClick={() => {
                        if (!canCancelPo) return
                        setCancelPoOpen(true)
                        setActionDropOpen(false)
                      }}
                      className="w-full flex items-center gap-2 text-left px-3.5 py-2 text-[13px] font-medium text-red-600 hover:bg-red-50 transition-colors disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                    >
                      <span className="flex-1">Cancel PO</span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-red-100 text-red-700">
                        Batal
                      </span>
                    </button>
                  </div>
                )}
              </div>

              <div className="relative" ref={receiveDropRef}>
                <button
                  type="button"
                  disabled={!singleSelectedOrder}
                  onClick={() => setReceiveDropOpen((v) => !v)}
                  className={cn(
                    'flex items-center gap-1.5 h-8 px-3 text-[13px] font-medium transition-colors',
                    'disabled:text-gray-300 disabled:cursor-not-allowed',
                    singleSelectedOrder
                      ? 'text-gray-900 bg-gray-100 hover:bg-gray-200'
                      : 'text-gray-700 hover:bg-gray-50'
                  )}
                >
                  <PackageCheck className="w-3.5 h-3.5" />
                  Receive
                  <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', receiveDropOpen && 'rotate-180')} />
                </button>
                {receiveDropOpen && (
                  <div className="absolute left-0 top-full mt-1.5 w-[240px] bg-white border border-gray-200 rounded-lg shadow-theme-lg z-50 py-1 overflow-hidden">
                    <button
                      type="button"
                      disabled={!canGenerateReceipt}
                      title={singleSelectedOrder && !canGenerateReceipt ? 'Hanya tersedia untuk PO berstatus Confirmed atau Partial Received' : undefined}
                      onClick={() => {
                        if (!canGenerateReceipt || !singleSelectedOrder) return
                        if (isSelectedReturnedOrder) {
                          setReceiveCnTarget({
                            order_id: singleSelectedOrder.order_id,
                            order_no: singleSelectedOrder.order_no,
                            order_bu: singleSelectedOrder.order_bu,
                            supplier_nama: singleSelectedOrder.supplier_nama,
                            supplier_kode: singleSelectedOrder.supplier_kode,
                            cabang_nama: cabangList.find((c) => c.cabang_kode === singleSelectedOrder.order_bu)?.cabang_nama ?? null,
                          })
                        } else {
                          setReceiveTarget({
                            order_id:         singleSelectedOrder.order_id,
                            order_no:         singleSelectedOrder.order_no,
                            order_bu:         singleSelectedOrder.order_bu,
                            order_keterangan: singleSelectedOrder.order_keterangan,
                            supplier_nama:    singleSelectedOrder.supplier_nama,
                            supplier_kode:    singleSelectedOrder.supplier_kode,
                            cabang_nama:      cabangList.find((c) => c.cabang_kode === singleSelectedOrder.order_bu)?.cabang_nama ?? null,
                            order_status:     singleSelectedOrder.order_status,
                            order_status_acc: singleSelectedOrder.order_status_acc,
                          })
                        }
                        setReceiveDropOpen(false)
                      }}
                      className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                    >
                      {isSelectedReturnedOrder ? 'Receive Credit Note' : 'Generate Product Receipt'}
                    </button>
                    <div className="h-px bg-gray-100 mx-1" />
                    <button
                      type="button"
                      onClick={() => { setReceiptListExpandedId(null); setReceiptListOpen(true); setReceiveDropOpen(false) }}
                      className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors"
                    >
                      Receipt List
                    </button>
                  </div>
                )}
              </div>

              {/* ── Invoice dropdown ── */}
              <div className="relative" ref={invoiceDropRef}>
                <button
                  type="button"
                  disabled={!canOpenInvoiceMenu}
                  title={singleSelectedOrder && !canOpenInvoiceMenu ? 'Invoice hanya untuk PO yang barangnya sudah diterima' : undefined}
                  onClick={() => setInvoiceDropOpen((v) => !v)}
                  className={cn(
                    'flex items-center gap-1.5 h-8 px-3 text-[13px] font-medium transition-colors rounded-r-[7px]',
                    'disabled:text-gray-300 disabled:cursor-not-allowed',
                    canOpenInvoiceMenu
                      ? 'text-gray-900 bg-gray-100 hover:bg-gray-200'
                      : 'text-gray-700 hover:bg-gray-50'
                  )}
                >
                  <Calculator className="w-3.5 h-3.5" />
                  Invoice
                  <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', invoiceDropOpen && 'rotate-180')} />
                </button>
                {invoiceDropOpen && (
                  <div className="absolute left-0 top-full mt-1.5 w-[240px] bg-white border border-gray-200 rounded-lg shadow-theme-lg z-50 py-1 overflow-hidden">
                    <button
                      type="button"
                      disabled={!canGenerateInvoice}
                      title={singleSelectedOrder && !canGenerateInvoice
                        ? (singleSelectedOrder.order_status === 'Invoiced'
                            ? 'PO sudah selesai di-invoice'
                            : 'Hanya tersedia untuk PO berstatus Received atau Partial Received')
                        : undefined}
                      onClick={() => {
                        if (!canGenerateInvoice || !singleSelectedOrder) return
                        if (isSelectedReturnedOrder) {
                          setInvoiceCnTarget({
                            order_id: singleSelectedOrder.order_id,
                            order_no: singleSelectedOrder.order_no,
                            order_bu: singleSelectedOrder.order_bu,
                            supplier_nama: singleSelectedOrder.supplier_nama,
                            supplier_kode: singleSelectedOrder.supplier_kode,
                          })
                        } else {
                          setInvoiceTarget({
                            order_id: singleSelectedOrder.order_id,
                            order_no: singleSelectedOrder.order_no,
                            order_bu: singleSelectedOrder.order_bu,
                          })
                        }
                        setInvoiceDropOpen(false)
                      }}
                      className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                    >
                      {isSelectedReturnedOrder ? 'Invoice Credit Note' : 'Generate Invoice'}
                    </button>
                    <div className="h-px bg-gray-100 mx-1" />
                    <button
                      type="button"
                      onClick={() => {
                        setInvoiceJournalTarget(singleSelectedOrder
                          ? { order_no: singleSelectedOrder.order_no, cabang: singleSelectedOrder.order_bu }
                          : null)
                        setInvoiceJournalOpen(true)
                        setInvoiceDropOpen(false)
                      }}
                      className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors"
                    >
                      Invoice Journal
                    </button>
                  </div>
                )}
              </div>

            </div>
          </div>
        }
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
            <span className="hidden sm:inline">Cabang :</span>
            <button
              type="button"
              onClick={() => setCabangOpen((v) => !v)}
              className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors"
            >
              <span className="truncate">{selectedCabangNama}</span>
              <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                {cabangList.length === 0 && <p className="px-3 py-3 text-center text-theme-xs text-gray-400">Tidak ada cabang</p>}
                {cabangList.map((c) => {
                  const active = c.cabang_kode === selectedCabang
                  return (
                    <button key={c.cabang_id} type="button"
                      onClick={() => { setSelectedCabang(c.cabang_kode); setCabangOpen(false); setPage(1) }}
                      className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                        active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}
                    >
                      <span className="flex-1 truncate">
                        {c.cabang_nama}<span className="text-gray-400 font-normal"> - {c.cabang_kode}</span>
                      </span>
                      {active && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        }
      />

      {/* Toolbar */}
      <Toolbar className="border-gray-300">
        <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAdd} style={{ zoom: '90%' }}>
          Tambah
        </Button>
        <Button size="sm" variant="outline" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
          disabled={!canDeleteSelected}
          title={singleSelectedOrder && !canDeleteSelected ? 'Hanya PO berstatus Open Order yang dapat dihapus' : undefined}
          onClick={() => singleSelectedOrder && promptDelete([singleSelectedOrder.order_id])} style={{ zoom: '90%' }}
          className={cn(canDeleteSelected && 'border-red-300 text-red-600 hover:bg-red-50 hover:border-red-400')}>
          Hapus
        </Button>
        <ToolbarDivider />

        <select value={filterStatus} onChange={(e) => { setFilterStatus(e.target.value); setPage(1) }}
          className="h-7 border border-gray-300 rounded text-[12px] text-gray-700 px-1.5 bg-white focus:outline-none focus:border-brand-400">
          <option value="">Semua Status</option>
          {STATUS_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>

        <input type="date" value={filterFrom} onChange={(e) => { setFilterFrom(e.target.value); setPage(1) }}
          className="h-7 border border-gray-300 rounded text-[12px] text-gray-700 px-1.5 bg-white focus:outline-none focus:border-brand-400" />
        <span className="text-xs text-gray-400">–</span>
        <input type="date" value={filterTo} onChange={(e) => { setFilterTo(e.target.value); setPage(1) }}
          className="h-7 border border-gray-300 rounded text-[12px] text-gray-700 px-1.5 bg-white focus:outline-none focus:border-brand-400" />

        <ToolbarDivider />
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari nomor / supplier..." />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}>
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      {/* Table */}
      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<OrderRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.order_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowContextMenu={handleRowContextMenu}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.order_id === r.order_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.order_id) ? 'bg-blue-50' : undefined
          }
          columns={[
            {
              key: '_check',
              header: '',
              className: 'w-[36px]', align: 'center',
              cell: (r) => (
                <input type="checkbox" checked={selectedIds.has(r.order_id)}
                  onChange={() => toggleSelect(r.order_id)}
                  onClick={(e) => e.stopPropagation()} className="cursor-pointer" />
              ),
            },
            {
              key: 'order_no', header: 'No. PO', sortable: true, className: 'w-[160px]',
              cell: (r) => (
                <button type="button" className="font-medium text-brand-600 hover:underline text-left"
                  onClick={() => openEdit(r)}>
                  {r.order_no}
                </button>
              ),
            },
            {
              key: 'pesanan_no', header: 'No. Pesanan', className: 'w-[140px]',
              cell: (r) => (!r.order_pesanan || r.order_pesanan === '0') ? '-' : (r.pesanan_no || '-'),
            },
            {
              key: 'order_tanggal', header: 'Tanggal', sortable: true, className: 'w-[95px]',
              cell: (r) => formatDate(r.order_tanggal),
            },
            {
              key: 'supplier_kode', header: 'Kode Sup.', className: 'w-[90px]',
              cell: (r) => r.supplier_kode || '-',
            },
            {
              key: 'supplier_nama', header: 'Supplier', className: 'w-[180px]',
              cell: (r) => r.supplier_nama || '-',
            },
            {
              key: 'order_keterangan', header: 'Keterangan',
              cell: (r) => r.order_keterangan || '-',
            },
            {
              key: 'order_status', header: 'Status', sortable: true, className: 'w-[95px]',
              cell: (r) => (
                <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${STATUS_COLOR[r.order_status] ?? 'bg-gray-50 text-gray-500'}`}>
                  {r.order_status}
                </span>
              ),
            },
            {
              key: 'order_creator', header: 'Dibuat Oleh', className: 'w-[120px]',
              cell: (r) => r.order_creator || '-',
            },
            {
              key: 'order_date_update', header: 'Update', sortable: true, className: 'w-[135px]',
              cell: (r) => formatDateTime(r.order_date_update),
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={setPage}
        onRefresh={() => fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)} />

      {/* ── Context Menu ──────────────────────────────────────────────────── */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div
            onMouseDown={(e) => e.stopPropagation()}
            style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[240px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700"
          >
            <div className="px-3 py-2 border-b border-gray-100 mb-1">
              <p className="text-[12px] font-semibold text-gray-800 truncate">{ctxMenu.row.order_no}</p>
              <p className="text-[11px] text-gray-400 truncate">{formatDate(ctxMenu.row.order_tanggal)} — {ctxMenu.row.supplier_nama || '-'}</p>
            </div>

            <button onClick={() => { setAuditRow(ctxMenu.row); setAuditOpen(true); setCtxMenu(null) }}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left">
              <History className="w-4 h-4 text-purple-500 flex-shrink-0" />
              <span>Audit Trail</span>
            </button>

            <div className="h-px bg-gray-100 my-1" />
            <button onClick={() => { fetchAndPrintPO(ctxMenu.row.order_id, true); setCtxMenu(null) }}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left">
              <Printer className="w-4 h-4 text-gray-500 flex-shrink-0" />
              <span>Cetak</span>
            </button>
            <button onClick={() => { fetchAndPrintPO(ctxMenu.row.order_id, false); setCtxMenu(null) }}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left">
              <Printer className="w-4 h-4 text-gray-500 flex-shrink-0" />
              <span>Cetak tanpa Harga</span>
            </button>

            {ctxMenu.row.order_status === 'Diproses' && (
              <>
                <div className="h-px bg-gray-100 my-1" />
                <button onClick={() => quickUpdateStatus(ctxMenu.row.order_id, 'Closed')}
                  className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-green-50 hover:text-green-700 transition-colors text-left text-green-600">
                  <CheckCircle className="w-4 h-4 flex-shrink-0" />
                  <span>Close</span>
                </button>
                <button onClick={() => quickUpdateStatus(ctxMenu.row.order_id, 'Batal')}
                  className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-red-50 hover:text-red-700 transition-colors text-left text-red-600">
                  <XCircle className="w-4 h-4 flex-shrink-0" />
                  <span>Cancel</span>
                </button>
              </>
            )}

            {ctxMenu.row.order_status === 'Open Order' && (
              <>
                <div className="h-px bg-gray-100 my-1" />
                <button onClick={() => promptDelete([ctxMenu.row.order_id])}
                  className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-red-50 hover:text-red-700 transition-colors text-left text-red-600">
                  <Trash2 className="w-4 h-4 flex-shrink-0" />
                  <span>Hapus</span>
                </button>
              </>
            )}
          </div>
        </>
      )}

      {/* ── Add / Edit Modal ───────────────────────────────────────────────── */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formData.order_id ? 'Edit Order Pembelian' : 'Tambah Order Pembelian'}
        width={1200}
        centered
        bodyPadding={false}
        headerActions={
          <>
            {/* Purchase Type — di header agar tidak memakan ruang form */}
            <label className="flex items-center gap-1.5 text-[12px] text-gray-500 mr-1">
              Purchase Type
              <select
                value={formData.order_type}
                onChange={(e) => {
                  const type = e.target.value
                  setFormData((f) => ({
                    ...f,
                    order_type: type,
                    // Returned Order tidak pakai PPN & tidak berasal dari Surat Pesanan —
                    // bersihkan nilainya sekalian, bukan cuma mengunci tampilan.
                    ...(type === 'Returned Order' ? { order_ppn: 0, order_ppn_nominal: 0 } : {}),
                  }))
                  if (type === 'Returned Order') {
                    setSelectedPesanan(null); setPesananSearch(''); setPesananOpts([])
                  }
                }}
                disabled={!!formData.order_id}
                title={formData.order_id ? 'Purchase Type tidak dapat diubah setelah PO tersimpan' : undefined}
                className="h-7 border border-gray-300 rounded px-1.5 text-[12px] text-gray-700 bg-white focus:outline-none focus:border-brand-400 disabled:bg-gray-50 disabled:text-gray-500 disabled:cursor-not-allowed"
              >
                {PURCHASE_TYPE_OPTS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </label>

            {formData.order_id && (
              <div className="relative" ref={printDropRef}>
                <button
                  type="button"
                  onClick={() => setPrintDropOpen((v) => !v)}
                  title="Cetak Purchase Order"
                  className="h-7 w-7 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors flex-shrink-0"
                >
                  <Printer className="w-4 h-4" />
                </button>
                {printDropOpen && (
                  <div className="absolute right-0 top-full mt-1 w-[200px] bg-white border border-gray-300 rounded-md shadow-theme-md z-50 py-1">
                    <button type="button"
                      onClick={() => { setPrintDropOpen(false); fetchAndPrintPO(formData.order_id, true) }}
                      className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors">
                      Cetak
                    </button>
                    <button type="button"
                      onClick={() => { setPrintDropOpen(false); fetchAndPrintPO(formData.order_id, false) }}
                      className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors">
                      Cetak tanpa Harga
                    </button>
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => setTotalsOpen(true)}
              title="Lihat Totals"
              className="h-7 w-7 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors flex-shrink-0"
            >
              <Calculator className="w-4 h-4" />
            </button>
            {auditRow && <AuditIconButton onClick={() => setAuditOpen(true)} />}
          </>
        }
        footer={
          <div className="flex items-center justify-between px-5 py-3">
            {poLocked || isReturnedOrder
              ? <span />
              : <Button variant="ghost" size="sm" onClick={clearForm} disabled={formSaving} className="mr-[10px]">Clear</Button>}
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>
                {canSaveForm ? 'Keluar' : 'Tutup'}
              </Button>
              {/* Simpan tersedia untuk semua status kecuali Batal/Invoiced */}
              {canSaveForm && (
                <Button variant="primary" size="sm" onClick={handleSave} disabled={formSaving}>
                  {formSaving ? 'Menyimpan...' : 'Simpan'}
                </Button>
              )}
            </div>
          </div>
        }
      >
        <div className="flex flex-col">
          {/* ── Header fields ── (non-editable saat PO terkunci) */}
          <div className={cn('px-5 py-4 border-b border-gray-200', poLocked && 'pointer-events-none select-none opacity-70')}>
            <div className="grid grid-cols-2 gap-x-6 gap-y-3">

              {/* Kolom Kiri */}
              <div className="flex flex-col gap-3">
                {/* No. Pesanan — dikunci total untuk Returned Order (CN tidak berasal dari Surat Pesanan) */}
                <div className="relative">
                  <label className="block text-xs font-medium text-gray-600 mb-1">No. Pesanan</label>
                  <input
                    type="text"
                    value={pesananDropOpen ? pesananSearch : (selectedPesanan?.label ?? pesananSearch)}
                    placeholder="Cari nomor surat pesanan (Approved)..."
                    disabled={!!selectedPesanan || isReturnedOrder}
                    title={isReturnedOrder ? 'Tidak tersedia untuk Purchase Type Returned Order' : undefined}
                    className={cn(
                      'w-full h-8 border border-gray-300 rounded px-2.5 text-sm text-gray-700 focus:outline-none focus:border-brand-400',
                      (selectedPesanan || isReturnedOrder) && 'bg-gray-50 text-gray-500 cursor-not-allowed'
                    )}
                    onFocus={() => { if (!selectedPesanan && !isReturnedOrder) { setPesananDropOpen(true); setPesananSearch('') } }}
                    onChange={(e) => { setPesananSearch(e.target.value); setPesananDropOpen(true) }}
                    onBlur={() => setTimeout(() => setPesananDropOpen(false), 200)}
                  />
                  {selectedPesanan ? (
                    <button type="button"
                      onClick={() => { setSelectedPesanan(null); setPesananSearch(''); setPesananOpts([]); setPesananAttachments([]) }}
                      disabled={isReturnedOrder}
                      className="absolute right-2 top-[26px] text-gray-400 hover:text-red-500 disabled:hover:text-gray-400 disabled:cursor-not-allowed transition-colors">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <ChevronDown className={cn('pointer-events-none absolute right-2 top-[26px] w-3.5 h-3.5 text-gray-400 transition-transform', pesananDropOpen && 'rotate-180')} />
                  )}
                  {pesananDropOpen && !selectedPesanan && !isReturnedOrder && (
                    <div className="absolute z-50 top-full mt-0.5 w-full max-h-52 overflow-y-auto bg-white border border-gray-300 rounded-md shadow-theme-md">
                      {pesananLoading && <p className="px-3 py-2 text-sm text-gray-400">Memuat...</p>}
                      {!pesananLoading && pesananOpts.length === 0 && <p className="px-3 py-2 text-sm text-gray-400">Tidak ada pesanan Approved</p>}
                      {pesananOpts.map((opt) => (
                        <button key={opt.value} type="button"
                          className="w-full text-left px-3 py-2 text-sm hover:bg-brand-50 hover:text-brand-700 transition-colors"
                          onMouseDown={(e) => { e.preventDefault(); applyPesanan(opt) }}>
                          <span className="block">{opt.label}</span>
                          {(opt.tanggal || opt.keterangan) && (
                            <span className="block text-xs text-gray-400 truncate mt-0.5">
                              {formatDate(opt.tanggal)}{opt.tanggal && opt.keterangan ? ' — ' : ''}{opt.keterangan}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Lampiran Surat Pesanan — ikut No. Pesanan yang dipilih, read-only */}
                {selectedPesanan && pesananAttachments.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-gray-600">Lampiran Surat Pesanan</span>
                    {pesananAttachments.map((att) => (
                      <div key={att.attachment_id}
                        className="flex items-center gap-2.5 px-3 py-2 text-[13px] border border-gray-200 rounded-lg">
                        <Paperclip className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                        <a href={`${API.suratPesananAttachmentServe}?attachment_id=${att.attachment_id}`}
                          target="_blank" rel="noreferrer"
                          className="flex-1 min-w-0 truncate text-brand-600 hover:underline">
                          {att.file_name}
                        </a>
                        <span className="text-gray-400 flex-shrink-0">{fmtFileSize(att.file_size)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Supplier + PPN */}
                <div className="flex flex-col gap-1.5">
                  <div className="relative">
                    <label className="block text-xs font-medium text-gray-600 mb-1">Supplier <span className="text-red-500">*</span></label>
                    <input
                      type="text"
                      value={supplierDropOpen ? supplierSearch : selectedSupplierLabel}
                      placeholder="Ketik nama / kode supplier..."
                      disabled={isReturnedOrder && !!formData.order_id}
                      title={isReturnedOrder && !!formData.order_id ? 'Supplier tidak dapat diubah setelah Credit Note tersimpan' : undefined}
                      className="w-full h-8 border border-gray-300 rounded px-2.5 pr-7 text-sm text-gray-700 focus:outline-none focus:border-brand-400 disabled:bg-gray-50 disabled:text-gray-500 disabled:cursor-not-allowed"
                      onFocus={() => { if (!isReturnedOrder || !formData.order_id) { setSupplierDropOpen(true); setSupplierSearch('') } }}
                      onChange={(e) => { setSupplierSearch(e.target.value); setSupplierDropOpen(true) }}
                      onBlur={() => setTimeout(() => setSupplierDropOpen(false), 200)}
                    />
                    <ChevronDown className={cn('pointer-events-none absolute right-2 top-[26px] w-3.5 h-3.5 text-gray-400 transition-transform', supplierDropOpen && 'rotate-180')} />
                    {supplierDropOpen && (!isReturnedOrder || !formData.order_id) && (
                      <div className="absolute z-50 top-full mt-0.5 w-full max-h-52 overflow-y-auto bg-white border border-gray-300 rounded-md shadow-theme-md">
                        {supplierLoading && <p className="px-3 py-2 text-sm text-gray-400">Memuat...</p>}
                        {!supplierLoading && supplierOpts.length === 0 && <p className="px-3 py-2 text-sm text-gray-400">Tidak ditemukan</p>}
                        {supplierOpts.map((opt) => (
                          <button key={opt.value} type="button"
                            className="w-full text-left px-3 py-2 text-sm hover:bg-brand-50 hover:text-brand-700 transition-colors"
                            onMouseDown={(e) => {
                              e.preventDefault()
                              setFormData((f) => ({ ...f, order_supplier: opt.value }))
                              setSupplierSearch(opt.label)
                              setSupplierDropOpen(false)
                            }}>
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {/* PPN — dikunci untuk Returned Order (CN tidak mengenakan PPN ulang) */}
                  <div className="flex items-center gap-2">
                    <label className={cn(
                      'flex items-center gap-1.5 select-none text-sm text-gray-700 shrink-0',
                      isReturnedOrder ? 'cursor-not-allowed' : 'cursor-pointer'
                    )}>
                      <input type="checkbox" checked={formData.order_ppn === 1}
                        disabled={poLocked || isReturnedOrder}
                        onChange={async (e) => {
                          const checked = e.target.checked
                          if (checked) {
                            try {
                              const r = await apiFetch<{ success: boolean; ppn: number }>(API.orderBeliPpnSetting)
                              setFormData((f) => ({ ...f, order_ppn: 1, order_ppn_nominal: r.success ? r.ppn : 0 }))
                            } catch {
                              setFormData((f) => ({ ...f, order_ppn: 1 }))
                            }
                          } else {
                            setFormData((f) => ({ ...f, order_ppn: 0, order_ppn_nominal: 0 }))
                          }
                        }}
                        className="cursor-pointer disabled:cursor-not-allowed" />
                      PPN
                    </label>
                    {formData.order_ppn === 1 && (
                      <span className="text-sm text-gray-500">{formData.order_ppn_nominal}%</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Kolom Kanan */}
              <div className="flex flex-col gap-3">
                {/* Tanggal */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal <span className="text-red-500">*</span></label>
                  <input type="date" value={formData.order_tanggal}
                    onChange={(e) => setFormData((f) => ({ ...f, order_tanggal: e.target.value }))}
                    className="w-full h-8 border border-gray-300 rounded px-2.5 text-sm text-gray-700 focus:outline-none focus:border-brand-400" />
                </div>

                {/* Keterangan */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
                  <textarea value={formData.order_keterangan}
                    onChange={(e) => setFormData((f) => ({ ...f, order_keterangan: e.target.value }))}
                    placeholder="Keterangan order (opsional)" rows={2}
                    className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-sm text-gray-700 resize-none focus:outline-none focus:border-brand-400" />
                </div>
              </div>

            </div>
          </div>

          {/* ── Detail Item ── */}
          <div className="px-5 py-3">
            <ItemGrid.Toolbar
              title="Item Produk"
              editable={canEditLines}
              onAddLine={addDetailRow}
              addLineDisabled={isReturnedOrder}
              onRemove={removeCheckedRows}
              removeDisabled={checkedRows.size === 0}
              extraActions={
                // Credit Note: menyala begitu Purchase Type = Returned Order.
                // Supplier divalidasi saat klik (daftar invoice difilter per vendor).
                canEditLines ? (
                  <button type="button"
                    onClick={() => {
                      if (!formData.order_supplier) { toast.error('Pilih Supplier terlebih dahulu.'); return }
                      setCnPickerOpen(true)
                    }}
                    disabled={!isReturnedOrder}
                    title={!isReturnedOrder ? 'Pilih Purchase Type "Returned Order" untuk membuat Credit Note' : undefined}
                    className="inline-flex items-center gap-1 h-6 px-1.5 rounded text-[12.5px] font-medium text-gray-900 hover:bg-gray-100 transition-colors disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed">
                    <FileMinus className="w-3.5 h-3.5" strokeWidth={2.5} /> Credit Note
                  </button>
                ) : undefined
              }
              right={
                // Default Gudang: auto-isi kolom Gudang saat Add line (bisa diubah manual per baris)
                <label className="flex items-center gap-1.5 text-[12px] text-gray-500">
                  Default Gudang
                  <select value={defaultGudang} onChange={(e) => setDefaultGudang(e.target.value)}
                    className="h-6 border border-gray-300 rounded px-1.5 text-[12px] text-gray-700 bg-white focus:outline-none focus:border-brand-400">
                    <option value="">— Pilih —</option>
                    {gudangOpts.map((g) => <option key={g.value} value={g.gudang_kode}>{g.label}</option>)}
                  </select>
                </label>
              }
            />

            <ItemGrid.Root>
              <ItemGrid.Table
                gridCols={DETAIL_GRID_COLS}
                allChecked={details.length > 0 && checkedRows.size === details.length}
                onToggleAll={() => setCheckedRows((prev) =>
                  prev.size === details.length ? new Set() : new Set(details.map((_, i) => i))
                )}
                emptyMessage={<>Belum ada item. Klik <span className="font-medium text-brand-600">Add line</span> untuk menambahkan produk.</>}
                header={
                  <>
                    <ItemGrid.Th />
                    <ItemGrid.Th>Status</ItemGrid.Th>
                    <ItemGrid.Th>Produk</ItemGrid.Th>
                    <ItemGrid.Th>Gudang</ItemGrid.Th>
                    <ItemGrid.Th>Satuan</ItemGrid.Th>
                    <ItemGrid.Th align="right">Jumlah</ItemGrid.Th>
                    <ItemGrid.Th align="right">Harga (Rp)</ItemGrid.Th>
                    <ItemGrid.Th align="right">Disk (%)</ItemGrid.Th>
                    <ItemGrid.Th align="right">Total (Rp)</ItemGrid.Th>
                    <ItemGrid.Th />
                  </>
                }
              >
                {details.map((d, idx) => (
                  <DetailRowBeli
                    key={idx} idx={idx} row={d}
                    selected={selectedRowIdx === idx}
                    onSelectRow={setSelectedRowIdx}
                    checked={checkedRows.has(idx)}
                    onToggleCheck={toggleCheckedRow}
                    gudangOpts={gudangOpts}
                    hargaFocusedSet={hargaFocused}
                    onSetHargaFocus={(i, focused) =>
                      setHargaFocused((s) => { const n = new Set(s); focused ? n.add(i) : n.delete(i); return n })
                    }
                    onChange={updateDetailField}
                    onProduk={applyProdukToRow}
                    onRemove={removeDetailRow}
                    canSettle={canCancelRemaining}
                    onSettle={promptSettleLine}
                    readOnly={isReturnedOrder}
                  />
                ))}
              </ItemGrid.Table>
            </ItemGrid.Root>

            {/* Grand total */}
            {details.length > 0 && (
              <div className="flex justify-end mt-2 pt-2 border-t border-gray-200">
                <div className="text-sm font-semibold text-gray-700">
                  Grand Total: <span className="tabular-nums font-google-sans text-gray-900 ml-2">{new Intl.NumberFormat('id-ID').format(grandTotal)}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* ── Totals Modal ──────────────────────────────────────────────────── */}
      <Modal open={totalsOpen} onClose={() => setTotalsOpen(false)}
        title="Totals" width={380} centered
        footer={<div className="flex justify-end px-5 py-3"><Button variant="ghost" size="sm" onClick={() => setTotalsOpen(false)}>Tutup</Button></div>}
      >
        <div className="px-5 py-4 flex flex-col gap-2.5">
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-500">Subtotal</span>
            <span className="tabular-nums font-google-sans text-gray-800">{new Intl.NumberFormat('id-ID').format(subtotal)}</span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-500">
              Total Tax {formData.order_ppn === 1 ? `(${formData.order_ppn_nominal}%)` : ''}
            </span>
            <span className="tabular-nums font-google-sans text-gray-800">{new Intl.NumberFormat('id-ID').format(taxTotal)}</span>
          </div>
          <div className="h-px bg-gray-200 my-1" />
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-gray-700">Total PO</span>
            <span className="tabular-nums font-google-sans font-semibold text-gray-900 text-base">{new Intl.NumberFormat('id-ID').format(grandTotal)}</span>
          </div>
        </div>
      </Modal>

      {/* ── Confirm Delete ─────────────────────────────────────────────────── */}
      <ConfirmDialog open={deleteConfirm} onClose={() => setDeleteConfirm(false)} onConfirm={handleDelete}
        title="Hapus Order Pembelian"
        message={`Yakin ingin menghapus ${deleteIds.length} order? Order yang sudah Closed tidak dapat dihapus. Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus" variant="danger" loading={deleting} />

      {/* ── Confirm ubah status ke Confirmed ─────────────────────────────────── */}
      <ConfirmDialog open={confirmStatusOpen} onClose={() => setConfirmStatusOpen(false)} onConfirm={handleConfirmStatus}
        title="Konfirmasi Order Pembelian"
        message={`Ubah status PO ${singleSelectedOrder?.order_no ?? ''} menjadi Confirmed?`}
        confirmText="Ya, Confirmed" loading={confirmingStatus} />

      {/* ── Confirm Cancel PO ─────────────────────────────────────────────────── */}
      <ConfirmDialog open={cancelPoOpen} onClose={() => setCancelPoOpen(false)} onConfirm={handleCancelPo}
        title="Batalkan Order Pembelian"
        message={`Yakin ingin membatalkan PO ${singleSelectedOrder?.order_no ?? ''}? Surat Pesanan yang ter-attach (jika ada) akan dilepas dan bisa dipakai kembali di PO lain. Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Ya, Batalkan PO" variant="danger" loading={cancellingPo} />

      {/* ── Confirm Delivery Remainder per baris ───────────────────────────── */}
      <ConfirmDialog open={settleLineIdx !== null} onClose={() => setSettleLineIdx(null)} onConfirm={handleSettleLine}
        title="Tutup Sisa Quantity"
        message={(() => {
          const ln = settleLineIdx !== null ? details[settleLineIdx] : null
          const nm = ln?.produk_nama || ln?.produk_kode || 'item ini'
          const isOpen = ln?.dorder_status === 'Open'
          const ordered = Number(ln?.dorder_jumlah ?? 0)
          const received = Number(ln?.dorder_received ?? 0)
          const sisa = Math.max(0, ordered - received)
          const sat = ln?.dorder_satuan ?? ''
          const fmt = (n: number) => new Intl.NumberFormat('id-ID').format(n)
          return (
            <span>
              Tutup sisa quantity untuk item <b>{nm}</b>?
              <span className="block mt-2 mb-1 rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-[13px] text-amber-800">
                Qty Order: <b>{fmt(ordered)}</b> {sat} · Qty Diterima: <b>{fmt(received)}</b> {sat} ·{' '}
                Sisa Dibatalkan: <b>{fmt(sisa)}</b> {sat}
              </span>
              {isOpen
                ? <>Item ini <b>belum diterima sama sekali</b> dan akan <b>dibatalkan (Cancel)</b>.</>
                : <>Sisa <b>{fmt(sisa)} {sat}</b> yang belum diterima akan <b>dibatalkan</b>, dan baris ditetapkan menjadi <b>Received</b>.</>}
              <br /><br />
              Apabila seluruh baris telah berstatus Received atau Cancel dan barang yang diterima
              telah di-invoice penuh, status PO otomatis berubah menjadi <b>Invoiced</b>.
              {!isOpen && <><br /><br />Catatan: quantity yang telah diterima pada baris ini harus sudah di-invoice penuh.</>}
            </span>
          )
        })()}
        confirmText="Konfirmasi" variant="primary" loading={settlingLine} />

      {/* ── Audit trail per record ─────────────────────────────────────────── */}
      {auditRow && (
        <AuditTrailModal open={auditOpen} onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Order Pembelian" refLabel={auditRow.order_no}
          endpoint={`${API.orderBeliAuditTrail}?order_id=${auditRow.order_id}`} />
      )}

      {/* ── Module audit trail ─────────────────────────────────────────────── */}
      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="OrderBeli" />

      {/* ── Receive: Generate Product Receipt ────────────────────────────────── */}
      <ReceiveFromPoModal
        open={!!receiveTarget}
        target={receiveTarget}
        onClose={() => setReceiveTarget(null)}
        onSaved={() => fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)}
      />

      {/* ── Receive: Credit Note (retur — stok berkurang) ─────────────────────── */}
      <ReceiveCreditNoteModal
        open={!!receiveCnTarget}
        target={receiveCnTarget}
        onClose={() => setReceiveCnTarget(null)}
        onSaved={() => fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)}
      />

      {/* ── Receive: Receipt List ────────────────────────────────────────────── */}
      <ReceiptListModal
        open={receiptListOpen}
        orderId={singleSelectedOrder?.order_id}
        orderNo={singleSelectedOrder?.order_no}
        isCreditNote={isSelectedReturnedOrder}
        orderStatus={singleSelectedOrder?.order_status}
        initialExpandedReceiptId={receiptListExpandedId}
        onClose={() => { setReceiptListOpen(false); setReceiptListExpandedId(null) }}
        onChanged={() => fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)}
        onCorrect={(target) => setReceiveTarget(target)}
        onExpandedChange={(id) => setReceiptListExpandedId(id)}
      />

      {/* ── Credit Note: picker invoice + baris yang diretur ─────────────────── */}
      <CreditNotePickerModal
        open={cnPickerOpen}
        supplierId={formData.order_supplier}
        supplierNama={selectedSupplierLabel}
        cabang={selectedCabang}
        onClose={() => setCnPickerOpen(false)}
        onPick={applyCreditNoteLines}
      />

      {/* ── Invoice: Generate Invoice ────────────────────────────────────────── */}
      <GenerateInvoiceModal
        open={!!invoiceTarget}
        target={invoiceTarget}
        onClose={() => setInvoiceTarget(null)}
        onSaved={() => fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)}
      />

      {/* ── Invoice: Invoice Credit Note (retur — mengurangi tagihan) ─────────── */}
      <InvoiceCreditNoteModal
        open={!!invoiceCnTarget}
        target={invoiceCnTarget}
        onClose={() => setInvoiceCnTarget(null)}
        onSaved={() => fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)}
      />

      {/* ── Invoice: Invoice Journal ─────────────────────────────────────────── */}
      <InvoiceJournalModal
        open={invoiceJournalOpen}
        orderNo={invoiceJournalTarget?.order_no}
        cabang={invoiceJournalTarget?.cabang}
        onClose={() => setInvoiceJournalOpen(false)}
      />
    </div>
  )
}
