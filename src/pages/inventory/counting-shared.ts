// Tipe, konstanta & helper bersama untuk modul Counting Journal (stock
// opname) — dipakai CountingPage (list + worksheet) dan modal detail.
// Pola & struktur mengikuti movement-shared.ts.

import { toast } from 'sonner'
import { API, apiFetch } from '@/lib/api'
import { formatDate } from '@/lib/date'

// ─── Types ────────────────────────────────────────────────────────────────────

export type CountingStatus = 'Draft' | 'Counted' | 'Posted' | 'Reversed'

export interface CountingHeader {
  counting_id:    string
  counting_no:    string
  cabang:         string
  counting_date:  string
  description:    string | null
  departemen_id:   string | number | null
  departemen_nama: string | null
  status:         CountingStatus
  snapshot_at:    string | null
  movement_journal_id: string | number | null
  movement_no:         string | null
  movement_status:     string | null
  total_lines:          number | string
  total_variance_qty:   number | string | null
  total_variance_value: number | string | null
  created_by: string | null
  created_at: string | null
  counted_by: string | null
  counted_at: string | null
  posted_by:  string | null
  posted_at:  string | null
  updated_at?: string | null
  // Presence: user LAIN yang sedang membuka form isi hasil hitung ini
  // (advisory, hanya utk Draft/Counted). Null = tidak ada / heartbeat basi.
  editing_by?:    string | null
  editing_since?: string | null
}

export interface CountingAccountingRow {
  voucher_no:      string | null
  buku_akun_kode:  string
  akun_nama:       string | null
  buku_keterangan: string | null
  buku_debet:      number | string
  buku_kredit:     number | string
  buku_jenis:      string
  buku_tanggal:    string
  buku_departemen: string | number | null
  departemen_nama: string | null
}

export interface CountingLine {
  detail_id:    string
  line_number:  number
  gudang:       string
  gudang_nama:  string | null
  produk_id:    string
  produk_kode:  string | null
  produk_nama:  string | null
  satuan_nama:  string | null
  qty_sistem:   number
  qty_counted:  number | null
  qty_variance: number | null
  cost_per_unit:  number
  variance_value: number | null
  keterangan:  string | null
  counted_by:  string | null
  counted_at:  string | null
}

// ─── Status ───────────────────────────────────────────────────────────────────
// Counting punya lifecycle 3-state sendiri (Draft->Counted->Posted) — BEDA
// dari status 'Not Posted'/'Waiting Approval'/... di inventory_transaction_header
// (dipakai Movement/BOM), jadi tidak reuse inventory-status-shared.ts.

export const COUNTING_STATUS_BADGE: Record<CountingStatus, string> = {
  Draft:    'bg-yellow-50 text-yellow-700',
  Counted:  'bg-blue-50 text-blue-700',
  Posted:   'bg-green-50 text-green-700',
  Reversed: 'bg-red-50 text-red-600',
}

export const COUNTING_STATUS_LABEL: Record<CountingStatus, string> = {
  Draft:    'Draft',
  Counted:  'Counted',
  Posted:   'Posted',
  Reversed: 'Reversed',
}

export const COUNTING_STATUS_OPTS = [
  { value: '',         label: '— Semua Status —' },
  { value: 'Draft',    label: 'Draft' },
  { value: 'Counted',  label: 'Counted' },
  { value: 'Posted',   label: 'Posted' },
  { value: 'Reversed', label: 'Reversed' },
]

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function fmtNum(v: number | string | null | undefined) {
  if (v == null || v === '') return '-'
  const n = parseFloat(String(v))
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

export function varianceColor(v: number | string | null | undefined): string {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? 0))
  if (isNaN(n) || n === 0) return 'text-gray-400'
  return n > 0 ? 'text-emerald-600' : 'text-red-500'
}

// ─── Cetak Blanko Hitung ────────────────────────────────────────────────────
// qty sistem SENGAJA tidak dicetak — penghitung tidak boleh terpengaruh angka
// lama, kolom "Qty Fisik" & "Keterangan" dikosongkan untuk diisi manual.

interface BlankHeader {
  counting_no:   string
  counting_date: string
  description:   string | null
  cabang_nama:   string | null
  cabang:        string
}
interface BlankLine {
  line_number: number
  gudang:      string
  gudang_nama: string | null
  produk_kode: string | null
  produk_nama: string | null
  satuan_nama: string | null
}

function escapeHtmlPrint(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function buildBlankCountHtml(header: BlankHeader, lines: BlankLine[]): string {
  const dt = new Date(header.counting_date)
  const tanggalStr = isNaN(dt.getTime()) ? header.counting_date : dt.toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' })

  const rows = lines.map((l) => `
    <tr>
      <td style="border:1px solid #999;padding:4px 8px;text-align:center;">${l.line_number}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(l.gudang_nama || l.gudang || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(l.produk_kode || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(l.produk_nama || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(l.satuan_nama || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;height:26px;"></td>
      <td style="border:1px solid #999;padding:4px 8px;"></td>
    </tr>`).join('')

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Blanko Hitung ${escapeHtmlPrint(header.counting_no)}</title>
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
  <h1>BLANKO HITUNG STOK (COUNTING)</h1>

  <table class="infobox" style="margin-bottom:-1px;">
    <tr>
      <td style="width:16%;">Tanggal</td>
      <td style="width:34%;">${escapeHtmlPrint(tanggalStr)}</td>
      <td style="width:16%;">No. Counting</td>
      <td style="width:34%;">${escapeHtmlPrint(header.counting_no)}</td>
    </tr>
    <tr>
      <td>Cabang</td>
      <td colspan="3">${escapeHtmlPrint(header.cabang_nama || header.cabang)}</td>
    </tr>
    <tr>
      <td>Deskripsi</td>
      <td colspan="3">${escapeHtmlPrint(header.description || '-')}</td>
    </tr>
  </table>

  <table style="margin-top:8px;">
    <tr>
      <td class="green-head" style="width:5%;">No</td>
      <td class="green-head" style="width:14%;">Gudang</td>
      <td class="green-head" style="width:12%;">Kode</td>
      <td class="green-head" style="width:30%;">Nama Produk</td>
      <td class="green-head" style="width:9%;">Satuan</td>
      <td class="green-head" style="width:15%;">Qty Fisik</td>
      <td class="green-head" style="width:15%;">Keterangan</td>
    </tr>
    ${rows}
  </table>

  <table style="margin-top:32px;">
    <tr>
      <td style="width:50%;">
        <div>Dihitung oleh,</div>
        <div style="height:60px;"></div>
        <div>( .......................... )</div>
      </td>
      <td style="width:50%;">
        <div>Diperiksa oleh,</div>
        <div style="height:60px;"></div>
        <div>( .......................... )</div>
      </td>
    </tr>
  </table>

  <script>window.onload = () => { window.print(); };</script>
</body></html>`
}

export async function fetchAndPrintBlankCount(countingId: string) {
  try {
    const r = await apiFetch<{ success: boolean; header: BlankHeader; lines: BlankLine[]; message?: string }>(
      `${API.countingPrintBlank}?counting_id=${countingId}`
    )
    if (!r.success) { toast.error(r.message || 'Gagal memuat data cetak.'); return }
    const html = buildBlankCountHtml(r.header, r.lines ?? [])
    const win = window.open('', '_blank')
    if (!win) { toast.error('Popup diblokir browser. Izinkan popup untuk mencetak.'); return }
    win.document.open()
    win.document.write(html)
    win.document.close()
  } catch { toast.error('Gagal memuat data cetak.') }
}

// ─── Cetak Hasil Hitung (bukti opname, sudah terisi) ────────────────────────
// Beda dari blanko: qty sistem SENGAJA DITAMPILKAN di sini (dicetak SETELAH
// dihitung, bukan sebelum) — untuk diarsipkan/ditandatangani sbg bukti opname.

interface ResultsHeader {
  counting_no:   string
  counting_date: string
  description:   string | null
  status:        string
  cabang_nama:   string | null
  cabang:        string
  total_variance_qty:   number | string | null
  total_variance_value: number | string | null
  created_by: string | null
  created_at: string | null
  counted_by: string | null
  counted_at: string | null
  posted_by:  string | null
  posted_at:  string | null
}
interface ResultsLine {
  line_number:  number
  gudang:       string
  gudang_nama:  string | null
  produk_kode:  string | null
  produk_nama:  string | null
  satuan_nama:  string | null
  qty_sistem:   number
  qty_counted:  number | null
  qty_variance: number | null
  variance_value: number | null
  keterangan:  string | null
}

function buildResultsHtml(header: ResultsHeader, lines: ResultsLine[]): string {
  const dt = new Date(header.counting_date)
  const tanggalStr = isNaN(dt.getTime()) ? header.counting_date : dt.toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' })
  const fmtIdr = (v: number | string | null | undefined) => new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v) || 0)

  const rows = lines.map((l) => {
    const varColor = (l.qty_variance ?? 0) === 0 ? '#6b7280' : (l.qty_variance ?? 0) > 0 ? '#059669' : '#dc2626'
    return `
    <tr>
      <td style="border:1px solid #999;padding:4px 8px;text-align:center;">${l.line_number}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(l.gudang_nama || l.gudang || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(l.produk_kode || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(l.produk_nama || '')}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtIdr(l.qty_sistem)}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${l.qty_counted == null ? '-' : fmtIdr(l.qty_counted)}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;color:${varColor};font-weight:bold;">${l.qty_variance == null ? '-' : fmtIdr(l.qty_variance)}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;color:${varColor};">${l.variance_value == null ? '-' : fmtIdr(l.variance_value)}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(l.keterangan || '')}</td>
    </tr>`
  }).join('')

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Hasil Hitung ${escapeHtmlPrint(header.counting_no)}</title>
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
  <h1>HASIL HITUNG STOK (COUNTING) — ${escapeHtmlPrint(header.status.toUpperCase())}</h1>

  <table class="infobox" style="margin-bottom:-1px;">
    <tr>
      <td style="width:16%;">Tanggal</td>
      <td style="width:34%;">${escapeHtmlPrint(tanggalStr)}</td>
      <td style="width:16%;">No. Counting</td>
      <td style="width:34%;">${escapeHtmlPrint(header.counting_no)}</td>
    </tr>
    <tr>
      <td>Cabang</td>
      <td>${escapeHtmlPrint(header.cabang_nama || header.cabang)}</td>
      <td>Total Selisih</td>
      <td style="color:${(Number(header.total_variance_qty) || 0) === 0 ? '#6b7280' : (Number(header.total_variance_qty) || 0) > 0 ? '#059669' : '#dc2626'};font-weight:bold;">
        ${fmtIdr(header.total_variance_qty)} qty · Rp ${fmtIdr(header.total_variance_value)}
      </td>
    </tr>
    <tr>
      <td>Deskripsi</td>
      <td colspan="3">${escapeHtmlPrint(header.description || '-')}</td>
    </tr>
  </table>

  <table style="margin-top:8px;">
    <tr>
      <td class="green-head" style="width:4%;">No</td>
      <td class="green-head" style="width:12%;">Gudang</td>
      <td class="green-head" style="width:10%;">Kode</td>
      <td class="green-head" style="width:24%;">Nama Produk</td>
      <td class="green-head" style="width:10%;">Qty Sistem</td>
      <td class="green-head" style="width:10%;">Qty Fisik</td>
      <td class="green-head" style="width:10%;">Selisih</td>
      <td class="green-head" style="width:10%;">Nilai (Rp)</td>
      <td class="green-head" style="width:10%;">Keterangan</td>
    </tr>
    ${rows}
  </table>

  <table style="margin-top:32px;">
    <tr>
      <td style="width:33%;">
        <div>Dihitung oleh,</div>
        <div style="height:60px;"></div>
        <div>( ${escapeHtmlPrint(header.counted_by || '..........................')} )</div>
      </td>
      <td style="width:33%;">
        <div>Diperiksa oleh,</div>
        <div style="height:60px;"></div>
        <div>( .......................... )</div>
      </td>
      <td style="width:34%;">
        <div>Disetujui oleh,</div>
        <div style="height:60px;"></div>
        <div>( ${escapeHtmlPrint(header.posted_by || '..........................')} )</div>
      </td>
    </tr>
  </table>

  <script>window.onload = () => { window.print(); };</script>
</body></html>`
}

export async function fetchAndPrintResults(countingId: string) {
  try {
    const r = await apiFetch<{ success: boolean; header: ResultsHeader; lines: ResultsLine[]; message?: string }>(
      `${API.countingPrintResults}?counting_id=${countingId}`
    )
    if (!r.success) { toast.error(r.message || 'Gagal memuat data cetak.'); return }
    const html = buildResultsHtml(r.header, r.lines ?? [])
    const win = window.open('', '_blank')
    if (!win) { toast.error('Popup diblokir browser. Izinkan popup untuk mencetak.'); return }
    win.document.open()
    win.document.write(html)
    win.document.close()
  } catch { toast.error('Gagal memuat data cetak.') }
}

// re-export formatDate untuk halaman yang hanya butuh helper ini dari module ini
export { formatDate }
