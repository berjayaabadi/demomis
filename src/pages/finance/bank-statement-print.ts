import { toast } from 'sonner'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'

// ─── Cetak Rekening Koran (D4) ────────────────────────────────────────────────
// Sama pola dgn bank-recon-print.ts: fetch transaksi (bank-account-ledger/
// transactions, sudah ada dari fitur Transactions tab), bangun HTML client-side,
// buka window baru yang panggil window.print() sendiri saat onload.

interface StatementAccount {
  account_id: string
  account_kode: string
  account_nama: string
  account_akun_kode: string | null
  account_cabang: string | null
}

interface StatementLine {
  buku_id: number
  buku_tanggal: string
  buku_ref: string | null
  buku_keterangan: string | null
  buku_debet: number | string
  buku_kredit: number | string
  buku_jenis: string | null
  running_balance: number
  is_cleared: 'Y' | 'N'
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function fmtIdr(v: string | number | null | undefined): string {
  return new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v) || 0)
}

function buildStatementHtml(
  account: StatementAccount, dateFrom: string, dateTo: string,
  opening: number, rows: StatementLine[], totalDebet: number, totalKredit: number,
): string {
  const lineRows = rows.length === 0
    ? '<tr><td colspan="7" style="border:1px solid #999;padding:8px;text-align:center;color:#777;">Tidak ada transaksi pada periode ini.</td></tr>'
    : rows.map((r, i) => `
    <tr>
      <td style="border:1px solid #999;padding:4px 8px;text-align:center;">${i + 1}</td>
      <td style="border:1px solid #999;padding:4px 8px;white-space:nowrap;">${formatDate(r.buku_tanggal)}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${esc(r.buku_ref || '-')}</td>
      <td style="border:1px solid #999;padding:4px 8px;">${esc(r.buku_keterangan || '-')}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${Number(r.buku_debet) ? fmtIdr(r.buku_debet) : '-'}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${Number(r.buku_kredit) ? fmtIdr(r.buku_kredit) : '-'}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;white-space:nowrap;">${fmtIdr(r.running_balance)}</td>
    </tr>`).join('')

  const closing = rows.length > 0 ? rows[rows.length - 1].running_balance : opening

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Rekening Koran ${esc(account.account_kode)}</title>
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
  <h1>REKENING KORAN</h1>

  <table class="infobox" style="margin-bottom:12px;">
    <tr>
      <td style="width:18%;">Bank Account</td>
      <td style="width:32%;"><b>${esc(account.account_kode)} — ${esc(account.account_nama)}</b></td>
      <td style="width:18%;">Periode</td>
      <td style="width:32%;"><b>${formatDate(dateFrom)} s/d ${formatDate(dateTo)}</b></td>
    </tr>
    <tr>
      <td>Ledger Account</td>
      <td>${esc(account.account_akun_kode || '-')}</td>
      <td>Opening Balance</td>
      <td>${fmtIdr(opening)}</td>
    </tr>
  </table>

  <table>
    <tr>
      <td class="green-head" style="width:4%;">No</td>
      <td class="green-head" style="width:10%;">Tanggal</td>
      <td class="green-head" style="width:14%;">Ref</td>
      <td class="green-head" style="width:30%;">Keterangan</td>
      <td class="green-head" style="width:13%;">Debet</td>
      <td class="green-head" style="width:13%;">Kredit</td>
      <td class="green-head" style="width:16%;">Saldo</td>
    </tr>
    ${lineRows}
    <tr>
      <td colspan="4" style="border:1px solid #999;padding:4px 8px;text-align:right;font-weight:bold;">TOTAL</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;font-weight:bold;white-space:nowrap;">${fmtIdr(totalDebet)}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;font-weight:bold;white-space:nowrap;">${fmtIdr(totalKredit)}</td>
      <td style="border:1px solid #999;padding:4px 8px;text-align:right;font-weight:bold;white-space:nowrap;">${fmtIdr(closing)}</td>
    </tr>
  </table>

  <script>window.onload = () => { window.print(); };</script>
</body></html>`
}

export async function fetchAndPrintStatement(accountId: string, dateFrom: string, dateTo: string) {
  try {
    const r = await apiFetch<{
      success: boolean; message?: string; account: StatementAccount
      results: StatementLine[]; opening_balance: number; total_debet: number; total_kredit: number
    }>(API.bankAccountLedgerTransactions, { method: 'POST', body: toFormBody({ account_id: accountId, date_from: dateFrom, date_to: dateTo }) })
    if (!r.success) { toast.error(r.message || 'Gagal memuat data cetak.'); return }
    const html = buildStatementHtml(r.account, dateFrom, dateTo, r.opening_balance ?? 0, r.results ?? [], r.total_debet ?? 0, r.total_kredit ?? 0)
    const win = window.open('', '_blank')
    if (!win) { toast.error('Popup diblokir browser. Izinkan popup untuk mencetak.'); return }
    win.document.open()
    win.document.write(html)
    win.document.close()
  } catch { toast.error('Gagal memuat data cetak.') }
}
