import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Loader2, RefreshCw, Search, X } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'
import { cn } from '@/lib/utils'
import { PageHeader } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'

// ─── CustomerTransactionsPage ───────────────────────────────────────────────
// Ledger transaksi per customer: Voucher / Type / Date / Description / Amount / Balance.
// Dibuka dari CustomersPage (menu konteks "Transactions") via query string
// ?cust_no=ID&acc=...&nama=... — meniru pola VendorTransactionsPage: pilih
// SATU baris (radio-select) lalu toolbar "View settlements" -> modal detail,
// bukan expand inline di baris grid.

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
  source_ref: string        // PV deposit / PV Customer Account (sumber dana)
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

interface AccountingRow {
  buku_akun_kode:  string
  akun_nama:       string | null
  buku_keterangan: string | null
  buku_debet:      string | number
  buku_kredit:     string | number
  buku_jenis:      string
}

const fmtRp = (n: number) =>
  new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)

export default function CustomerTransactionsPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const custNo   = searchParams.get('cust_no') ?? ''
  const custAcc  = searchParams.get('acc') ?? ''
  const custNama = searchParams.get('nama') ?? ''
  const cabangkode = searchParams.get('cabang') ?? ''

  const [rows, setRows] = useState<LedgerRow[]>([])
  const [settlements, setSettlements] = useState<SettlementRow[]>([])
  const [saldoAr, setSaldoAr] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch] = useState('')

  // Grid diurutkan tanggal ASC (lama→baru, spt AX — dibutuhkan utk running
  // balance yg benar), jadi transaksi TERBARU selalu ada di baris paling
  // bawah. Auto-scroll ke bawah begitu data selesai dimuat, supaya user
  // langsung lihat aktivitas terbaru tanpa scroll manual tiap buka halaman.
  const tableScrollRef = useRef<HTMLDivElement>(null)

  // Select maksimal SATU baris (radio-style), spt grid Vendor transactions AX.
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const rowKeyOf = (r: LedgerRow) => `${r.doc_type}:${r.doc_no}`
  const selectedRow = rows.find((r) => rowKeyOf(r) === selectedId) ?? null

  // ── Modal View settlements ──
  const [settleOpen, setSettleOpen] = useState(false)

  // ── Modal Voucher / Vouchers (jurnal buku_besar) ──
  const [acctOpen, setAcctOpen]       = useState(false)
  const [acctRows, setAcctRows]       = useState<AccountingRow[]>([])
  const [acctVoucher, setAcctVoucher] = useState('')
  const [acctLoading, setAcctLoading] = useState(false)
  const [acctRingkas, setAcctRingkas] = useState(false)

  const load = useCallback(() => {
    if (!custNo) return
    let aborted = false
    setLoading(true); setError(null)
    const body: Record<string, string> = { cust_no: custNo }
    if (cabangkode) body.cabangkode = cabangkode
    apiFetch<TrxResponse>(API.customerTransactions, { method: 'POST', body: toFormBody(body) })
      .then((res) => {
        if (aborted) return
        if (res.success) { setRows(res.results ?? []); setSettlements(res.settlements ?? []); setSaldoAr(res.saldo_ar ?? 0) }
        else setError(res.msg ?? 'Gagal memuat transaksi')
      })
      .catch((e: unknown) => { if (!aborted) setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server') })
      .finally(() => { if (!aborted) setLoading(false) })
    return () => { aborted = true }
  }, [custNo, cabangkode])

  useEffect(() => { const cleanup = load(); return cleanup }, [load])

  // Reload manual: ambil ulang data dari server, TANPA memindahkan posisi
  // scroll (user tetap di baris yg sedang dilihat). Seleksi baris dikosongkan
  // — doc_no yg tadi dipilih belum tentu masih ada (mis. transaksi diretur di
  // device lain), dan membiarkan selectedId menunjuk baris yg hilang membuat
  // tombol Voucher/View settlements aktif tanpa baris acuan.
  //
  // scrollTop disimpan DULU sebelum load(): walau baris lama sengaja tetap
  // dirender selama reload (isReloading, lihat <tbody>), tinggi tabel bisa
  // sedikit berubah begitu data baru masuk — restore eksplisit di effect
  // bawah menjaga posisi user tetap sama persis.
  const isReloadingRef  = useRef(false)
  const savedScrollRef  = useRef(0)
  // Versi state-nya (ref tidak memicu render) — dipakai <tbody> utk memutuskan
  // menampilkan baris lama vs placeholder "Memuat...".
  const [isReloading, setIsReloading] = useState(false)
  function handleReload() {
    if (loading) return
    savedScrollRef.current = tableScrollRef.current?.scrollTop ?? 0
    isReloadingRef.current = true
    setIsReloading(true)
    setSelectedId(null)
    load()
  }

  // Kembalikan posisi scroll setelah data reload selesai dirender.
  useEffect(() => {
    if (loading || !isReloadingRef.current) return
    isReloadingRef.current = false
    const el = tableScrollRef.current
    const top = savedScrollRef.current
    const raf = requestAnimationFrame(() => {
      // Clamp: kalau data menyusut (mis. ada yg diretur) scrollHeight bisa
      // lebih kecil dari posisi tersimpan — jangan sampai melebihi batas.
      if (el) el.scrollTop = Math.min(top, el.scrollHeight)
      setIsReloading(false)
    })
    return () => cancelAnimationFrame(raf)
  }, [loading, rows])

  // Auto-scroll ke baris terbaru HANYA sekali, saat data pertama kali tampil
  // di halaman ini. Reload manual sengaja TIDAK memicunya lagi: setRows()
  // selalu menghasilkan array baru (walau isinya sama persis), jadi tanpa
  // penanda ini effect akan jalan tiap reload & melempar user ke bawah
  // padahal ia mungkin sedang membaca baris di tengah tabel.
  const didAutoScrollRef = useRef(false)
  useEffect(() => {
    if (loading || rows.length === 0 || didAutoScrollRef.current) return
    const el = tableScrollRef.current
    if (!el) return
    didAutoScrollRef.current = true
    // requestAnimationFrame: tunggu baris tabel selesai dirender & tinggi
    // kontainer final, kalau tidak scrollHeight masih nilai lama dan scroll
    // berhenti sebelum baris terakhir.
    const raf = requestAnimationFrame(() => {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    })
    return () => cancelAnimationFrame(raf)
  }, [loading, rows])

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

  // Settlement yang tertaut ke baris terpilih — HANYA relevan utk baris
  // Deposit (PV Deposit Paket/GV, sumber dana bersaldo): "View settlements"
  // di situ menunjukkan PV Payment/redeem mana yg memakai deposit ini &
  // mengurangi saldonya (via source_ref). Baris Payment (Cash/Card/Transfer/
  // GV-tender/Pengambilan Paket) TIDAK py detail settlement tersendiri —
  // ia sendiri SUDAH mewakili 1 peristiwa pelunasan penuh (badge "Settled"
  // di baris ledger sudah cukup menandainya), tidak perlu expand ke PV
  // Deposit lawannya lagi (itu domain baris Deposit-nya sendiri).
  const selectedSettlements: SettlementRow[] = selectedRow?.is_deposit
    ? settlements.filter(s => s.source_ref === selectedRow.doc_no)
    : []

  const canViewSettlements = !!selectedRow && selectedSettlements.length > 0

  async function openAccounting(ringkas: boolean) {
    if (!selectedRow) return
    setAcctRingkas(ringkas)
    setAcctOpen(true)
    setAcctRows([])
    setAcctVoucher(selectedRow.doc_no)
    setAcctLoading(true)
    try {
      // buku_ref BERBEDA-BEDA tergantung tipe baris (lihat Pos.php) — pos_ref
      // (fallback ke posNo transaksi) HANYA dikirim utk SI & Deposit, supaya
      // "Voucher" baris Payment tetap sempit (cuma Dr/Cr akun pembayaran
      // miliknya sendiri), tidak ikut menyeret revenue/diskon/AR/PPN baris
      // LAIN dalam transaksi yg sama (semuanya berbagi posNo yg sama):
      //  - SI (Sales order):  revenue/AR/PPN di-tag buku_ref = posNo
      //    transaksi, BUKAN si_nobukti — Pos.php:2060-2079.
      //  - Deposit (Paket/GV): liability + PPN di-tag buku_ref = posNo
      //    transaksi JUGA (bukan pv_no PV deposit-nya) — Pos.php:4224-4232.
      //  - Payment (Cash/Card/Transfer/dll — pembayaran normal): jurnal
      //    Dr/Cr akun pembayaran SUDAH di-tag buku_ref = pv_no (doc_no)
      //    LANGSUNG — Pos.php:2426/2428. Tidak butuh fallback pos_ref sama
      //    sekali; sengaja TIDAK dikirim di sini.
      //  - Payment "Customer Account" (Ambil Paket): PV dicatat TAPI
      //    jurnalnya sengaja dilewati (relief AR sudah lewat PV Pengambilan
      //    Paket terpisah) — Pos.php:2416 `if (!$isCustAcc)`. Voucher utk
      //    baris ini SELALU kosong, ini bukan bug.
      const posRef = (selectedRow.is_deposit || selectedRow.is_invoice)
        ? (selectedRow.pos_ref || selectedRow.pos_no)
        : undefined
      const q = new URLSearchParams({ voucher: selectedRow.doc_no })
      if (posRef) q.set('pos_ref', posRef)
      // Baris Deposit bisa dibentuk dari >1 PV (split payment) yg sudah
      // digabung jadi 1 baris ledger (lihat Customer.php transactions()) —
      // beri tahu backend supaya SEMUA PV milik SO ini ikut ditarik jurnalnya,
      // bukan cuma satu (doc_no). Tidak berlaku utk SI: baris Payment SI
      // sengaja tetap sempit (lihat catatan di atas).
      if (selectedRow.is_deposit) q.set('expand_pv', '1')
      const res = await apiFetch<{ success: boolean; voucher: string; rows: AccountingRow[] }>(
        `${API.customerVoucher}?${q.toString()}`, { cache: 'no-store' }
      )
      if (res.success) { setAcctRows(res.rows ?? []); setAcctVoucher(res.voucher ?? selectedRow.doc_no) }
    } catch { /* ignore */ }
    finally { setAcctLoading(false) }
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
        breadcrumbs={[{ label: 'Master Data', href: '#' }, { label: 'Customers', href: '#' }, { label: 'Customer Transactions' }]}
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
            <span>Customer Transactions</span>
          </span>
        }
        right={
          <span className="text-[13px] text-gray-500">
            {custAcc ? `${custAcc} — ${custNama}` : custNama}
          </span>
        }
      />

      {/* Toolbar: Voucher / View settlements sejajar search — meniru VendorTransactionsPage. */}
      <div className="flex items-center gap-3 mb-3 flex-shrink-0 flex-wrap">
        <button
          type="button" disabled={!selectedRow}
          onClick={() => openAccounting(true)}
          className={cn('text-[13px] transition-colors',
            selectedRow ? 'text-brand-600 hover:text-brand-700' : 'text-gray-300 cursor-not-allowed')}>
          Voucher
        </button>
        <span className="text-gray-300 select-none">|</span>
        <button
          type="button" disabled={!canViewSettlements}
          onClick={() => setSettleOpen(true)}
          className={cn('text-[13px] transition-colors',
            canViewSettlements ? 'text-brand-600 hover:text-brand-700' : 'text-gray-300 cursor-not-allowed')}>
          View settlements
        </button>
        <span className="text-gray-300 select-none">|</span>
        <button
          type="button" disabled={loading}
          onClick={handleReload}
          title="Muat ulang data transaksi"
          className={cn('text-[13px] transition-colors inline-flex items-center gap-1.5',
            loading ? 'text-gray-300 cursor-not-allowed' : 'text-brand-600 hover:text-brand-700')}>
          <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} strokeWidth={2.5} />
          Reload
        </button>
        {!selectedRow && (
          <span className="text-[11px] text-gray-400">Centang satu baris untuk mengaktifkan aksi.</span>
        )}
        {selectedRow && !canViewSettlements && (
          <span className="text-[11px] text-gray-400">Baris ini belum tersettle ke/dari dokumen lain.</span>
        )}

        <div className="flex-1" />

        <div className="relative w-full sm:w-[320px]">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari voucher / tipe / deskripsi..."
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
      <div ref={tableScrollRef} className="flex-1 min-h-0 overflow-auto border border-gray-200 rounded-lg">
        <table className="w-full text-[13px] border-collapse" style={{ tableLayout: 'fixed' }}>
          <thead className="sticky top-0 bg-gray-50 z-10">
            <tr className="border-b border-gray-200 text-left">
              <th className="px-3 py-2 font-medium text-gray-600 w-[36px]" />
              <th className="px-3 py-2 font-medium text-gray-600 w-[170px]">Voucher</th>
              <th className="px-3 py-2 font-medium text-gray-600 w-[190px]">Type</th>
              <th className="px-3 py-2 font-medium text-gray-600 w-[100px]">Date</th>
              <th className="px-3 py-2 font-medium text-gray-600">Description</th>
              <th className="px-3 py-2 font-medium text-gray-600 w-[150px] text-right">Amount</th>
              <th className="px-3 py-2 font-medium text-gray-600 w-[150px] text-right">Balance</th>
            </tr>
          </thead>
          <tbody>
            {/* Saat RELOAD manual, baris lama sengaja TIDAK diganti placeholder
                "Memuat..." — mengosongkan tbody membuat tinggi konten anjlok &
                browser otomatis me-reset scrollTop ke 0, sehingga user terlempar
                ke atas. Indikator loading-nya cukup di ikon tombol Reload yg
                berputar. Placeholder hanya dipakai saat muat AWAL (tabel memang
                masih kosong, tidak ada posisi scroll yg perlu dijaga). */}
            {loading && !isReloading && (
              <tr><td colSpan={7} className="py-8 text-center text-gray-400"><Loader2 className="w-5 h-5 animate-spin inline mr-2" />Memuat...</td></tr>
            )}
            {error && !loading && (
              <tr><td colSpan={7} className="py-8 text-center text-red-500">{error}</td></tr>
            )}
            {!loading && !error && filteredRows.length === 0 && (
              <tr><td colSpan={7} className="py-8 text-center text-gray-400">{rows.length === 0 ? 'Belum ada transaksi.' : 'Tidak ada hasil untuk pencarian ini.'}</td></tr>
            )}
            {(!loading || isReloading) && !error && filteredRows.map((r, i) => {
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
                  <td className="px-3 py-1.5 tabular-nums text-[12px] text-gray-700 whitespace-nowrap">{r.doc_no}</td>
                  <td className="px-3 py-1.5">
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap',
                        r.doc_type === 'Sales order' ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700')}>
                        {r.sub_type || r.doc_type}
                      </span>
                      {r.is_settled_payment && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-50 text-amber-700 whitespace-nowrap">Settled</span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-1.5 text-gray-600 whitespace-nowrap">{formatDate(r.doc_date)}</td>
                  <td className="px-3 py-1.5 text-gray-700 whitespace-nowrap overflow-hidden text-ellipsis max-w-0" title={r.keterangan}>
                    {r.keterangan}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-gray-800 whitespace-nowrap">
                    {r.amount === 0 ? <span className="text-gray-300">—</span> : fmtRp(r.amount)}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums font-medium text-gray-800 whitespace-nowrap">
                    {r.is_deposit ? fmtRp(r.balance) : <span className="text-gray-300">—</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Footer: Saldo Piutang + Kembali */}
      <div className="flex items-center justify-between gap-4 px-1 py-2.5 flex-shrink-0">
        <span className="text-[12px] text-gray-500">
          Saldo Piutang: <strong className={saldoAr > 0 ? 'text-red-600' : 'text-gray-700'}>Rp {fmtRp(saldoAr)}</strong>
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
                            <td className="px-3 py-1.5 tabular-nums text-gray-700">{r.akun_kode}</td>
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
                    // Posting type = nama COA (bukan keterangan jurnal), spy kolom ini
                    // konsisten dgn Ledger account di sebelahnya.
                    const postingType = r.akun_nama || (r.buku_keterangan ?? '').split(' / ')[0] || '-'
                    const debit  = Number(r.buku_debet)
                    const kredit = Number(r.buku_kredit)
                    return (
                      <tr key={i}>
                        <td className="px-3 py-1.5 text-gray-800 truncate" title={postingType}>{postingType}</td>
                        <td className="px-3 py-1.5 tabular-nums text-gray-700">{r.buku_akun_kode}</td>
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

      {/* ── Modal View settlements — PV Payment yang memakai Deposit terpilih ── */}
      <Modal
        open={settleOpen}
        onClose={() => setSettleOpen(false)}
        title="Settlements"
        subtitle={selectedRow?.doc_no}
        width={1080} centered bodyPadding={false}
        footer={<Button variant="ghost" onClick={() => setSettleOpen(false)}>Tutup</Button>}>
        <div className="px-5 pt-4 pb-3">
          {selectedSettlements.length === 0 && (
            <div className="text-center text-gray-400 text-[12px] py-6">Dokumen ini belum tersettle ke/dari dokumen lain.</div>
          )}
          {selectedSettlements.length > 0 && (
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
                      <td className="px-3 py-1.5 tabular-nums text-gray-800 truncate">{selectedRow.doc_no}</td>
                      <td className="px-3 py-1.5 text-gray-800">{selectedRow.sub_type || selectedRow.doc_type}</td>
                      <td className="px-3 py-1.5 text-gray-600 whitespace-nowrap">{formatDate(selectedRow.doc_date)}</td>
                      <td className="px-3 py-1.5 tabular-nums text-gray-800 text-right">{fmtRp(selectedRow.amount)}</td>
                      <td className="px-3 py-1.5 tabular-nums text-gray-400 text-right">-</td>
                      <td className="px-3 py-1.5 tabular-nums text-gray-700 truncate">-</td>
                      <td className="px-3 py-1.5 text-gray-600 truncate" title={selectedRow.keterangan}>{selectedRow.keterangan}</td>
                    </tr>
                  )}
                  {/* selectedSettlements HANYA terisi utk baris Deposit (lihat
                      selectedSettlements di atas) — Voucher = used_by_ref
                      (PV Payment/redeem yg memakai deposit ini). Kolom Invoice
                      tetap menunjukkan SI yg tersettle (info kontekstual),
                      tapi TIDAK jadi baris tersendiri — modal ini murni
                      melacak dokumen PV↔PV, bukan PV↔SI. */}
                  {selectedSettlements.map((s, i) => (
                    <tr key={i}>
                      <td className="px-3 py-1.5 tabular-nums text-gray-700 truncate">{s.used_by_ref}</td>
                      <td className="px-3 py-1.5 text-gray-700">Payment</td>
                      <td className="px-3 py-1.5 text-gray-600 whitespace-nowrap">{formatDate(s.tanggal)}</td>
                      <td className="px-3 py-1.5 tabular-nums text-gray-800 text-right">{fmtRp(s.amount)}</td>
                      <td className="px-3 py-1.5 tabular-nums text-gray-800 text-right">{fmtRp(s.amount)}</td>
                      <td className="px-3 py-1.5 tabular-nums text-gray-700 truncate">{s.si_no || s.invoice_ref}</td>
                      <td className="px-3 py-1.5 text-gray-600 truncate">Tersettle ke {s.si_no || s.invoice_ref}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>
    </div>
  )
}
