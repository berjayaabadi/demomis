import { useEffect, useState, useCallback, useMemo } from 'react'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { API, apiFetch } from '@/lib/api'
import { formatDate } from '@/lib/date'
import { Loader2, Search, X } from 'lucide-react'

// ─── VendorTransactionsModal ────────────────────────────────────────────────
// Ledger transaksi per vendor: Voucher / Date / Invoice / Description / Amount.
//
// - Voucher     = nomor voucher yang tergenerate otomatis (pinv_no) — sequence
//                 per cabang, jadi BISA sama nomornya lintas cabang berbeda.
// - Date        = tanggal invoice (pinv_tanggal).
// - Invoice     = No. Invoice vendor yang diinput manual saat generate invoice
//                 (pinv_vendor_ref).
// - Description = ringkas satu baris (no-wrap), memuat No. PO terkait.
// - Amount      = nilai transaksi.
//
// Sumber data saat ini: HANYA Purchase Invoice (Posted) — sistem belum punya
// mekanisme pembayaran/settlement vendor, jadi belum ada baris Payment/Credit
// Note/Bank Payment Journal di sini. Begitu itu dibangun, baris baru tinggal
// ditambahkan dengan doc_type berbeda tanpa mengubah kolom.
//
// Amount mengikuti konvensi GL D365: akun Payable bersaldo normal di sisi
// Kredit, jadi Invoice (menaikkan hutang) ditampilkan NEGATIF — sama seperti
// Vendor Aging Report. Pembayaran/CN (mengurangi hutang) nanti positif.

interface LedgerRow {
  voucher:     string
  doc_type:    string   // 'Invoice'
  doc_date:    string
  order_no:    string | null
  vendor_ref:  string | null
  keterangan:  string
  amount:      number   // negatif = menaikkan hutang (Invoice), pola GL Kredit
}

interface TrxResponse {
  success:   boolean
  message?:  string
  saldo_ap?: number
  results?:  LedgerRow[]
}

interface Props {
  open: boolean
  onClose: () => void
  supplierId: string
  supplierNama: string
  supplierKode?: string
  cabang?: string
}

const fmtRp = (n: number) =>
  new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)

export default function VendorTransactionsModal({ open, onClose, supplierId, supplierNama, supplierKode, cabang }: Props) {
  const [rows, setRows]         = useState<LedgerRow[]>([])
  const [saldoAp, setSaldoAp]   = useState(0)
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState<string | null>(null)
  const [search, setSearch]     = useState('')

  const load = useCallback(() => {
    if (!supplierId) return
    let aborted = false
    setLoading(true); setError(null)
    const qs = new URLSearchParams({ supplier: supplierId, ...(cabang ? { cabang } : {}) })
    apiFetch<TrxResponse>(`${API.purchaseInvoiceVendorTransactions}?${qs.toString()}`)
      .then((res) => {
        if (aborted) return
        if (res.success) { setRows(res.results ?? []); setSaldoAp(res.saldo_ap ?? 0) }
        else setError(res.message ?? 'Gagal memuat transaksi')
      })
      .catch((e: unknown) => { if (!aborted) setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server') })
      .finally(() => { if (!aborted) setLoading(false) })
    return () => { aborted = true }
  }, [supplierId, cabang])

  useEffect(() => {
    if (!open) return
    let cleanup: (() => void) | undefined
    queueMicrotask(() => {
      setSearch('')
      cleanup = load()
    })
    return () => cleanup?.()
  }, [open, load])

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

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Vendor Transactions"
      subtitle={supplierKode ? `${supplierKode} — ${supplierNama}` : supplierNama}
      width={980}
      centered
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-[12px] text-gray-500">
            Saldo Hutang: <strong className={saldoAp < 0 ? 'text-red-600' : 'text-gray-700'}>Rp {fmtRp(saldoAp)}</strong>
          </span>
          <Button variant="outline" onClick={onClose}>Tutup</Button>
        </div>
      }
    >
      <div className="flex flex-col overflow-hidden px-4 py-1" style={{ maxHeight: '60vh' }}>
        {/* Search bar */}
        <div className="mb-3 relative">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari voucher / PO / invoice vendor / deskripsi..."
            className="h-[2.1rem] w-full pl-9 pr-8 text-[13px] border border-gray-300 rounded-md outline-none focus:border-brand-400"
          />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
              <X size={14} />
            </button>
          )}
        </div>

        {/* Tabel ledger — table-fixed supaya Description bisa di-clip (ellipsis)
            tanpa wrap ke bawah, alih-alih ikut melebar mengikuti isi terpanjang. */}
        <div className="flex-1 overflow-auto border border-gray-200 rounded-md">
          <table className="w-full text-[13px] border-collapse" style={{ tableLayout: 'fixed' }}>
            <thead className="sticky top-0 bg-gray-50 z-10">
              <tr className="border-b border-gray-200 text-left">
                <th className="px-3 py-2 font-medium text-gray-600 w-[160px]">Voucher</th>
                <th className="px-3 py-2 font-medium text-gray-600 w-[100px]">Date</th>
                <th className="px-3 py-2 font-medium text-gray-600 w-[150px]">Invoice</th>
                <th className="px-3 py-2 font-medium text-gray-600">Description</th>
                <th className="px-3 py-2 font-medium text-gray-600 w-[150px] text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr><td colSpan={5} className="py-8 text-center text-gray-400"><Loader2 className="w-5 h-5 animate-spin inline mr-2" />Memuat...</td></tr>
              )}
              {error && !loading && (
                <tr><td colSpan={5} className="py-8 text-center text-red-500">{error}</td></tr>
              )}
              {!loading && !error && filteredRows.length === 0 && (
                <tr><td colSpan={5} className="py-8 text-center text-gray-400">{rows.length === 0 ? 'Belum ada transaksi.' : 'Tidak ada hasil untuk pencarian ini.'}</td></tr>
              )}
              {!loading && !error && filteredRows.map((r, i) => (
                <tr key={`${r.voucher}-${i}`} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50/50">
                  <td className="px-3 py-1.5 font-mono text-[12px] text-gray-700 whitespace-nowrap">{r.voucher}</td>
                  <td className="px-3 py-1.5 text-gray-600 whitespace-nowrap">{formatDate(r.doc_date)}</td>
                  <td className="px-3 py-1.5 font-mono text-[12px] text-gray-700 whitespace-nowrap">{r.vendor_ref || '-'}</td>
                  <td className="px-3 py-1.5 text-gray-700 whitespace-nowrap overflow-hidden text-ellipsis max-w-0" title={r.keterangan}>
                    {r.keterangan}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-gray-800 whitespace-nowrap">{fmtRp(r.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  )
}
