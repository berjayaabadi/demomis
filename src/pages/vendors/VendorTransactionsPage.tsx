import { useEffect, useState, useCallback, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Loader2, Search, X } from 'lucide-react'
import { API, apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'
import { PageHeader } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'

// ─── VendorTransactionsPage ─────────────────────────────────────────────────
// Ledger transaksi per vendor: Voucher / Date / Invoice / Description / Amount.
// Dibuka dari VendorsPage (klik nama vendor) via query string
// ?supplier=ID&kode=...&nama=...
//
// Toolbar "Voucher" & "View settlements" meniru layar Vendor transactions AX
// D365: pilih SATU baris (checkbox, radio-select) lalu:
//   - Voucher         -> jurnal buku_besar yang terbentuk atas dokumen itu.
//   - View settlements -> invoice/CN lawan yang saling men-settle dg dokumen itu.
//
// Amount vs Balance (pola AX):
//   Amount  = nilai PENUH dokumen saat diposting, tidak pernah berubah.
//             Invoice negatif (menaikkan hutang), Credit Note positif.
//   Balance = SISA outstanding saat ini. Invoice: negatif sampai lunas, lalu 0
//             (baris tetap tampil meski sudah lunas). Credit Note: selalu 0
//             (CN langsung men-settle penuh ke invoice asal saat diposting).

interface LedgerRow {
  /** null utk baris Payment — bukan dokumen purchase_invoice. */
  pinv_id:     string | null
  voucher:     string
  doc_type:    string   // 'Invoice' | 'Credit Note' | 'Payment'
  doc_date:    string
  order_no:    string | null
  vendor_ref:  string | null
  keterangan:  string
  amount:      number
  balance:     number
}

interface TrxResponse {
  success:   boolean
  message?:  string
  saldo_ap?: number
  results?:  LedgerRow[]
}

interface AccountingRow {
  buku_akun_kode:  string
  akun_nama:       string | null
  buku_keterangan: string | null
  buku_debet:      string | number
  buku_kredit:     string | number
  buku_jenis:      string
}

interface SettlementRow {
  aps_no:            string
  aps_tanggal:       string
  aps_invoice_ref:   string
  aps_source_type:   string
  aps_source_ref:    string
  aps_amount:        number
  aps_status:        string
  aps_keterangan:    string | null
  counter_pinv_id:   string | null
  counter_total:     number
  counter_vendor_ref: string | null
  counter_doc_type:  string | null
}

const fmtRp = (n: number) =>
  new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)

export default function VendorTransactionsPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const supplierId   = searchParams.get('supplier') ?? ''
  const supplierKode = searchParams.get('kode') ?? ''
  const supplierNama = searchParams.get('nama') ?? ''

  const [rows, setRows]         = useState<LedgerRow[]>([])
  const [saldoAp, setSaldoAp]   = useState(0)
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState<string | null>(null)
  const [search, setSearch]     = useState('')

  // Select maksimal SATU baris (radio-style), spt grid Vendor transactions AX.
  // Kunci baris TIDAK memakai pinv_id saja — baris Payment pinv_id-nya null,
  // sehingga semua baris Payment akan dianggap baris yang sama.
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const rowKeyOf = (r: LedgerRow) => r.pinv_id ?? `${r.doc_type}:${r.voucher}:${r.doc_date}`
  const selectedRow = rows.find((r) => rowKeyOf(r) === selectedId) ?? null

  // ── Modal Voucher / Vouchers (jurnal buku_besar) ──
  const [acctOpen, setAcctOpen]       = useState(false)
  const [acctRows, setAcctRows]       = useState<AccountingRow[]>([])
  const [acctVoucher, setAcctVoucher] = useState('')
  const [acctLoading, setAcctLoading] = useState(false)
  const [acctRingkas, setAcctRingkas] = useState(false)

  // ── Modal View settlements ──
  const [settleOpen, setSettleOpen]       = useState(false)
  const [settleRows, setSettleRows]       = useState<SettlementRow[]>([])
  const [settleVoucher, setSettleVoucher] = useState('')
  const [settleLoading, setSettleLoading] = useState(false)

  const load = useCallback(() => {
    if (!supplierId) return
    let aborted = false
    setLoading(true); setError(null)
    apiFetch<TrxResponse>(`${API.purchaseInvoiceVendorTransactions}?supplier=${supplierId}`)
      .then((res) => {
        if (aborted) return
        if (res.success) { setRows(res.results ?? []); setSaldoAp(res.saldo_ap ?? 0) }
        else setError(res.message ?? 'Gagal memuat transaksi')
      })
      .catch((e: unknown) => { if (!aborted) setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server') })
      .finally(() => { if (!aborted) setLoading(false) })
    return () => { aborted = true }
  }, [supplierId])

  useEffect(() => { const cleanup = load(); return cleanup }, [load])

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((r) =>
      r.voucher.toLowerCase().includes(q)
      || (r.order_no || '').toLowerCase().includes(q)
      || (r.vendor_ref || '').toLowerCase().includes(q)
      || (r.keterangan || '').toLowerCase().includes(q)
    )
  }, [rows, search])

  async function openAccounting(ringkas: boolean) {
    if (!selectedRow) return
    setAcctRingkas(ringkas)
    setAcctOpen(true)
    setAcctRows([])
    setAcctVoucher(selectedRow.voucher)
    setAcctLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; voucher: string; rows: AccountingRow[] }>(
        `${API.purchaseInvoiceAccounting}?pinv_id=${selectedRow.pinv_id}`, { cache: 'no-store' }
      )
      if (res.success) { setAcctRows(res.rows ?? []); setAcctVoucher(res.voucher ?? selectedRow.voucher) }
    } catch { /* ignore */ }
    finally { setAcctLoading(false) }
  }

  async function openSettlements() {
    if (!selectedRow) return
    setSettleOpen(true)
    setSettleRows([])
    setSettleVoucher(selectedRow.voucher)
    setSettleLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; voucher: string; rows: SettlementRow[] }>(
        `${API.purchaseInvoiceSettlements}?pinv_id=${selectedRow.pinv_id}`, { cache: 'no-store' }
      )
      if (res.success) { setSettleRows(res.rows ?? []); setSettleVoucher(res.voucher ?? selectedRow.voucher) }
    } catch { /* ignore */ }
    finally { setSettleLoading(false) }
  }

  // Netted-per-account view (spt "Voucher" transactions D365): 1 baris per akun,
  // dikelompokkan per buku_jenis supaya jurnal asli & pembalik tetap terpisah.
  interface VoucherLineRow { akun_kode: string; akun_nama: string; keterangan: string; amountSigned: number; amount: number }
  interface VoucherGroup { jenis: string; rows: VoucherLineRow[] }
  const voucherGroups: VoucherGroup[] = (() => {
    const byJenis = new Map<string, Map<string, VoucherLineRow>>()
    for (const r of acctRows) {
      const net = Number(r.buku_debet) - Number(r.buku_kredit)
      const postingType = (r.buku_keterangan ?? '').split(' / ')[0] || (r.akun_nama ?? '-')
      const key = `${r.buku_akun_kode}|${postingType}`
      let map = byJenis.get(r.buku_jenis)
      if (!map) { map = new Map(); byJenis.set(r.buku_jenis, map) }
      const existing = map.get(key)
      if (existing) {
        existing.amountSigned += net
        existing.amount = Math.abs(existing.amountSigned)
      } else {
        map.set(key, { akun_kode: r.buku_akun_kode, akun_nama: r.akun_nama ?? '-', keterangan: postingType, amountSigned: net, amount: Math.abs(net) })
      }
    }
    return Array.from(byJenis.entries()).map(([jenis, map]) => ({
      jenis,
      rows: Array.from(map.values()).filter((r) => Math.abs(r.amountSigned) > 0.001),
    })).filter((g) => g.rows.length > 0)
  })()

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Master Data', href: '#' }, { label: 'Vendors', href: '#' }, { label: 'Vendor Transactions' }]}
        title={
          <span className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate(-1)}
              title="Kembali"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 hover:text-gray-700 transition-colors flex-shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span>Vendor Transactions</span>
          </span>
        }
        right={
          <span className="text-[13px] text-gray-500">
            {supplierKode ? `${supplierKode} — ${supplierNama}` : supplierNama}
          </span>
        }
      />

      {/* Toolbar: Voucher / View settlements sejajar search.
          Kedua aksi memakai endpoint berbasis pinv_id, sehingga baris Payment
          (pinv_id null) tidak bisa dibuka dari sini — dinonaktifkan. */}
      <div className="flex items-center gap-3 mb-3 flex-shrink-0 flex-wrap">
        <button
          type="button" disabled={!selectedRow?.pinv_id}
          onClick={() => openAccounting(true)}
          className={cn('text-[13px] transition-colors',
            selectedRow?.pinv_id ? 'text-brand-600 hover:text-brand-700' : 'text-gray-300 cursor-not-allowed')}>
          Voucher
        </button>
        <span className="text-gray-300 select-none">|</span>
        <button
          type="button" disabled={!selectedRow?.pinv_id}
          onClick={openSettlements}
          className={cn('text-[13px] transition-colors',
            selectedRow?.pinv_id ? 'text-brand-600 hover:text-brand-700' : 'text-gray-300 cursor-not-allowed')}>
          View settlements
        </button>
        {!selectedRow && (
          <span className="text-[11px] text-gray-400">Centang satu baris untuk mengaktifkan aksi.</span>
        )}
        {selectedRow && !selectedRow.pinv_id && (
          <span className="text-[11px] text-gray-400">
            Baris Payment — detail jurnalnya dibuka dari menu Vendor Payment Journal.
          </span>
        )}

        <div className="flex-1" />

        {/* Search bar */}
        <div className="relative w-full sm:w-[320px]">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari voucher / PO / invoice vendor / deskripsi..."
            className="h-9 w-full pl-9 pr-8 text-[13px] border border-gray-300 rounded-md outline-none focus:border-brand-400"
          />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Tabel ledger */}
      <div className="flex-1 min-h-0 overflow-auto border border-gray-200 rounded-lg">
        <table className="w-full text-[13px] border-collapse" style={{ tableLayout: 'fixed' }}>
          <thead className="sticky top-0 bg-gray-50 z-10">
            <tr className="border-b border-gray-200 text-left">
              <th className="px-3 py-2 font-medium text-gray-600 w-[36px]" />
              <th className="px-3 py-2 font-medium text-gray-600 w-[160px]">Voucher</th>
              <th className="px-3 py-2 font-medium text-gray-600 w-[100px]">Date</th>
              <th className="px-3 py-2 font-medium text-gray-600 w-[150px]">Invoice</th>
              <th className="px-3 py-2 font-medium text-gray-600">Description</th>
              <th className="px-3 py-2 font-medium text-gray-600 w-[140px] text-right">Amount</th>
              <th className="px-3 py-2 font-medium text-gray-600 w-[140px] text-right">Balance</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={7} className="py-8 text-center text-gray-400"><Loader2 className="w-5 h-5 animate-spin inline mr-2" />Memuat...</td></tr>
            )}
            {error && !loading && (
              <tr><td colSpan={7} className="py-8 text-center text-red-500">{error}</td></tr>
            )}
            {!loading && !error && filteredRows.length === 0 && (
              <tr><td colSpan={7} className="py-8 text-center text-gray-400">{rows.length === 0 ? 'Belum ada transaksi.' : 'Tidak ada hasil untuk pencarian ini.'}</td></tr>
            )}
            {!loading && !error && filteredRows.map((r, i) => {
              const rk = rowKeyOf(r)
              return (
              <tr
                key={`${rk}-${i}`}
                onClick={() => setSelectedId(selectedId === rk ? null : rk)}
                className={cn('border-b border-gray-100 last:border-b-0 hover:bg-gray-50/50 cursor-pointer', selectedId === rk && 'bg-blue-50 hover:bg-blue-50')}
              >
                <td className="px-3 py-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="radio"
                    className="align-middle"
                    checked={selectedId === rk}
                    onChange={() => setSelectedId(selectedId === rk ? null : rk)}
                  />
                </td>
                <td className="px-3 py-1.5 font-mono text-[12px] text-gray-700 whitespace-nowrap">{r.voucher}</td>
                <td className="px-3 py-1.5 text-gray-600 whitespace-nowrap">{formatDate(r.doc_date)}</td>
                <td className="px-3 py-1.5 font-mono text-[12px] text-gray-700 whitespace-nowrap">{r.vendor_ref || '-'}</td>
                <td className="px-3 py-1.5 text-gray-700 whitespace-nowrap overflow-hidden text-ellipsis max-w-0" title={r.keterangan}>
                  {r.keterangan}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums text-gray-800 whitespace-nowrap">{fmtRp(r.amount)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-gray-800 whitespace-nowrap">{fmtRp(r.balance)}</td>
              </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Footer: Saldo Hutang + Kembali */}
      <div className="flex items-center justify-between gap-4 px-1 py-2.5 flex-shrink-0">
        <span className="text-[12px] text-gray-500">
          Saldo Hutang: <strong className={saldoAp < 0 ? 'text-red-600' : 'text-gray-700'}>Rp {fmtRp(saldoAp)}</strong>
        </span>
        <Button variant="outline" size="sm" onClick={() => navigate(-1)}>Kembali</Button>
      </div>

      {/* ── Modal Voucher / Vouchers (jurnal buku_besar) ─────────────────────── */}
      <Modal
        open={acctOpen}
        onClose={() => setAcctOpen(false)}
        title={acctRingkas ? 'Vouchers' : 'Voucher'}
        subtitle={acctVoucher}
        width={acctRingkas ? 1140 : 940} centered bodyPadding={false}
        footer={<Button variant="ghost" onClick={() => setAcctOpen(false)}>Tutup</Button>}>
        <div className="px-5 pt-4 pb-3">
          <div className="flex items-center gap-2 mb-3 text-[13px]">
            <button
              type="button"
              onClick={() => setAcctRingkas(false)}
              className={cn('transition-colors', !acctRingkas ? 'text-brand-700 font-medium' : 'text-brand-500 hover:text-brand-700 hover:underline')}>
              View Accounting
            </button>
            <span className="text-gray-300 select-none">|</span>
            <button
              type="button"
              onClick={() => setAcctRingkas(true)}
              className={cn('transition-colors', acctRingkas ? 'text-brand-700 font-medium' : 'text-brand-500 hover:text-brand-700 hover:underline')}>
              Vouchers
            </button>
          </div>

          {acctLoading && <div className="text-center text-gray-400 text-[12px] py-6">Memuat...</div>}
          {!acctLoading && acctRows.length === 0 && (
            <div className="text-center text-gray-400 text-[12px] py-6">Belum ada jurnal untuk dokumen ini.</div>
          )}

          {!acctLoading && acctRows.length > 0 && acctRingkas && (
            <div className="space-y-4">
              {voucherGroups.map((g, gi) => (
                <div key={gi}>
                  <div className="text-[11px] font-semibold text-gray-500 mb-1">{g.jenis}</div>
                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-[12px] table-fixed">
                      <colgroup>
                        <col className="w-[120px]" /><col className="w-[200px]" /><col />
                        <col className="w-[64px]" /><col className="w-[150px]" /><col className="w-[130px]" />
                      </colgroup>
                      <thead className="bg-gray-50/70">
                        <tr className="text-left text-gray-500 text-[10px] uppercase tracking-wide">
                          <th className="px-3 py-2 font-semibold">Account</th>
                          <th className="px-3 py-2 font-semibold">Account name</th>
                          <th className="px-3 py-2 font-semibold">Description</th>
                          <th className="px-3 py-2 font-semibold">Currency</th>
                          <th className="px-3 py-2 font-semibold text-right">Amount in transa...</th>
                          <th className="px-3 py-2 font-semibold text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {g.rows.map((r, i) => (
                          <tr key={i}>
                            <td className="px-3 py-1.5 font-mono text-gray-700">{r.akun_kode}</td>
                            <td className="px-3 py-1.5 text-gray-800 truncate" title={r.akun_nama}>{r.akun_nama}</td>
                            <td className="px-3 py-1.5 text-gray-600 truncate" title={r.keterangan}>{r.keterangan}</td>
                            <td className="px-3 py-1.5 text-brand-600">IDR</td>
                            <td className="px-3 py-1.5 tabular-nums text-gray-800 text-right">{r.amountSigned.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                            <td className="px-3 py-1.5 tabular-nums text-gray-800 text-right">{r.amountSigned.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!acctLoading && acctRows.length > 0 && !acctRingkas && (
            <div className="border border-gray-200 rounded-lg overflow-hidden">
              <table className="w-full text-[12px] table-fixed">
                <colgroup><col /><col className="w-[130px]" /><col className="w-[150px]" /><col className="w-[150px]" /></colgroup>
                <thead className="bg-gray-50/70">
                  <tr className="text-left text-gray-500 text-[10px] uppercase tracking-wide">
                    <th className="px-3 py-2 font-semibold">Posting type</th>
                    <th className="px-3 py-2 font-semibold">Ledger account</th>
                    <th className="px-3 py-2 font-semibold text-right">Debit</th>
                    <th className="px-3 py-2 font-semibold text-right">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {acctRows.map((r, i) => {
                    const postingType = (r.buku_keterangan ?? '').split(' / ')[0] || r.akun_nama || '-'
                    const debit  = Number(r.buku_debet)
                    const kredit = Number(r.buku_kredit)
                    return (
                      <tr key={i}>
                        <td className="px-3 py-1.5 text-gray-800 truncate" title={postingType}>{postingType}</td>
                        <td className="px-3 py-1.5 font-mono text-gray-700">{r.buku_akun_kode}</td>
                        <td className="px-3 py-1.5 tabular-nums text-gray-800 text-right">{debit ? debit.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0.00'}</td>
                        <td className="px-3 py-1.5 tabular-nums text-gray-800 text-right">{kredit ? kredit.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0.00'}</td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot className="bg-gray-50/70 border-t border-gray-200">
                  <tr className="text-gray-700 font-semibold">
                    <td className="px-3 py-2" colSpan={2}>Total</td>
                    <td className="px-3 py-2 tabular-nums text-right">{acctRows.reduce((s, r) => s + Number(r.buku_debet), 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    <td className="px-3 py-2 tabular-nums text-right">{acctRows.reduce((s, r) => s + Number(r.buku_kredit), 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </Modal>

      {/* ── Modal View settlements (invoice/CN lawan yang saling men-settle) ── */}
      <Modal
        open={settleOpen}
        onClose={() => setSettleOpen(false)}
        title="Settlements"
        subtitle={settleVoucher}
        width={1080} centered bodyPadding={false}
        footer={<Button variant="ghost" onClick={() => setSettleOpen(false)}>Tutup</Button>}>
        <div className="px-5 pt-4 pb-3">
          {settleLoading && <div className="text-center text-gray-400 text-[12px] py-6">Memuat...</div>}
          {!settleLoading && settleRows.length === 0 && (
            <div className="text-center text-gray-400 text-[12px] py-6">Dokumen ini belum tersettle ke/dari dokumen lain.</div>
          )}
          {!settleLoading && settleRows.length > 0 && (
            <div className="border border-gray-200 rounded-lg overflow-hidden">
              <table className="w-full text-[12px] table-fixed">
                <colgroup>
                  <col className="w-[140px]" /><col className="w-[140px]" /><col className="w-[110px]" />
                  <col className="w-[140px]" /><col className="w-[140px]" /><col className="w-[130px]" /><col />
                </colgroup>
                <thead className="bg-gray-50/70">
                  <tr className="text-left text-gray-500 text-[10px] uppercase tracking-wide">
                    <th className="px-3 py-2 font-semibold">Voucher</th>
                    <th className="px-3 py-2 font-semibold">Transaction type</th>
                    <th className="px-3 py-2 font-semibold">Settlement date</th>
                    <th className="px-3 py-2 font-semibold text-right">Document amount</th>
                    <th className="px-3 py-2 font-semibold text-right">Amount settled</th>
                    <th className="px-3 py-2 font-semibold">Invoice</th>
                    <th className="px-3 py-2 font-semibold">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {/* Baris pertama = dokumen yg dipilih sendiri (acuan), spt grid View settlements AX. */}
                  {selectedRow && (
                    <tr className="bg-blue-50/40 font-medium">
                      <td className="px-3 py-1.5 font-mono text-gray-800 truncate">{selectedRow.voucher}</td>
                      <td className="px-3 py-1.5 text-gray-800">{selectedRow.doc_type}</td>
                      <td className="px-3 py-1.5 text-gray-600 whitespace-nowrap">{formatDate(selectedRow.doc_date)}</td>
                      <td className="px-3 py-1.5 tabular-nums text-gray-800 text-right">{fmtRp(selectedRow.amount)}</td>
                      <td className="px-3 py-1.5 tabular-nums text-gray-400 text-right">-</td>
                      <td className="px-3 py-1.5 font-mono text-gray-700 truncate">{selectedRow.vendor_ref || '-'}</td>
                      <td className="px-3 py-1.5 text-gray-600 truncate" title={selectedRow.keterangan}>{selectedRow.keterangan}</td>
                    </tr>
                  )}
                  {settleRows.map((r, i) => {
                    // Voucher lawan = invoice asal (kalau dokumen terpilih adalah CN)
                    // atau CN (kalau dokumen terpilih adalah invoice asal).
                    const counterVoucher = selectedRow?.doc_type === 'Credit Note' ? r.aps_invoice_ref : r.aps_source_ref
                    // Document amount: tanda mengikuti konvensi GL yg sama dgn tabel
                    // ledger utama (Invoice negatif, Credit Note positif) — backend
                    // menyimpan pinv_total selalu sbg magnitude, tanda ditentukan di
                    // sini dari doc_type dokumen LAWAN.
                    // Amount settled: SELALU positif — ini nilai retur/pengurang yg
                    // di-CN-kan (aps_amount sudah magnitude alami di DB), tidak ikut
                    // tanda dokumen manapun.
                    const counterDocType = r.counter_doc_type ?? r.aps_source_type
                    const counterAmount  = (counterDocType === 'Credit Note' ? 1 : -1) * r.counter_total
                    const settledAmount  = r.aps_amount
                    return (
                      <tr key={i}>
                        <td className="px-3 py-1.5 font-mono text-gray-700 truncate">{counterVoucher}</td>
                        <td className="px-3 py-1.5 text-gray-700">{counterDocType}</td>
                        <td className="px-3 py-1.5 text-gray-600 whitespace-nowrap">{formatDate(r.aps_tanggal)}</td>
                        <td className="px-3 py-1.5 tabular-nums text-gray-800 text-right">{fmtRp(counterAmount)}</td>
                        <td className="px-3 py-1.5 tabular-nums text-gray-800 text-right">{fmtRp(settledAmount)}</td>
                        <td className="px-3 py-1.5 font-mono text-gray-700 truncate">{r.counter_vendor_ref || '-'}</td>
                        <td className="px-3 py-1.5 text-gray-600 truncate" title={r.aps_keterangan ?? ''}>{r.aps_keterangan ?? '-'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>
    </div>
  )
}
