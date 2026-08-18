// Tipe, konstanta & helper yang dipakai BERSAMA oleh MovementPage (list +
// form Draft) dan MovementDetailPage (halaman detail dokumen Posted/Reversed/
// Waiting Approval). Dipisah ke sini supaya tidak ada duplikasi definisi antara
// kedua halaman — khususnya STATUS_BADGE/STATUS_LABEL & builder HTML cetak,
// yang kalau disalin akan gampang menyimpang satu sama lain.
//
// Pola & struktur mengikuti transfer-shared.ts.

import { toast } from 'sonner'
import { API, apiFetch } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/date'
export { STATUS_BADGE, STATUS_LABEL, STATUS_OPTS } from './inventory-status-shared'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface JournalHeader {
  journal_id:     string
  journal_number: string
  voucher_no?:    string | null
  journal_name:   string
  journal_name_id?: string | number
  journal_date:   string
  cabang:         string
  description:    string
  status:         'Not Posted' | 'Waiting Approval' | 'Posted' | 'Reversed'
  total_qty:      number | string | null
  total_value:    number | string | null
  created_by:     string | null
  created_at:     string | null
  posted_by:      string | null
  posted_at:      string | null
  offset_account: string | null
  // Nama COA offset (join ke tabel akun). Null bila kode tidak dikenali.
  offset_account_nama?: string | null
  updated_at?:    string | null
  departemen_id?:   string | number | null
  departemen_nama?: string | null
  approval_requested_by?: string | null
  approval_requested_at?: string | null
  approved_by?:            string | null
  approved_at?:            string | null
  // Diisi backend saat reverse — dipakai panel ringkasan header.
  reversed_by?:   string | null
  reversed_at?:   string | null
  // Presence: user LAIN yang sedang membuka form edit dokumen ini (advisory,
  // hanya untuk Draft). Null = tidak ada / heartbeat-nya sudah basi.
  editing_by?:    string | null
  editing_since?: string | null
}

export interface JournalLine {
  line_id:      string
  // Nomor urut baris tersimpan (1,2,3... per journal). 0/undefined utk data
  // lama yang dibuat sebelum kolom ini ada — UI fallback ke posisi array.
  line_number?: number
  produk_id:    string
  produk_kode:  string
  produk_nama:  string
  gudang_kode:  string
  satuan_id:    string | null
  satuan_nama:  string | null
  qty:          number | string
  cost_price:   number | string
  total_value:  number | string | null
  keterangan:   string | null
  marked_lots:  string | null   // LOT ID hasil marking (jika ada), dipisah koma
  // LOT inventory yang DIBUAT baris ini saat Post — hanya terisi untuk baris IN
  // (dari inventory_cost_layers via ref_layer_id).
  layer_lotid?: string | null
  // LOT yang DIKONSUMSI baris ini saat Post — hanya terisi untuk baris OUT
  // (dari kartu stok; 1 baris OUT bisa memakan beberapa lot).
  consumed_lots?: string | null
  batch_number: string | null
  exp_date:     string | null
}

export interface MovementHistoryRow {
  movement_id:            string
  movement_no:            string
  movement_lotid:         string | null
  movement_batch_number:  string | null
  movement_exp_date:      string | null
  movement_type:          string
  movement_tanggal:     string
  movement_produk:      string
  produk_kode:          string | null
  produk_nama:          string | null
  movement_gudang:      string
  movement_qty_before:  number | string
  movement_qty_change:  number | string
  movement_qty_after:   number | string
  movement_harga:       number | string | null
  movement_keterangan:  string | null
  movement_cabang:      string
  movement_author:      string | null
  movement_date_create: string | null
}

export interface AccountingRow {
  buku_akun_kode:  string
  akun_nama:       string | null
  buku_keterangan: string | null
  buku_debet:      string | number
  buku_kredit:     string | number
  buku_jenis:      string
  buku_tanggal:    string
  // Financial dimension yang dibawa turun dari header dokumen saat Post.
  // Null utk dokumen tanpa departemen & seluruh baris GL lama (dibuat sebelum
  // kolom buku_besar.buku_departemen ada) — ditampilkan "-", bukan diisi paksa.
  buku_departemen?:  number | string | null
  departemen_nama?:  string | null
}

// ─── Status ───────────────────────────────────────────────────────────────────
// STATUS_BADGE/STATUS_LABEL/STATUS_OPTS dipindah ke inventory-status-shared.ts
// (dipakai bersama Movement & BOM Journal) — di-re-export di atas supaya
// import lama (`from '@/pages/inventory/movement-shared'`) tetap jalan.

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function fmtNum(v: number | string | null | undefined) {
  if (v == null || v === '') return '-'
  const n = parseFloat(String(v))
  if (isNaN(n)) return '-'
  // Format ribuan (id-ID); tampilkan desimal hanya bila ada (maks 2).
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

// ─── Print Movement Journal ─────────────────────────────────────────────────
// Pola sama dgn OrderBeliPage: endpoint print-data terpisah, HTML dibangun
// client-side, dibuka di window baru lalu window.print() otomatis.

interface PrintJournalHeader {
  journal_number: string
  voucher_no?:    string | null
  journal_name:   string
  journal_date:   string
  cabang:         string
  description:    string | null
  status:         string
  total_qty:      number | string | null
  total_value:    number | string | null
  offset_account: string | null
  created_by:     string | null
  posted_by:      string | null
  posted_at:      string | null
}
interface PrintJournalCabang {
  cabang_nama:   string | null
  cabang_pt:     string | null
  cabang_alamat: string | null
  cabang_kota:   string | null
  cabang_phone:  string | null
}
interface PrintJournalLine {
  produk_kode:  string | null
  produk_nama:  string | null
  gudang_kode:  string | null
  satuan_nama:  string | null
  qty:          string | number
  cost_price:   string | number
  total_value:  string | number
  keterangan:   string | null
  batch_number: string | null
  exp_date:     string | null
}

function escapeHtmlPrint(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function buildMovementPrintHtml(header: PrintJournalHeader, cabang: PrintJournalCabang | null, lines: PrintJournalLine[]): string {
  const fmtIdr = (v: string | number | null | undefined) => new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v) || 0)
  const dt = new Date(header.journal_date)
  const tanggalStr = isNaN(dt.getTime()) ? header.journal_date : dt.toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' })

  const rows = lines.map((l, i) => `
    <tr>
      <td style="border:1px solid #999;padding:4px 8px;text-align:center;">${i + 1}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(l.produk_kode || '')} — ${escapeHtmlPrint(l.produk_nama || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(l.gudang_kode || '-')}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtIdr(l.qty)} ${escapeHtmlPrint(l.satuan_nama || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtIdr(l.cost_price)}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtIdr(l.total_value)}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(l.batch_number || '-')}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${l.exp_date ? formatDate(l.exp_date) : '-'}</td>
    </tr>`).join('')

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Movement ${escapeHtmlPrint(header.journal_number)}</title>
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
      <td style="width:34%;text-align:center;"><h1>MOVEMENT JOURNAL</h1></td>
      <td style="width:33%;"></td>
    </tr>
  </table>

  <table class="infobox">
    <tr>
      <td style="width:16%;">Tanggal</td>
      <td style="width:34%;">${escapeHtmlPrint(tanggalStr)}</td>
      <td style="width:16%;">No. Journal</td>
      <td style="width:34%;">${escapeHtmlPrint(header.journal_number)}</td>
    </tr>
    <tr>
      <td>Journal Name</td>
      <td>${escapeHtmlPrint(header.journal_name)}</td>
      <td>Status</td>
      <td>${escapeHtmlPrint(header.status === 'Not Posted' ? 'Draft' : header.status)}</td>
    </tr>
    ${header.voucher_no ? `
    <tr>
      <td>No. Voucher</td>
      <td colspan="3">${escapeHtmlPrint(header.voucher_no)}</td>
    </tr>` : ''}
  </table>

  <table class="infobox" style="margin-top:-1px;">
    <tr>
      <td style="width:50%;">
        <div>Cabang :</div><br/>
        <b>${escapeHtmlPrint(cabang?.cabang_nama || header.cabang)}${cabang?.cabang_pt ? ' - ' + escapeHtmlPrint(cabang.cabang_pt) : ''}</b><br/>
        ${escapeHtmlPrint(cabang?.cabang_alamat || '')}<br/>
        ${escapeHtmlPrint(cabang?.cabang_kota || '')}<br/>
        Telp : ${escapeHtmlPrint(cabang?.cabang_phone || '')}
      </td>
      <td style="width:50%;">
        <div>Deskripsi :</div><br/>
        ${escapeHtmlPrint(header.description || '-')}<br/><br/>
        Dibuat oleh: ${escapeHtmlPrint(header.created_by || '-')}<br/>
        ${header.posted_by ? `Posted oleh: ${escapeHtmlPrint(header.posted_by)} (${header.posted_at ? formatDateTime(header.posted_at) : '-'})` : ''}
      </td>
    </tr>
  </table>

  <table style="margin-top:-1px;">
    <tr>
      <td class="green-head" style="width:4%;">No</td>
      <td class="green-head" style="width:32%;">Produk</td>
      <td class="green-head" style="width:10%;">Gudang</td>
      <td class="green-head" style="width:12%;">Qty</td>
      <td class="green-head" style="width:12%;">Harga/unit</td>
      <td class="green-head" style="width:12%;">Total</td>
      <td class="green-head" style="width:9%;">Batch</td>
      <td class="green-head" style="width:9%;">Expiry</td>
    </tr>
    ${rows}
    <tr>
      <td colspan="5" style="border:1px solid #999;padding:4px 8px;text-align:right;font-weight:bold;">TOTAL</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;font-weight:bold;white-space:nowrap;">${fmtIdr(header.total_value)}</td>
      <td colspan="2" style="border:1px solid #999;padding:4px 8px;"></td>
    </tr>
  </table>

  <table style="margin-top:32px;">
    <tr>
      <td style="width:50%;">
        <div>Dibuat oleh,</div>
        <div style="height:60px;"></div>
        <div>( ${escapeHtmlPrint(header.created_by || '..........................')} )</div>
      </td>
      <td style="width:50%;">
        <div>Disetujui oleh,</div>
        <div style="height:60px;"></div>
        <div>( .......................... )</div>
      </td>
    </tr>
  </table>

  <script>window.onload = () => { window.print(); };</script>
</body></html>`
}

export async function fetchAndPrintMovement(journalId: string) {
  try {
    const r = await apiFetch<{ success: boolean; header: PrintJournalHeader; cabang: PrintJournalCabang | null; lines: PrintJournalLine[]; message?: string }>(
      `${API.inventoryJournalPrintData}?journal_id=${journalId}`
    )
    if (!r.success) { toast.error(r.message || 'Gagal memuat data cetak.'); return }
    const html = buildMovementPrintHtml(r.header, r.cabang, r.lines ?? [])
    const win = window.open('', '_blank')
    if (!win) { toast.error('Popup diblokir browser. Izinkan popup untuk mencetak.'); return }
    win.document.open()
    win.document.write(html)
    win.document.close()
  } catch { toast.error('Gagal memuat data cetak.') }
}
