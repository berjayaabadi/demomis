import { useEffect, useState, useCallback, useMemo, Fragment } from 'react'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'
import { cn } from '@/lib/utils'
import { X, Loader2, Search } from 'lucide-react'

interface LedgerRow {
  doc_no: string
  doc_type: string          // 'Sales order' | 'Deposit' | 'Payment'
  sub_type: string
  doc_date: string
  cabang: string
  cust_nama: string
  cust_acc: string
  keterangan: string
  pos_ref?: string          // referensi SO (utk baris SI)
  amount: number            // + = invoice (Dr AR), − = deposit
  open_amount: number       // sisa (piutang SI / saldo deposit)
  is_deposit: boolean
  is_invoice: boolean
  source_akun?: string
  pos_no?: string
  balance: number           // #3: hanya baris deposit → sisa saldo deposit; lain 0
  invoice_ref?: string | null        // referensi SO (internal) SI yang dilunasi (baris Payment Customer Account)
  settled_si_no?: string | null      // nomor dokumen SI (SI-YY-xxx) yang dilunasi — ditampilkan ke user
  is_settled_payment?: boolean       // true bila baris Payment ini sudah tertaut ke SI
}

interface SettlementRow {
  ars_no: string
  source_ref: string        // PV deposit / sumber dana
  used_by_ref: string       // PV yang benar-benar memakai dana ini (redeem/relief)
  invoice_ref: string       // SI yang dilunasi (si_invoice, referensi SO internal)
  si_no: string | null      // nomor dokumen SI asli (SI-YY-xxx) — ditampilkan ke user
  amount: number
  tanggal: string
}

interface TrxResponse {
  success: boolean
  saldo_ar?: number
  results?: LedgerRow[]
  settlements?: SettlementRow[]
  msg?: string
}

interface Props {
  open: boolean
  onClose: () => void
  custNo: string
  custNama: string
  custAcc?: string
  cabangkode?: string
}

const fmtRp = (n: number) =>
  new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)

export default function CustomerTransactionsModal({ open, onClose, custNo, custNama, cabangkode }: Props) {
  const [rows, setRows] = useState<LedgerRow[]>([])
  const [settlements, setSettlements] = useState<SettlementRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Pencarian
  const [search, setSearch] = useState('')

  // Baris deposit yang di-EXPAND → lihat SI mana yg tersettle ke deposit ini (#7)
  const [expandedPv, setExpandedPv] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!custNo) return
    let aborted = false
    setLoading(true); setError(null)
    const body: Record<string, string> = { cust_no: custNo }
    if (cabangkode) body.cabangkode = cabangkode
    apiFetch<TrxResponse>(API.customerTransactions, { method: 'POST', body: toFormBody(body) })
      .then((res) => {
        if (aborted) return
        if (res.success) { setRows(res.results ?? []); setSettlements(res.settlements ?? []) }
        else setError(res.msg ?? 'Gagal memuat transaksi')
      })
      .catch((e: unknown) => { if (!aborted) setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server') })
      .finally(() => { if (!aborted) setLoading(false) })
    return () => { aborted = true }
  }, [custNo, cabangkode])

  useEffect(() => {
    if (!open) return
    // Reset UI + muat data saat modal dibuka. queueMicrotask menunda setState
    // agar tidak sinkron di body effect (menghindari cascading render).
    let cleanup: (() => void) | undefined
    queueMicrotask(() => {
      setSearch(''); setExpandedPv(null)
      cleanup = load()
    })
    return () => cleanup?.()
  }, [open, load])

  // Baris yang ditampilkan (setelah filter pencarian).
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return rows
    return rows.filter(r =>
      r.doc_no.toLowerCase().includes(q)
      || (r.pos_ref || '').toLowerCase().includes(q)
      || (r.sub_type || '').toLowerCase().includes(q)
      || (r.doc_type || '').toLowerCase().includes(q)
      || (r.keterangan || '').toLowerCase().includes(q)
    )
  }, [rows, search])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Customer Transactions"
      subtitle={`${custNo} — ${custNama}`}
      width="94vw"
      maxHeight="94vh"
      zoom={0.9}
      footer={
        <Button variant="outline" onClick={onClose}>Tutup</Button>
      }
    >
      <div className="flex flex-col overflow-hidden px-4 py-1" style={{ maxHeight: '80vh' }}>
        {/* Search bar */}
        <div className="mb-3 relative">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Cari voucher / tipe / deskripsi..."
            className="h-[2.1rem] w-full pl-9 pr-8 text-[13px] border border-gray-300 rounded-md outline-none focus:border-brand-400"
          />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
              <X size={14} />
            </button>
          )}
        </div>

        {/* Tabel ledger */}
        <div className="flex-1 overflow-auto border border-gray-200 rounded-md">
          <table className="w-full text-[13px] border-collapse">
            <thead className="sticky top-0 bg-gray-50 z-10">
              <tr className="border-b border-gray-200 text-left">
                <th className="px-3 py-2 font-medium text-gray-600 w-[40px] text-center"></th>
                <th className="px-3 py-2 font-medium text-gray-600 w-[170px]">Voucher</th>
                <th className="px-3 py-2 font-medium text-gray-600 w-[120px]">Type</th>
                <th className="px-3 py-2 font-medium text-gray-600 w-[100px]">Date</th>
                <th className="px-3 py-2 font-medium text-gray-600">Description</th>
                <th className="px-3 py-2 font-medium text-gray-600 w-[150px] text-right">Amount</th>
                <th className="px-3 py-2 font-medium text-gray-600 w-[150px] text-right">Balance</th>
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
                // #7 — Settlement yang tertaut ke baris ini (bila di-expand) —
                // HANYA relevan utk baris Deposit (PV Deposit Paket/GV, sumber
                // dana bersaldo): via source_ref, menunjukkan PV Payment/redeem
                // mana yg memakai deposit ini & mengurangi saldonya. Baris
                // Payment (Cash/Card/Transfer/GV-tender/Pengambilan Paket)
                // TIDAK py detail settlement tersendiri — badge "Settled" pada
                // baris itu sendiri sudah cukup menandainya (1 baris = 1
                // peristiwa pelunasan penuh, tidak perlu expand ke PV Deposit
                // lawannya lagi, itu domain baris Deposit-nya sendiri).
                const isExpanded = expandedPv === r.doc_no
                const settledToPv = r.is_deposit ? settlements.filter(s => s.source_ref === r.doc_no) : []
                const canExpand = settledToPv.length > 0
                return (
                  <Fragment key={`${r.doc_no}-${i}`}>
                  <tr
                    className={cn('border-b border-gray-100 last:border-b-0 hover:bg-gray-50/50', canExpand && 'cursor-pointer')}
                    onClick={canExpand ? () => setExpandedPv(p => p === r.doc_no ? null : r.doc_no) : undefined}>
                    <td className="px-3 py-1.5 text-center text-gray-400">
                      {canExpand ? (isExpanded ? '▾' : '▸') : ''}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[12px] text-gray-700">
                      {r.doc_no}
                      {r.is_deposit && settledToPv.length > 0 && (
                        <span className="ml-1 text-[10px] text-gray-400">{settledToPv.length} Payment</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap',
                        r.doc_type === 'Sales order' ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700')}>
                        {r.sub_type || r.doc_type}
                      </span>
                      {r.is_settled_payment && (
                        <span className="ml-1 px-1.5 py-0.5 rounded text-[10px] bg-amber-50 text-amber-700">Settled</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-gray-600 whitespace-nowrap">{formatDate(r.doc_date)}</td>
                    <td className="px-3 py-1.5 text-gray-700">{r.keterangan}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-gray-800">
                      {r.amount === 0 ? <span className="text-gray-300">—</span> : fmtRp(r.amount)}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums font-medium text-gray-800">
                      {r.is_deposit ? fmtRp(r.balance) : <span className="text-gray-300">—</span>}
                    </td>
                  </tr>
                  {/* #7 — Baris detail settlement (hanya utk Deposit): PV
                      Payment/redeem yg memakai deposit ini (used_by_ref), SI
                      yg dilunasinya tampil sbg info kontekstual (bukan baris
                      tersendiri — modal ini murni melacak dokumen PV↔PV). */}
                  {isExpanded && settledToPv.map((s, si) => (
                    <tr key={`${r.doc_no}-set-${si}`} className="bg-gray-50/70 border-b border-gray-100">
                      <td></td>
                      <td className="px-3 py-1 pl-6 font-mono text-[11px] text-gray-500">↳ {s.used_by_ref}</td>
                      <td className="px-3 py-1"><span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-50 text-amber-700">Settled</span></td>
                      <td className="px-3 py-1 text-gray-400 text-[11px] whitespace-nowrap">{formatDate(s.tanggal)}</td>
                      <td className="px-3 py-1 text-gray-500 text-[11px]">Tersettle ke {s.si_no || s.invoice_ref}</td>
                      <td className="px-3 py-1 text-right tabular-nums text-[11px] text-gray-500">{fmtRp(s.amount)}</td>
                      <td></td>
                    </tr>
                  ))}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  )
}
