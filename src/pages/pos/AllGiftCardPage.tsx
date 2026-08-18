import { useState, useEffect, useCallback, useRef } from 'react'
import { RefreshCw, Search, Scale } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { SmallSelect } from '@/components/ui/small-select'
import Modal from '@/components/ui/modal'

interface GiftCardRow {
  gift_voucher_no: string
  gift_voucher_cust: string | null
  gift_voucher_custacc: string | null
  atas_nama: string | null
  gift_cabang_terbit: string | null
  gift_voucher_nilai: string | number
  gift_voucher_sisa: string | number
  tanggal_terbit: string | null
  /** Masa berlaku; null = tidak pernah kedaluwarsa (GV lama / setting nonaktif). */
  tanggal_expired: string | null
  tanggal_update: string | null
  creator: string | null
  keterangan: string | null
  status_agregat: 'Open' | 'Tertutup' | 'Canceled'
}

interface ApiResponse { success: boolean; total: number; results: GiftCardRow[] }

/** Hasil rekonsiliasi saldo GV (sub-ledger) vs Buku Besar. */
interface ReconcileResponse {
  success: boolean
  akun: string
  saldo_gv: number
  saldo_gl: number
  selisih: number
  balance: boolean
  jml_gv: number
  rincian: { gift_voucher_no: string; cabang: string | null; nilai: string | number; sisa: string | number; gl_terkait: string | number }[]
}

interface AkunOption { value: string; label: string; akun_kode: string }

// Backend kini mengirim jenis asli + penanda batal ("Issue (Batal)" /
// "TopUp (Batal)") supaya informasi Issue-vs-TopUp tidak hilang saat baris
// dibatalkan — dulu keduanya jadi 'Canceled' begitu saja. 'Canceled' tetap
// diterima utk kompatibilitas data/respons lama.
type GvOperation = 'Issue' | 'TopUp' | 'Redeem' | 'Refund' | 'Canceled' | 'Issue (Batal)' | 'TopUp (Batal)'
interface HistoryRow {
  tanggal: string | null
  created_at: string | null
  cabang: string | null
  operation: GvOperation
  nominal: number | string
  keterangan: string | null
}
interface HistoryResponse { success: boolean; message?: string; total: number; results: HistoryRow[] }

const OPERATION_BADGE: Record<GvOperation, string> = {
  Issue:            'bg-blue-100 text-blue-700',
  TopUp:            'bg-emerald-100 text-emerald-700',
  Redeem:           'bg-amber-100 text-amber-700',
  Refund:           'bg-orange-100 text-orange-700',
  Canceled:         'bg-red-100 text-red-600',
  'Issue (Batal)':  'bg-red-100 text-red-600',
  'TopUp (Batal)':  'bg-red-100 text-red-600',
}

const STATUS_OPTS = [
  { value: '', label: 'Semua Status' },
  { value: 'Open', label: 'Open' },
  { value: 'Tertutup', label: 'Tertutup' },
  { value: 'Canceled', label: 'Canceled' },
]

function fmtRp(n: number | string): string {
  const v = typeof n === 'number' ? n : parseFloat(n)
  return isNaN(v) ? '-' : v.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}
// Format tanggal/waktu → dd-mm-yyyy HH:mm (mis. "2026-07-08 15:15:10" → "08-07-2026 15:15").
function fmtDate(s: string | null): string {
  if (!s) return '-'
  const [datePart, timePart] = s.replace('T', ' ').split(' ')
  const [y, m, d] = (datePart ?? '').split('-')
  if (!y || !m || !d) return s
  const hm = timePart ? timePart.slice(0, 5) : ''
  return hm ? `${d}-${m}-${y} ${hm}` : `${d}-${m}-${y}`
}

function statusBadge(s: string): string {
  switch (s) {
    case 'Open':     return 'bg-green-100 text-green-700'
    case 'Tertutup': return 'bg-gray-100 text-gray-600'
    case 'Canceled': return 'bg-red-100 text-red-600'
    default:         return 'bg-gray-100 text-gray-500'
  }
}

// Modul view-only: menampilkan SEMUA Gift Voucher lintas cabang, tanpa filter
// cabang dan tanpa CRUD (issuance/topup dilakukan dari POS).
export default function AllGiftCardPage() {
  const [data, setData]   = useState<GiftCardRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  // Modal histori per No. GV (Issue/TopUp/Redeem/Refund), tabel + pagination sendiri.
  const [histNo, setHistNo]       = useState<string | null>(null)
  const [histData, setHistData]   = useState<HistoryRow[]>([])
  const [histTotal, setHistTotal] = useState(0)
  const [histPage, setHistPage]   = useState(1)
  const [histLoading, setHistLoading] = useState(false)
  const [histError, setHistError] = useState<string | null>(null)
  const [histSearch, setHistSearch]           = useState('')
  const [histSearchInput, setHistSearchInput] = useState('')
  const HIST_LIMIT = 10

  // ── Rekonsiliasi saldo GV vs Buku Besar ──
  // Sub-ledger (SUM sisa GV) HARUS sama dgn saldo akun liability deposit GV di
  // buku besar. Sebelumnya tidak ada cara memverifikasinya sama sekali.
  const [reconOpen, setReconOpen]       = useState(false)
  const [recon, setRecon]               = useState<ReconcileResponse | null>(null)
  const [reconLoading, setReconLoading] = useState(false)

  // ── Void GV (pembatalan administratif) ──
  const [voidRow, setVoidRow]         = useState<GiftCardRow | null>(null)
  const [voidAlasan, setVoidAlasan]   = useState('')
  const [voidAkun, setVoidAkun]       = useState('')
  const [akunOpts, setAkunOpts]       = useState<AkunOption[]>([])
  const [voidSaving, setVoidSaving]   = useState(false)
  const [voidError, setVoidError]     = useState<string | null>(null)

  const tableContainerRef = useRef<HTMLDivElement>(null)

  // Dynamic page limit (menyesuaikan tinggi container, sama seperti AllTransactionPage).
  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const rows = calcPageLimit(h)
      setLimit((prev) => { if (prev === rows) return prev; setPage(1); return rows })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const fetchData = useCallback(async (pg: number, q: string, lim: number, status: string) => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ start: String((pg - 1) * lim), limit: String(lim) })
      if (q) params.set('query', q)
      if (status) params.set('status', status)
      const r = await apiFetch<ApiResponse>(`${API.posGiftVoucherList}?${params.toString()}`)
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    fetchData(page, search, limit, statusFilter)
  }, [fetchData, page, search, limit, statusFilter])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setStatusFilter(''); setPage(1) }
  function refresh() { fetchData(page, search, limit, statusFilter) }

  const fetchHistory = useCallback(async (no: string, pg: number, q: string) => {
    setHistLoading(true)
    setHistError(null)
    try {
      const params = new URLSearchParams({ no, start: String((pg - 1) * HIST_LIMIT), limit: String(HIST_LIMIT) })
      if (q) params.set('query', q)
      const r = await apiFetch<HistoryResponse>(`${API.posGiftVoucherHistory}?${params.toString()}`)
      if (!r.success) { setHistError(r.message ?? 'Gagal memuat histori.'); setHistData([]); setHistTotal(0) }
      else { setHistData(r.results ?? []); setHistTotal(r.total ?? 0) }
    } catch (e) {
      setHistError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setHistLoading(false) }
  }, [])

  function openHistory(no: string) { setHistNo(no); setHistPage(1); setHistSearch(''); setHistSearchInput('') }
  function closeHistory() { setHistNo(null); setHistData([]); setHistTotal(0); setHistError(null) }
  function handleHistSearch() { setHistSearch(histSearchInput); setHistPage(1) }

  async function openReconcile() {
    setReconOpen(true); setReconLoading(true); setRecon(null)
    try {
      const r = await apiFetch<ReconcileResponse>(API.posGiftVoucherReconcile)
      setRecon(r)
    } catch { setRecon(null) }
    finally { setReconLoading(false) }
  }

  async function openVoid(row: GiftCardRow) {
    setVoidRow(row); setVoidAlasan(''); setVoidAkun(''); setVoidError(null)
    if (akunOpts.length === 0) {
      try {
        const r = await apiFetch<{ success: boolean; results: AkunOption[] }>(`${API.allDiskonAkunSearch}?query=`)
        if (r.success) setAkunOpts(r.results ?? [])
      } catch { /* dropdown tetap kosong; user diberi tahu saat submit */ }
    }
  }

  async function submitVoid() {
    if (!voidRow) return
    if (!voidAlasan.trim()) { setVoidError('Alasan pembatalan wajib diisi.'); return }
    if (!voidAkun)          { setVoidError('Akun lawan (pendapatan) wajib dipilih.'); return }
    setVoidSaving(true); setVoidError(null)
    try {
      const r = await apiFetch<{ success: boolean; message?: string }>(API.posGiftVoucherVoid, {
        method: 'POST',
        body: toFormBody({ no: voidRow.gift_voucher_no, alasan: voidAlasan.trim(), akun_kode: voidAkun }),
      })
      if (!r.success) { setVoidError(r.message ?? 'Gagal membatalkan Gift Voucher.'); return }
      setVoidRow(null)
      refresh()
    } catch (e) {
      setVoidError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setVoidSaving(false) }
  }

  useEffect(() => {
    if (!histNo) return
    fetchHistory(histNo, histPage, histSearch)
  }, [histNo, histPage, histSearch, fetchHistory])

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Kasir', href: '#' }, { label: 'All Gift Card' }]}
        title="All Gift Card"
      />

      <Toolbar className="border-gray-300 flex-wrap gap-y-1">
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari no. GV / nama customer..." />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />

        <ToolbarDivider />

        <div style={{ zoom: '90%' }}><SmallSelect value={statusFilter} onChange={(v) => { setStatusFilter(v); setPage(1) }} options={STATUS_OPTS} /></div>

        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>

        <ToolbarDivider />

        <ToolbarGhostButton icon={<Scale className="w-3.5 h-3.5 text-emerald-600" />} onClick={() => void openReconcile()}>
          <span className="hidden sm:inline">Rekonsiliasi</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<GiftCardRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.gift_voucher_no}
          columns={[
            {
              key: 'gift_voucher_no', header: 'No. GV', className: 'w-[160px]',
              cell: (r) => (
                <button type="button" className="font-mono font-medium text-brand-600 hover:underline text-left"
                  onClick={(e) => { e.stopPropagation(); openHistory(r.gift_voucher_no) }} title="Lihat histori Gift Voucher">
                  {r.gift_voucher_no}
                </button>
              ),
            },
            {
              key: 'atas_nama', header: 'Atas Nama',
              cell: (r) => <span className="text-gray-700 truncate">{r.atas_nama || '-'} <span className="text-gray-400 text-xs">{r.gift_voucher_custacc}</span></span>,
            },
            {
              key: 'gift_cabang_terbit', header: 'Cabang Terbit', className: 'w-[100px]',
              cell: (r) => <span className="font-mono text-gray-600">{r.gift_cabang_terbit || '-'}</span>,
            },
            {
              key: 'gift_voucher_nilai', header: 'Nilai', className: 'w-[130px]', align: 'right',
              cell: (r) => <span className="tabular-nums text-gray-700">{fmtRp(r.gift_voucher_nilai)}</span>,
            },
            {
              key: 'gift_voucher_sisa', header: 'Sisa Saldo', className: 'w-[130px]', align: 'right',
              cell: (r) => <span className="tabular-nums font-medium text-gray-900">{fmtRp(r.gift_voucher_sisa)}</span>,
            },
            {
              key: 'status_agregat', header: 'Status', className: 'w-[100px]',
              cell: (r) => <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', statusBadge(r.status_agregat))}>{r.status_agregat}</span>,
            },
            {
              key: 'tanggal_terbit', header: 'Terbit', className: 'w-[100px]',
              cell: (r) => <span className="text-gray-600 text-xs">{fmtDate(r.tanggal_terbit)}</span>,
            },
            {
              // Ditandai merah bila sudah lewat — admin perlu tahu GV mana yang
              // hangus (saldonya masih menempel di liability sampai di-void).
              key: 'tanggal_expired', header: 'Kedaluwarsa', className: 'w-[110px]',
              cell: (r) => {
                if (!r.tanggal_expired) return <span className="text-gray-400 text-xs">Tanpa batas</span>
                const lewat = r.tanggal_expired < new Date().toISOString().slice(0, 10)
                return (
                  <span className={cn('text-xs', lewat ? 'text-red-600 font-medium' : 'text-gray-600')}>
                    {fmtDate(r.tanggal_expired)}{lewat && ' (lewat)'}
                  </span>
                )
              },
            },
            {
              key: 'tanggal_update', header: 'Update Terakhir', className: 'w-[150px]',
              cell: (r) => <span className="text-gray-500 text-xs">{fmtDate(r.tanggal_update)}</span>,
            },
            {
              key: 'keterangan', header: 'Keterangan',
              cell: (r) => <span className="text-gray-500 text-xs truncate">{r.keterangan || '-'}</span>,
            },
            {
              key: 'creator', header: 'Creator', className: 'w-[110px]',
              cell: (r) => <span className="text-gray-600 truncate">{r.creator || '-'}</span>,
            },
            {
              // Void hanya utk GV yg masih Open DAN saldonya belum tersentuh
              // (sisa == nilai). GV yg sudah terpakai sebagian sengaja tidak
              // bisa divoid — pemakaiannya harus diretur dulu, kalau tidak
              // liability akan bersaldo debit. Server menegakkan aturan yg
              // sama; kondisi di sini hanya agar tombolnya tidak menyesatkan.
              key: 'aksi', header: '', className: 'w-[70px]',
              cell: (r) => {
                const belumDipakai = Math.abs(Number(r.gift_voucher_nilai) - Number(r.gift_voucher_sisa)) <= 0.005
                if (r.status_agregat !== 'Open' || !belumDipakai) return <span className="text-gray-300 text-xs">-</span>
                return (
                  <button type="button"
                    className="text-[12px] text-red-600 hover:text-red-700 hover:underline"
                    onClick={(e) => { e.stopPropagation(); void openVoid(r) }}
                    title="Batalkan Gift Voucher ini">
                    Void
                  </button>
                )
              },
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={setPage} onRefresh={refresh} />

      {/* ── Histori Gift Voucher (Issue/TopUp/Redeem/Refund) ── */}
      <Modal open={histNo != null} onClose={closeHistory} title={`Histori Gift Voucher — ${histNo ?? ''}`} width={760} centered bodyPadding>
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
              <input autoFocus className="w-full h-8 pl-8 pr-3 text-[13px] border border-gray-300 rounded outline-none focus:border-brand-400"
                value={histSearchInput} onChange={(e) => setHistSearchInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleHistSearch()}
                placeholder="Cari cabang / operation / keterangan..." />
            </div>
            <button type="button" onClick={handleHistSearch}
              className="h-8 px-3 text-[13px] font-medium rounded border border-gray-300 text-gray-600 hover:bg-gray-50">
              Cari
            </button>
          </div>
          <div className="border border-gray-200 rounded-lg overflow-hidden">
            <DataTable<HistoryRow>
              rowHeight={TABLE_ROW_HEIGHT}
              fontSize={TABLE_FONT_SIZE}
              loading={histLoading}
              error={histError}
              data={histData}
              rowKey={(r, i) => `${r.created_at ?? r.tanggal}-${i}`}
              emptyMessage="Belum ada histori untuk Gift Voucher ini."
              columns={[
                {
                  key: 'tanggal', header: 'Tanggal', className: 'w-[130px]',
                  cell: (r) => <span className="text-gray-600 text-xs">{fmtDate(r.created_at ?? r.tanggal)}</span>,
                },
                {
                  key: 'cabang', header: 'Cabang', className: 'w-[80px]',
                  cell: (r) => <span className="font-mono text-gray-600">{r.cabang || '-'}</span>,
                },
                {
                  key: 'operation', header: 'Operation', className: 'w-[100px]',
                  cell: (r) => <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', OPERATION_BADGE[r.operation] ?? 'bg-gray-100 text-gray-500')}>{r.operation}</span>,
                },
                {
                  key: 'nominal', header: 'Nominal', className: 'w-[130px]', align: 'right',
                  cell: (r) => (
                    <span className={cn('tabular-nums font-medium', r.operation === 'Redeem' ? 'text-red-600' : 'text-gray-900')}>
                      {r.operation === 'Redeem' ? '-' : ''}{fmtRp(r.nominal)}
                    </span>
                  ),
                },
                {
                  key: 'keterangan', header: 'Keterangan',
                  cell: (r) => <span className="text-gray-500 text-xs truncate">{r.keterangan || '-'}</span>,
                },
              ]}
            />
          </div>
          <Pagination page={histPage} total={histTotal} limit={HIST_LIMIT} loading={histLoading}
            onPageChange={setHistPage} onRefresh={() => histNo && fetchHistory(histNo, histPage, histSearch)} showInfo={false} />
        </div>
      </Modal>

      {/* ── Rekonsiliasi saldo GV vs Buku Besar ── */}
      <Modal open={reconOpen} onClose={() => setReconOpen(false)} title="Rekonsiliasi Saldo Gift Voucher" width={720} centered bodyPadding>
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-gray-500">
            Membandingkan total sisa saldo Gift Voucher (sub-ledger) dengan saldo akun
            liability Deposit Gift Card di Buku Besar. Keduanya harus sama persis.
          </p>

          {reconLoading && <div className="text-center text-gray-400 text-[13px] py-8">Menghitung…</div>}
          {!reconLoading && !recon && <div className="text-center text-red-500 text-[13px] py-8">Gagal memuat rekonsiliasi.</div>}

          {!reconLoading && recon && (
            <>
              <div className={cn('rounded-lg border px-4 py-3',
                recon.balance ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50')}>
                <div className={cn('text-[13px] font-semibold mb-2', recon.balance ? 'text-emerald-700' : 'text-red-700')}>
                  {recon.balance ? 'BALANCE — saldo cocok' : 'TIDAK BALANCE — ada selisih'}
                </div>
                <div className="grid grid-cols-3 gap-3 text-[12px]">
                  <div>
                    <div className="text-gray-500">Saldo GV ({recon.jml_gv} voucher)</div>
                    <div className="tabular-nums font-medium text-gray-900">{fmtRp(recon.saldo_gv)}</div>
                  </div>
                  <div>
                    <div className="text-gray-500">Saldo Buku Besar ({recon.akun})</div>
                    <div className="tabular-nums font-medium text-gray-900">{fmtRp(recon.saldo_gl)}</div>
                  </div>
                  <div>
                    <div className="text-gray-500">Selisih</div>
                    <div className={cn('tabular-nums font-semibold', recon.balance ? 'text-emerald-700' : 'text-red-700')}>
                      {fmtRp(recon.selisih)}
                    </div>
                  </div>
                </div>
              </div>

              {!recon.balance && recon.rincian.length > 0 && (
                <div className="border border-gray-200 rounded-lg overflow-hidden max-h-[40vh] overflow-y-auto">
                  <table className="w-full text-[12px]">
                    <thead className="bg-gray-50 sticky top-0">
                      <tr className="text-left text-gray-500 text-[10px] uppercase tracking-wide">
                        <th className="px-3 py-2 font-semibold">No. GV</th>
                        <th className="px-3 py-2 font-semibold">Cabang</th>
                        <th className="px-3 py-2 font-semibold text-right">Nilai</th>
                        <th className="px-3 py-2 font-semibold text-right">Sisa</th>
                        <th className="px-3 py-2 font-semibold text-right">GL terkait</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {recon.rincian.map((r) => (
                        <tr key={r.gift_voucher_no}>
                          <td className="px-3 py-1.5 font-mono text-gray-700">{r.gift_voucher_no}</td>
                          <td className="px-3 py-1.5 text-gray-600">{r.cabang || '-'}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums text-gray-700">{fmtRp(r.nilai)}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums text-gray-900">{fmtRp(r.sisa)}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums text-gray-600">{fmtRp(r.gl_terkait)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {!recon.balance && (
                <p className="text-[11px] text-gray-400">
                  Kolom &quot;GL terkait&quot; dicocokkan lewat nomor GV di keterangan jurnal, jadi
                  jurnal pemakaian (yang menyebut nomor transaksi, bukan nomor GV) tidak selalu
                  tertangkap per baris — angka yang otoritatif adalah total di atas.
                </p>
              )}
            </>
          )}
        </div>
      </Modal>

      {/* ── Void Gift Voucher ── */}
      <Modal open={voidRow != null} onClose={() => setVoidRow(null)}
        title={`Batalkan Gift Voucher — ${voidRow?.gift_voucher_no ?? ''}`} width={520} centered bodyPadding>
        <div className="flex flex-col gap-3">
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            Saldo <strong>{fmtRp(voidRow?.gift_voucher_sisa ?? 0)}</strong> akan dikeluarkan dari
            liability dan voucher tidak bisa dipakai lagi. Tindakan ini tidak dapat dibatalkan.
          </div>

          <div>
            <label className="block text-[12px] font-medium text-gray-700 mb-1">
              Akun lawan (pendapatan) <span className="text-red-500">*</span>
            </label>
            <SmallSelect value={voidAkun} onChange={setVoidAkun}
              options={[{ value: '', label: '— Pilih akun —' },
                ...akunOpts.map(a => ({ value: a.akun_kode, label: a.label }))]} />
            <p className="text-[11px] text-gray-400 mt-1">
              Void menurunkan liability dan saldonya di-KREDIT ke akun ini, jadi pilih akun pendapatan (mis. pendapatan lain-lain / breakage) — bukan akun beban.
            </p>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-gray-700 mb-1">
              Alasan pembatalan <span className="text-red-500">*</span>
            </label>
            <textarea rows={3} value={voidAlasan} onChange={(e) => setVoidAlasan(e.target.value)}
              className="w-full px-3 py-2 text-[13px] border border-gray-300 rounded outline-none focus:border-brand-400"
              placeholder="Contoh: salah terbit — nominal keliru, diterbitkan ulang dengan GV baru." />
            <p className="text-[11px] text-gray-400 mt-1">Tercatat di audit trail dan keterangan jurnal.</p>
          </div>

          {voidError && <div className="text-[12px] text-red-600">{voidError}</div>}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setVoidRow(null)} disabled={voidSaving}
              className="px-3 h-8 text-[13px] text-gray-600 hover:text-gray-800 disabled:opacity-50">
              Batal
            </button>
            <button type="button" onClick={() => void submitVoid()} disabled={voidSaving}
              className="px-3 h-8 text-[13px] rounded bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">
              {voidSaving ? 'Memproses…' : 'Void Gift Voucher'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
