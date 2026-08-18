// Tipe, konstanta & helper yang dipakai BERSAMA oleh TransferPage (list +
// form Draft) dan TransferDetailPage (halaman detail dokumen Posted/Reversed).
// Dipisah ke sini supaya tidak ada duplikasi definisi antara kedua halaman —
// khususnya STATUS_BADGE/STATUS_LABEL & builder HTML cetak, yang kalau
// disalin akan gampang menyimpang satu sama lain.

import { toast } from 'sonner'
import { API, apiFetch } from '@/lib/api'
import { formatDate } from '@/lib/date'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface TransferHeader {
  transfer_id:     string
  transfer_number: string
  journal_name:    string
  journal_name_id?: string | number
  transfer_date:   string
  cabang:          string
  description:     string
  status:          'Not Posted' | 'Posted' | 'Reversed'
  total_qty:       number | string | null
  voucher_no?:     string | null
  created_by:      string | null
  created_at:      string | null
  posted_by:       string | null
  posted_at:       string | null
  reversed_by:     string | null
  reversed_at:     string | null
}

export interface TransferLine {
  line_id:       string
  produk_id:     string
  produk_kode:   string
  produk_nama:   string
  gudang_asal:   string
  gudang_tujuan: string
  satuan_nama:   string | null
  qty:           number | string
  keterangan:    string | null
  // Data hasil Post (dari inventory_movement_history) — hanya terisi untuk
  // dokumen Posted/Reversed; null saat Draft karena movement belum terbentuk.
  lot_id?:       string | null
  voucher_no?:   string | null
  satuan_dasar?: string | null
  qty_dasar?:    number | string | null
  posted_date?:  string | null
}

export interface Attachment {
  attachment_id: string
  file_name:     string
  file_size:     number | string | null
  uploaded_by:   string | null
  uploaded_at:   string | null
}

// ─── Status ───────────────────────────────────────────────────────────────────

export const STATUS_OPTS = [
  { value: '',           label: 'Semua Status' },
  { value: 'Not Posted', label: 'Draft' },
  { value: 'Posted',     label: 'Posted' },
  { value: 'Reversed',   label: 'Reversed' },
]
export const STATUS_BADGE: Record<string, string> = {
  'Not Posted': 'bg-yellow-50 text-yellow-700',
  Posted:       'bg-green-50 text-green-700',
  Reversed:     'bg-red-50 text-red-700',
}
export const STATUS_LABEL: Record<string, string> = { 'Not Posted': 'Draft', Posted: 'Posted', Reversed: 'Reversed' }

// ─── Format ───────────────────────────────────────────────────────────────────

export function fmtNum(v: number | string | null | undefined) {
  if (v == null || v === '') return '-'
  const n = parseFloat(String(v))
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}
export function today() { return new Date().toISOString().slice(0, 10) }

export function fmtFileSize(v: number | string | null | undefined): string {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  if (isNaN(n) || n <= 0) return '-'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

// ─── Cetak dokumen serah-terima antar gudang ──────────────────────────────────

export interface PrintHeader {
  transfer_number: string
  journal_name:    string
  transfer_date:   string
  description:     string | null
  posted_by:       string | null
  posted_at:       string | null
}
export interface PrintCabang {
  cabang_nama:   string | null
  cabang_pt:     string | null
  cabang_alamat: string | null
  cabang_kota:   string | null
}
export interface PrintLine {
  produk_kode:       string | null
  produk_nama:       string | null
  gudang_asal_nama:  string | null
  gudang_tujuan_nama: string | null
  satuan_nama:       string | null
  qty:               number | string
  keterangan:        string | null
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function buildTransferPrintHtml(header: PrintHeader, cabang: PrintCabang | null, lines: PrintLine[]): string {
  const rows = lines.map((l, i) => `
    <tr>
      <td style="border:1px solid #999;padding:4px 8px;text-align:center;">${i + 1}</td>
      <td style="border:1px solid #999;padding:4px 8px;">
        ${escapeHtml(l.produk_nama || '')}<br/><span style="color:#666;font-size:10px;">${escapeHtml(l.produk_kode || '')}</span>
      </td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtml(l.gudang_asal_nama || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtml(l.gudang_tujuan_nama || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtNum(l.qty)} ${escapeHtml(l.satuan_nama || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtml(l.keterangan || '')}</td>
    </tr>`).join('')

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Transfer ${escapeHtml(header.transfer_number)}</title>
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
      <td style="width:34%;text-align:center;"><h1>BUKTI SERAH TERIMA BARANG</h1></td>
      <td style="width:33%;"></td>
    </tr>
  </table>

  <table class="infobox">
    <tr>
      <td style="width:16%;">Tanggal</td>
      <td style="width:34%;">${escapeHtml(formatDate(header.transfer_date))}</td>
      <td style="width:16%;">No. Transfer</td>
      <td style="width:34%;">${escapeHtml(header.transfer_number)}</td>
    </tr>
    <tr>
      <td>Journal</td>
      <td>${escapeHtml(header.journal_name || '')}</td>
      <td>Cabang</td>
      <td>${escapeHtml(cabang?.cabang_nama || '-')}${cabang?.cabang_pt ? ' - ' + escapeHtml(cabang.cabang_pt) : ''}</td>
    </tr>
    <tr>
      <td>Deskripsi</td>
      <td colspan="3">${escapeHtml(header.description || '-')}</td>
    </tr>
  </table>

  <table style="margin-top:-1px;">
    <tr>
      <td class="green-head" style="width:4%;">No</td>
      <td class="green-head" style="width:28%;">Produk</td>
      <td class="green-head" style="width:18%;">Gudang Asal</td>
      <td class="green-head" style="width:18%;">Gudang Tujuan</td>
      <td class="green-head" style="width:14%;">Qty</td>
      <td class="green-head" style="width:18%;">Keterangan</td>
    </tr>
    ${rows}
  </table>

  <table style="margin-top:24px;">
    <tr>
      <td style="width:33%;">
        <div>Diserahkan oleh</div>
        <div style="height:90px;"></div>
        <div style="border-top:1px solid #111;width:180px;">&nbsp;</div>
      </td>
      <td style="width:34%;">
        <div>Diterima oleh</div>
        <div style="height:90px;"></div>
        <div style="border-top:1px solid #111;width:180px;">&nbsp;</div>
      </td>
      <td style="width:33%;">
        <div>Mengetahui</div>
        <div style="height:90px;"></div>
        <div style="border-top:1px solid #111;width:180px;">&nbsp;</div>
      </td>
    </tr>
  </table>

  <script>window.onload = () => { window.print(); };</script>
</body></html>`
}

export async function fetchAndPrintTransfer(transferId: string) {
  try {
    const r = await apiFetch<{ success: boolean; header: PrintHeader; cabang: PrintCabang | null; lines: PrintLine[]; message?: string }>(
      `${API.inventoryTransferPrintData}?transfer_id=${transferId}`
    )
    if (!r.success) { toast.error(r.message || 'Gagal memuat data cetak.'); return }
    const html = buildTransferPrintHtml(r.header, r.cabang, r.lines ?? [])
    const win = window.open('', '_blank')
    if (!win) { toast.error('Popup diblokir browser. Izinkan popup untuk mencetak.'); return }
    win.document.open()
    win.document.write(html)
    win.document.close()
  } catch { toast.error('Gagal memuat data cetak.') }
}
