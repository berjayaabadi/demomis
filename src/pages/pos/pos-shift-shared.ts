import { API, apiFetch } from '@/lib/api'
import { toast } from 'sonner'

// ─── Tipe bersama modul Shift POS ────────────────────────────────────────────
// Store/Register/Terminal = pos_device; Channel Deployment = pos_device_user;
// Shift (buka/tutup kas) = pos_shift. Lihat backend PosDevice.php.

export interface PosDevice {
  device_id:        string
  device_kode:      string
  device_nama:      string
  device_cabang:    string
  /** COA kas — turunan dari master Cabang (cabang_akun), bukan kolom device. */
  device_akun_kas?: string | null
  device_aktif?:    string
  device_keterangan?: string | null
  /** 1 device = 1 user; kolom ini nama user pemegangnya (null bila kosong). */
  device_user_name?: string | null
  device_user_nama?: string | null
  device_user_count?: string | number
  device_shift_open?: string | number
}

export interface PosShift {
  shift_id:          string
  shift_no:          string
  shift_device:      string
  shift_device_kode: string | null
  shift_device_nama: string | null
  shift_cabang:      string
  shift_user:        string | null
  shift_user_name:   string | null
  shift_tanggal:     string | null
  shift_status:      'Open' | 'Closed'
  shift_open_at:     string | null
  shift_open_by:     string | null
  shift_modal_awal:  string | number
  shift_open_note:   string | null
  shift_close_at:    string | null
  shift_close_by:    string | null
  shift_cash_declared: string | number
  shift_cash_expected: string | number
  shift_cash_diff:     string | number
  shift_sales_cash:    string | number
  shift_sales_noncash: string | number
  shift_sales_total:   string | number
  shift_trx_count:     string | number
  shift_void_count:    string | number
  shift_close_note:  string | null
  shift_denom_json:  string | null
  shift_tender_json: string | null
  shift_z_printed:   string | number
}

export interface TenderRow {
  pay_method: string
  pay_method_kode: string | null
  pay_type: string | null
  pay_bank?: string | null
  /** Nama & akun GL dari master payment_method (pola AX: tender ↔ akun). */
  method_nama?: string | null
  method_akun?: string | null
  /** Golongan hasil klasifikasi server: Tunai | Non-Tunai | Customer Account. */
  golongan?: string | null
  n: string | number
  amount: string | number
}

export interface ShiftRecap {
  trx_count:     number | string
  void_count:    number | string
  sales_total:   number | string
  sales_cash:    number | string
  sales_noncash: number | string
  /** Relief AR (pengambilan paket) — bukan uang masuk. */
  sales_custacc?: number | string
  modal_awal:    number | string
  cash_expected: number | string
  tender:        TenderRow[]
}

export interface MyAccess {
  success: boolean
  is_admin: boolean
  cabang: string
  devices: PosDevice[]
  open_shift: PosShift | null
  shift_required: boolean
  device_required: boolean
  can_use_pos: boolean
  message?: string
}

/**
 * Label device "KODE · Nama". Nama disembunyikan bila sama dengan kode —
 * device sering diberi kode & nama identik, dan tanpa ini tampil dobel
 * ("KASIR1-TH · KASIR1-TH").
 */
export function deviceLabel(kode?: string | null, nama?: string | null): string {
  const k = (kode ?? '').trim()
  const n = (nama ?? '').trim()
  if (!k) return n
  return !n || n.toLowerCase() === k.toLowerCase() ? k : `${k} · ${n}`
}

export const fmtRp = (n: number | string | null | undefined) =>
  new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Number(n ?? 0))

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))

const fmtDateTime = (s: string | null | undefined) => {
  if (!s) return '-'
  const d = new Date(String(s).replace(' ', 'T'))
  if (isNaN(d.getTime())) return String(s)
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

// ─── Z-Report / X-Report ─────────────────────────────────────────────────────

export interface ZReportData {
  success: boolean
  is_final: boolean          // true = Z-Report (shift Closed), false = X-Report (preview)
  shift: PosShift
  cabang: { cabang_nama?: string; cabang_alamat?: string; cabang_kota?: string; cabang_phone?: string } | null
  recap: ShiftRecap
  per_pool: { pool: string | null; n: string | number; qty: string | number; total: string | number }[]
  trx: {
    pos_id: string; pos_no: string; pos_tanggal: string; pos_type: string; pos_pool: string
    pos_cust_nama: string | null; pos_total: string | number; pos_status: string; pos_date_create: string
  }[]
  printed_at: string
  printed_by: string
  message?: string
}

/**
 * Z-Report dicetak dengan lebar struk (80mm) supaya bisa keluar di printer
 * thermal kasir — bukan A4 seperti laporan inventory.
 */
export function buildZReportHtml(d: ZReportData): string {
  const s = d.shift
  const r = d.recap
  const isFinal = d.is_final
  const title = isFinal ? 'Z-REPORT (END OF DAY)' : 'X-REPORT (SHIFT BERJALAN)'

  const diff = Number(s.shift_cash_diff ?? 0)
  const declared = Number(s.shift_cash_declared ?? 0)
  const expected = Number(isFinal ? s.shift_cash_expected : r.cash_expected)

  const line = (label: string, value: string, bold = false) =>
    `<tr${bold ? ' class="b"' : ''}><td>${esc(label)}</td><td class="r">${esc(value)}</td></tr>`

  // Rincian cara bayar dikelompokkan per golongan (Tunai / Non-Tunai /
  // Customer Account) — pola AX: tiap tender berdiri sendiri beserta akun GL-nya.
  const tenders = r.tender ?? []
  const tenderGroup = (golongan: string) => {
    const rows = tenders.filter(t => (t.golongan ?? '') === golongan)
    if (!rows.length) return ''
    const body = rows.map(t => {
      const nama = t.method_nama || t.pay_method_kode || t.pay_method
      return `<tr><td>${esc(nama)} <span class="muted">(${esc(t.n)}x)</span></td>`
        + `<td class="r">${esc(fmtRp(t.amount))}</td></tr>`
    }).join('')
    const sub = rows.reduce((s, t) => s + Number(t.amount ?? 0), 0)
    return `<tr><td colspan="2" class="grp">${esc(golongan)}</td></tr>${body}`
      + `<tr class="sub-t"><td>Subtotal ${esc(golongan)}</td><td class="r">${esc(fmtRp(sub))}</td></tr>`
  }
  const tenderRows = tenders.length
    ? ['Tunai', 'Non-Tunai', 'Customer Account'].map(tenderGroup).join('')
    : '<tr><td colspan="2" class="c muted">— tidak ada pembayaran —</td></tr>'

  const poolRows = (d.per_pool ?? []).length
    ? (d.per_pool ?? []).map(p =>
        line(`${p.pool || '-'} (${p.n} baris)`, fmtRp(p.total))).join('')
    : '<tr><td colspan="2" class="c muted">— tidak ada penjualan —</td></tr>'

  return `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><title>${esc(title)} ${esc(s.shift_no)}</title>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  body { font-family: 'Courier New', monospace; font-size: 11px; color: #000; width: 72mm; margin: 0 auto; }
  h1 { font-size: 13px; text-align: center; margin: 0 0 2px; letter-spacing: .5px; }
  .sub { text-align: center; font-size: 10px; margin-bottom: 2px; }
  .muted { color: #555; font-size: 10px; }
  .c { text-align: center; }
  .r { text-align: right; }
  .b td { font-weight: bold; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 1px 0; vertical-align: top; }
  hr { border: 0; border-top: 1px dashed #000; margin: 5px 0; }
  .sec { font-weight: bold; margin: 6px 0 2px; font-size: 11px; text-transform: uppercase; }
  .big td { font-size: 13px; font-weight: bold; }
  .warn { text-align: center; font-weight: bold; border: 1px solid #000; padding: 3px; margin-top: 4px; }
  .grp { font-weight: bold; padding-top: 3px; text-transform: uppercase; font-size: 10px; }
  .sub-t td { border-top: 1px dotted #999; font-weight: bold; }
</style></head><body>

  <h1>${esc(d.cabang?.cabang_nama || s.shift_cabang)}</h1>
  ${d.cabang?.cabang_alamat ? `<div class="sub">${esc(d.cabang.cabang_alamat)}${d.cabang.cabang_kota ? ', ' + esc(d.cabang.cabang_kota) : ''}</div>` : ''}
  ${d.cabang?.cabang_phone ? `<div class="sub">Telp. ${esc(d.cabang.cabang_phone)}</div>` : ''}
  <hr>
  <h1>${esc(title)}</h1>
  ${!isFinal ? '<div class="sub"><b>*** BELUM FINAL — SHIFT MASIH BERJALAN ***</b></div>' : ''}
  <hr>

  <table>
    ${line('No. Shift', s.shift_no)}
    ${line('Device / Register', deviceLabel(s.shift_device_kode, s.shift_device_nama) || '-')}
    ${line('Cabang', s.shift_cabang)}
    ${line('Kasir', `${s.shift_user_name || '-'}`)}
    ${line('Buka kas', fmtDateTime(s.shift_open_at))}
    ${line('Dibuka oleh', s.shift_open_by || '-')}
    ${line('Tutup kas', isFinal ? fmtDateTime(s.shift_close_at) : '— belum ditutup —')}
    ${isFinal ? line('Ditutup oleh', s.shift_close_by || '-') : ''}
  </table>

  <hr>
  <div class="sec">Rekap Penjualan</div>
  <table>
    ${line('Jumlah transaksi', String(r.trx_count ?? 0))}
    ${line('Transaksi void/retur', String(r.void_count ?? 0))}
    ${line('Penjualan tunai', fmtRp(r.sales_cash))}
    ${line('Penjualan non-tunai', fmtRp(r.sales_noncash))}
    ${Number(r.sales_custacc ?? 0) !== 0 ? line('Customer Account (relief AR)', fmtRp(r.sales_custacc)) : ''}
  </table>
  <table class="big">
    ${line('TOTAL PENJUALAN', fmtRp(r.sales_total), true)}
  </table>

  <hr>
  <div class="sec">Rincian Cara Bayar</div>
  <table>${tenderRows}</table>

  <hr>
  <div class="sec">Penjualan per Pool</div>
  <table>${poolRows}</table>

  <hr>
  <div class="sec">Rekonsiliasi Kas</div>
  <table>
    ${line('Kas awal (buka shift)', fmtRp(r.modal_awal))}
    ${line('+ Penjualan tunai', fmtRp(r.sales_cash))}
    ${line('= Kas seharusnya', fmtRp(expected), true)}
    ${isFinal ? line('Kas akhir (tutup shift)', fmtRp(declared), true) : ''}
  </table>
  ${isFinal ? `<div class="warn">SELISIH: ${diff === 0 ? 'NIHIL (PAS)' : (diff > 0 ? 'LEBIH ' : 'KURANG ') + fmtRp(Math.abs(diff))}</div>` : ''}

  ${s.shift_open_note ? `<hr><div class="sec">Catatan buka kas</div><div>${esc(s.shift_open_note)}</div>` : ''}
  ${s.shift_close_note ? `<hr><div class="sec">Catatan tutup kas</div><div>${esc(s.shift_close_note)}</div>` : ''}

  <hr>
  <div class="muted c">
    Dicetak ${esc(fmtDateTime(d.printed_at))} oleh ${esc(d.printed_by)}<br>
    ${isFinal ? `Cetakan ke-${Number(s.shift_z_printed ?? 0)}` : 'Laporan sementara — bukan bukti EOD'}
  </div>

  <table style="margin-top:14px;">
    <tr>
      <td class="c" style="width:50%;">Kasir<div style="height:38px;"></div>( ${esc(s.shift_user_name || '')} )</td>
      <td class="c" style="width:50%;">Diperiksa<div style="height:38px;"></div>( .................. )</td>
    </tr>
  </table>

  <script>window.onload = () => { window.print(); };</script>
</body></html>`
}

/** Ambil data Z-Report dari server lalu buka jendela cetak. */
export async function fetchAndPrintZReport(shiftId: string | number) {
  try {
    const r = await apiFetch<ZReportData>(`${API.posShiftZReport}?shift_id=${shiftId}`)
    if (!r.success) { toast.error(r.message || 'Gagal memuat Z-Report.'); return }
    const win = window.open('', '_blank')
    if (!win) { toast.error('Popup diblokir browser. Izinkan popup untuk mencetak.'); return }
    win.document.open()
    win.document.write(buildZReportHtml(r))
    win.document.close()
  } catch { toast.error('Gagal memuat Z-Report.') }
}
