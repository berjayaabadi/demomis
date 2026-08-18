import { toast } from 'sonner'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/date'

// ─── Print Bank Reconciliation ───────────────────────────────────────────────
// Pola sama dgn fetchAndPrintMovement (movement-shared.ts): endpoint report
// mengembalikan payload mentah, HTML dibangun client-side lalu dibuka di window
// baru yang memanggil window.print() sendiri saat onload.

export interface ReconReportRecon {
  recon_id: number
  recon_no: string
  recon_statement_date: string
  recon_statement_balance: number | string
  recon_status: string
  recon_creator: string | null
  recon_date_create: string | null
  recon_posted_by: string | null
  recon_posted_at: string | null
  recon_reversed_by?: string | null
  recon_reversed_at?: string | null
  recon_reverse_reason?: string | null
}

export interface ReconReportAccount {
  account_id: string
  account_kode: string
  account_nama: string
  account_no_rek: string | null
  account_akun_kode: string | null
  account_cabang: string | null
  group_nama: string | null
}

export interface ReconReportLine {
  line_id: number
  line_buku_id: number
  line_amount: number | string
  line_matched_at: string | null
  buku_tanggal: string | null
  buku_ref: string | null
  buku_ref2: string | null
  buku_keterangan: string | null
  buku_debet: number | string | null
  buku_kredit: number | string | null
  buku_jenis: string | null
}

export interface ReconReportAdjustment {
  adj_id: number
  adj_tanggal: string
  adj_tipe: string
  adj_akun_kode: string
  adj_amount: number | string
  adj_keterangan: string | null
  adj_created_by: string | null
  adj_created_at: string | null
  akun_nama: string | null
}

export interface ReconReportSummary {
  statement_balance: number
  cleared_balance: number
  gl_balance: number
  difference: number
  total_adjustment: number
  line_count: number
  adjustment_count: number
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function fmtIdr(v: string | number | null | undefined): string {
  return new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v) || 0)
}

function buildReconPrintHtml(
  recon: ReconReportRecon,
  account: ReconReportAccount,
  lines: ReconReportLine[],
  adjustments: ReconReportAdjustment[],
  summary: ReconReportSummary,
): string {
  const lineRows = lines.length === 0
    ? '<tr><td colspan="7" style="border:1px solid #999;padding:8px;text-align:center;color:#777;">Tidak ada baris ter-cleared.</td></tr>'
    : lines.map((l, i) => `
    <tr>
      <td style="border:1px solid #999;padding:4px 8px;text-align:center;">${i + 1}</td>
      <td style="border:1px solid #999;padding:4px 8px;white-space:nowrap;">${l.buku_tanggal ? formatDate(l.buku_tanggal) : '-'}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${esc(l.buku_ref || '-')}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${esc(l.buku_keterangan || '-')}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${Number(l.buku_debet) ? fmtIdr(l.buku_debet) : '-'}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${Number(l.buku_kredit) ? fmtIdr(l.buku_kredit) : '-'}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtIdr(l.line_amount)}</td>
    </tr>`).join('')

  const adjRows = adjustments.length === 0
    ? '<tr><td colspan="6" style="border:1px solid #999;padding:8px;text-align:center;color:#777;">Tidak ada adjustment.</td></tr>'
    : adjustments.map((a, i) => `
    <tr>
      <td style="border:1px solid #999;padding:4px 8px;text-align:center;">${i + 1}</td>
      <td style="border:1px solid #999;padding:4px 8px;white-space:nowrap;">${formatDate(a.adj_tanggal)}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${esc(a.adj_tipe)}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${esc(a.adj_akun_kode)}${a.akun_nama ? ' — ' + esc(a.akun_nama) : ''}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${esc(a.adj_keterangan || '-')}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtIdr(a.adj_amount)}</td>
    </tr>`).join('')

  const sumRow = (label: string, value: number, bold = false) => `
    <tr>
      <td style="border:1px solid #999;padding:5px 10px;${bold ? 'font-weight:bold;' : ''}">${esc(label)}</td>
      <td style="border:1px solid #999;padding:5px 10px;text-align:right;white-space:nowrap;${bold ? 'font-weight:bold;' : ''}">${fmtIdr(value)}</td>
    </tr>`

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Bank Reconciliation ${esc(recon.recon_no)}</title>
<style>
  * { font-family: Arial, Helvetica, sans-serif; font-size: 12px; box-sizing: border-box; }
  body { margin: 24px; color: #111; }
  table { border-collapse: collapse; width: 100%; }
  h1 { text-align: center; font-size: 18px; margin: 0 0 16px; }
  h2 { font-size: 13px; margin: 18px 0 6px; }
  .infobox { border: 1px solid #999; }
  .infobox td { border: 1px solid #999; padding: 6px 10px; vertical-align: top; }
  .green-head { background: #2e8b57; color: #fff; font-weight: bold; text-align: center; padding: 5px 8px; border: 1px solid #999; }
</style>
</head>
<body>
  <table style="margin-bottom:8px;">
    <tr>
      <td style="width:33%;"><img src="/logo-miracle.png" onerror="this.style.display='none'" style="height:40px;" /></td>
      <td style="width:34%;text-align:center;"><h1>BANK RECONCILIATION</h1></td>
      <td style="width:33%;"></td>
    </tr>
  </table>

  <table class="infobox">
    <tr>
      <td style="width:18%;">Bank Account</td>
      <td style="width:32%;"><b>${esc(account.account_kode)} — ${esc(account.account_nama)}</b></td>
      <td style="width:18%;">No. Reconciliation</td>
      <td style="width:32%;"><b>${esc(recon.recon_no)}</b></td>
    </tr>
    <tr>
      <td>No. Rekening</td>
      <td>${esc(account.account_no_rek || '-')}</td>
      <td>Statement Date</td>
      <td>${formatDate(recon.recon_statement_date)}</td>
    </tr>
    <tr>
      <td>Ledger Account</td>
      <td>${esc(account.account_akun_kode || '-')}</td>
      <td>Status</td>
      <td><b>${esc(recon.recon_status)}</b></td>
    </tr>
    <tr>
      <td>Bank Group</td>
      <td>${esc(account.group_nama || '-')}</td>
      <td>Posted</td>
      <td>${esc(recon.recon_posted_by || '-')}${recon.recon_posted_at ? ' (' + formatDateTime(recon.recon_posted_at) + ')' : ''}</td>
    </tr>
    ${recon.recon_status === 'Reversed' ? `
    <tr>
      <td>Reversed</td>
      <td>${esc(recon.recon_reversed_by || '-')}${recon.recon_reversed_at ? ' (' + formatDateTime(recon.recon_reversed_at) + ')' : ''}</td>
      <td>Alasan Reverse</td>
      <td>${esc(recon.recon_reverse_reason || '-')}</td>
    </tr>` : ''}
  </table>

  <h2>RINGKASAN</h2>
  <table class="infobox" style="width:60%;">
    ${sumRow('Saldo Statement Bank', summary.statement_balance)}
    ${sumRow('Cleared Balance (GL ter-cleared)', summary.cleared_balance)}
    ${sumRow('Saldo GL per tanggal statement', summary.gl_balance)}
    ${sumRow('Total Adjustment', summary.total_adjustment)}
    ${sumRow('Selisih (Statement - Cleared)', summary.difference, true)}
  </table>

  <h2>TRANSAKSI TER-CLEARED (${summary.line_count} baris)</h2>
  <table>
    <tr>
      <td class="green-head" style="width:4%;">No</td>
      <td class="green-head" style="width:11%;">Tanggal</td>
      <td class="green-head" style="width:14%;">Ref</td>
      <td class="green-head" style="width:33%;">Keterangan</td>
      <td class="green-head" style="width:12%;">Debet</td>
      <td class="green-head" style="width:12%;">Kredit</td>
      <td class="green-head" style="width:14%;">Net</td>
    </tr>
    ${lineRows}
    <tr>
      <td colspan="6" style="border:1px solid #999;padding:4px 8px;text-align:right;font-weight:bold;">TOTAL CLEARED</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;font-weight:bold;white-space:nowrap;">${fmtIdr(summary.cleared_balance)}</td>
    </tr>
  </table>

  <h2>ADJUSTMENT (${summary.adjustment_count} baris)</h2>
  <table>
    <tr>
      <td class="green-head" style="width:4%;">No</td>
      <td class="green-head" style="width:11%;">Tanggal</td>
      <td class="green-head" style="width:15%;">Tipe</td>
      <td class="green-head" style="width:28%;">Akun Lawan</td>
      <td class="green-head" style="width:28%;">Keterangan</td>
      <td class="green-head" style="width:14%;">Nilai</td>
    </tr>
    ${adjRows}
    <tr>
      <td colspan="5" style="border:1px solid #999;padding:4px 8px;text-align:right;font-weight:bold;">TOTAL ADJUSTMENT</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;font-weight:bold;white-space:nowrap;">${fmtIdr(summary.total_adjustment)}</td>
    </tr>
  </table>

  <table style="margin-top:32px;">
    <tr>
      <td style="width:50%;">
        <div>Dibuat oleh,</div>
        <div style="height:60px;"></div>
        <div>( ${esc(recon.recon_creator || '..........................')} )</div>
      </td>
      <td style="width:50%;">
        <div>Disetujui oleh,</div>
        <div style="height:60px;"></div>
        <div>( ${esc(recon.recon_posted_by || '..........................')} )</div>
      </td>
    </tr>
  </table>

  <script>window.onload = () => { window.print(); };</script>
</body></html>`
}

export async function fetchAndPrintReconciliation(reconId: number) {
  try {
    const r = await apiFetch<{
      success: boolean; message?: string
      recon: ReconReportRecon; account: ReconReportAccount
      lines: ReconReportLine[]; adjustments: ReconReportAdjustment[]; summary: ReconReportSummary
    }>(API.bankReconciliationReport, { method: 'POST', body: toFormBody({ recon_id: String(reconId) }) })
    if (!r.success) { toast.error(r.message || 'Gagal memuat data cetak.'); return }
    const html = buildReconPrintHtml(r.recon, r.account, r.lines ?? [], r.adjustments ?? [], r.summary)
    const win = window.open('', '_blank')
    if (!win) { toast.error('Popup diblokir browser. Izinkan popup untuk mencetak.'); return }
    win.document.open()
    win.document.write(html)
    win.document.close()
  } catch { toast.error('Gagal memuat data cetak.') }
}
