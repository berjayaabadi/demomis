// Helper cetak voucher BOM Journal — dipisah dari BomJournalPage.tsx sama
// pola dgn movement-shared.ts (endpoint print-data terpisah, HTML dibangun
// client-side, dibuka di window baru lalu window.print() otomatis). Beda
// dari Movement: BOM dikelompokkan PER MASTER (tiap master + komponennya
// sendiri), bukan tabel flat — cerminan struktur assembleMaster().

import { toast } from 'sonner'
import { API, apiFetch } from '@/lib/api'
import { formatDateTime } from '@/lib/date'

// ── Attachment ──────────────────────────────────────────────────────────────
export interface Attachment {
  attachment_id: string
  file_name:     string
  file_size:     number | string | null
  uploaded_by:   string | null
  uploaded_at:   string | null
}

export function fmtFileSize(v: number | string | null | undefined): string {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  if (isNaN(n) || n <= 0) return '-'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

interface PrintBomHeader {
  bom_number:      string
  journal_name:    string
  bom_date:        string
  cabang:          string
  description:     string | null
  status:          string
  total_qty:       number | string | null
  total_value:     number | string | null
  voucher_no:      string | null
  offset_account:  string | null
  departemen_nama?: string | null
  created_by:      string | null
  posted_by:       string | null
  posted_at:       string | null
}
interface PrintBomCabang {
  cabang_nama:   string | null
  cabang_pt:     string | null
  cabang_alamat: string | null
  cabang_kota:   string | null
  cabang_phone:  string | null
}
interface PrintBomLine {
  produk_kode:  string | null
  produk_nama:  string | null
  gudang_kode:  string | null
  satuan_nama:  string | null
  qty_per_unit: number | string
  keterangan:   string | null
}
interface PrintBomMaster {
  master_kode:        string
  master_nama:        string
  master_qty:         number | string
  master_gudang_kode: string | null
  lines:              PrintBomLine[]
}

function escapeHtmlPrint(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function buildBomJournalPrintHtml(header: PrintBomHeader, cabang: PrintBomCabang | null, masters: PrintBomMaster[]): string {
  const fmtIdr = (v: string | number | null | undefined) => new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v) || 0)
  const fmtQty = (v: string | number | null | undefined) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 }).format(Number(v) || 0)
  const dt = new Date(header.bom_date)
  const tanggalStr = isNaN(dt.getTime()) ? header.bom_date : dt.toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' })

  const masterBlocks = masters.map(m => {
    const mQty = Math.abs(Number(m.master_qty) || 0)
    const arah = Number(m.master_qty) > 0 ? 'Rakit' : 'Bongkar'
    const rows = m.lines.map((l, i) => `
      <tr>
        <td style="border:1px solid #999;padding:4px 8px;text-align:center;">${i + 1}</td>
        <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(l.produk_kode || '')} — ${escapeHtmlPrint(l.produk_nama || '')}</td>
        <td style="border:1px solid #999;padding:4px 8px;">${escapeHtmlPrint(l.gudang_kode || '-')}</td>
        <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtQty(l.qty_per_unit)} ${escapeHtmlPrint(l.satuan_nama || '')}</td>
        <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtQty((Number(l.qty_per_unit) || 0) * mQty)}</td>
      </tr>`).join('')

    return `
    <div style="margin-top:12px;border:1px solid #999;">
      <div style="background:#2e8b57;color:#fff;font-weight:bold;padding:5px 8px;">
        ${escapeHtmlPrint(m.master_kode)} — ${escapeHtmlPrint(m.master_nama)}
        &nbsp;·&nbsp; ${arah} ${fmtQty(mQty)} &nbsp;·&nbsp; Gudang: ${escapeHtmlPrint(m.master_gudang_kode || '-')}
      </div>
      <table style="width:100%;">
        <tr>
          <td class="green-head" style="width:5%;background:#e8f4ee;color:#111;">No</td>
          <td class="green-head" style="width:40%;background:#e8f4ee;color:#111;">Komponen</td>
          <td class="green-head" style="width:15%;background:#e8f4ee;color:#111;">Gudang</td>
          <td class="green-head" style="width:20%;background:#e8f4ee;color:#111;">Qty/Unit</td>
          <td class="green-head" style="width:20%;background:#e8f4ee;color:#111;">Total</td>
        </tr>
        ${rows}
      </table>
    </div>`
  }).join('')

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>BOM ${escapeHtmlPrint(header.bom_number)}</title>
<style>
  * { font-family: Arial, Helvetica, sans-serif; font-size: 12px; box-sizing: border-box; }
  body { margin: 24px; color: #111; }
  table { border-collapse: collapse; width: 100%; }
  h1 { text-align: center; font-size: 18px; margin: 0 0 16px; }
  .infobox { border: 1px solid #999; }
  .infobox td { border: 1px solid #999; padding: 6px 10px; vertical-align: top; }
  .green-head { text-align: center; padding: 5px 8px; border: 1px solid #999; }
</style>
</head>
<body>
  <table style="margin-bottom:8px;">
    <tr>
      <td style="width:33%;"><img src="/logo-miracle.png" onerror="this.style.display='none'" style="height:40px;" /></td>
      <td style="width:34%;text-align:center;"><h1>BOM JOURNAL (PRODUKSI RACIKAN)</h1></td>
      <td style="width:33%;"></td>
    </tr>
  </table>

  <table class="infobox">
    <tr>
      <td style="width:16%;">Tanggal</td>
      <td style="width:34%;">${escapeHtmlPrint(tanggalStr)}</td>
      <td style="width:16%;">No. BOM</td>
      <td style="width:34%;">${escapeHtmlPrint(header.bom_number)}</td>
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
      <td>${escapeHtmlPrint(header.voucher_no)}</td>
      <td>Departemen</td>
      <td>${escapeHtmlPrint(header.departemen_nama || '-')}</td>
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

  ${masterBlocks}

  <table style="margin-top:8px;">
    <tr>
      <td style="text-align:right;font-weight:bold;padding:4px 8px;">TOTAL HPP: ${fmtIdr(header.total_value)}</td>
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

export async function fetchAndPrintBomJournal(bomId: string) {
  try {
    const r = await apiFetch<{ success: boolean; header: PrintBomHeader; cabang: PrintBomCabang | null; masters: PrintBomMaster[]; message?: string }>(
      `${API.bomJournalPrintData}?bom_id=${bomId}`
    )
    if (!r.success) { toast.error(r.message || 'Gagal memuat data cetak.'); return }
    const html = buildBomJournalPrintHtml(r.header, r.cabang, r.masters ?? [])
    const win = window.open('', '_blank')
    if (!win) { toast.error('Popup diblokir browser. Izinkan popup untuk mencetak.'); return }
    win.document.open()
    win.document.write(html)
    win.document.close()
  } catch { toast.error('Gagal memuat data cetak.') }
}
