import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowLeft, RefreshCw, ListOrdered, ArrowLeftRight, BookOpen, Printer, History, ChevronsDownUp } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'
import { PageHeader } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal from '@/components/ui/audit-trail-modal'
import { TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { usePermissions } from '@/context/PermissionContext'
import {
  type JournalHeader, type JournalLine, type MovementHistoryRow, type AccountingRow,
  STATUS_BADGE, STATUS_LABEL, fmtNum, fetchAndPrintMovement,
} from './movement-shared'

// ─── MovementDetailPage ────────────────────────────────────────────────────
// Versi HALAMAN (bukan modal) dari detail Movement Journal — dibuka dari
// MovementPage saat no. journal diklik untuk dokumen yang TIDAK lagi editable
// (Posted / Reversed / Waiting Approval):
//   /inventory/movement/detail?journal_id=X
//
// Layout mengikuti TransferDetailPage: PageHeader + tombol Kembali (goBack —
// navigasi eksplisit ke daftar), ringkasan header, tab bar, lalu satu area
// scroll penuh.
//
// Journal Draft TIDAK diarahkan ke sini — draft tetap dibuka sbg modal form
// edit di MovementPage, sebab yang dibutuhkan di sana mengubah, bukan melihat.
//
// journal_id diambil dari query param (bukan prop) supaya halaman ini bisa
// di-bookmark / di-refresh & tetap memuat dokumen yang sama.

type TabKey = 'lines' | 'transaction' | 'vouchers'

/**
 * LOT ID Inventory = lot pada stok yang benar-benar tersentuh baris ini saat Post:
 *  - baris IN  → lot BARU yang dibuat baris itu (layer_lotid).
 *  - baris OUT → lot yang stoknya diambil (dari kartu stok; bisa lebih dari satu).
 * Berbeda dari LOT ID Marking, yaitu lot yang DIPILIH user sebelum Post — kalau
 * lot pilihannya tidak mencukupi, sisanya diambil otomatis dan kedua nilai ini
 * jadi berbeda. Karena itu keduanya ditampilkan terpisah, bukan saling menimpa.
 */
function inventoryLotOf(ln: JournalLine): string {
  const isIn = Number(ln.qty) > 0
  return (isIn ? ln.layer_lotid : ln.consumed_lots) || '-'
}

export default function MovementDetailPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const journalId = searchParams.get('journal_id') ?? ''
  const { canDo } = usePermissions()
  // Hak Post/Reverse ('S') terpisah dari hak Create/Update — backend menegakkan
  // hal yang sama; ini hanya menyembunyikan aksi yang pasti ditolak.
  const canPost = canDo('/inventory/movement', 'S')

  // Tab aktif ikut disimpan di URL supaya refresh/bookmark tetap di tab yang sama.
  const tabParam = searchParams.get('tab')
  const [tab, setTab] = useState<TabKey>(
    tabParam === 'transaction' || tabParam === 'vouchers' ? tabParam : 'lines')

  const [header, setHeader]   = useState<JournalHeader | null>(null)
  const [lines, setLines]     = useState<JournalLine[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  // Tab Transaction — kartu stok (inventory_movement_history) journal ini
  const [mhLoading, setMhLoading] = useState(false)
  const [mhRows, setMhRows]       = useState<MovementHistoryRow[]>([])

  // Tab Vouchers — jurnal buku_besar journal ini
  const [voucherLoading, setVoucherLoading] = useState(false)
  const [voucherRows, setVoucherRows]       = useState<AccountingRow[]>([])

  // Baris terpilih → panel detail di bawah tabel (gaya AX line details).
  // Simpan line_id (bukan index) supaya pilihan tidak meleset saat data dimuat ulang.
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null)

  // Ringkasan header dilipat → ruangnya kembali ke tabel Lines (berguna di
  // layar pendek, tempat baris tabel jadi terhimpit).
  const [headerCollapsed, setHeaderCollapsed] = useState(false)

  const [reverseConfirm, setReverseConfirm] = useState(false)
  const [reversing, setReversing]           = useState(false)
  const [approveConfirm, setApproveConfirm] = useState(false)
  const [approving, setApproving]           = useState(false)
  const [cancelApprovalConfirm, setCancelApprovalConfirm] = useState(false)
  const [cancelingApproval, setCancelingApproval]         = useState(false)
  const [auditOpen, setAuditOpen]           = useState(false)

  // ── Muat dokumen ──
  const fetchDetail = useCallback(async () => {
    if (!journalId) { setError('Journal ID tidak ditemukan di URL.'); return }
    setLoading(true); setError(null)
    try {
      const r = await apiFetch<{ success: boolean; header: JournalHeader; lines: JournalLine[]; message?: string }>(
        API.inventoryJournalDetail + `?journal_id=${journalId}`)
      if (!r.success) { setError(r.message || 'Gagal memuat detail journal.'); return }
      setHeader(r.header); setLines(r.lines ?? [])
      setSelectedLineId(prev =>
        prev && (r.lines ?? []).some(l => String(l.line_id) === prev)
          ? prev
          : (r.lines?.length ? String(r.lines[0].line_id) : null))
    } catch { setError('Gagal memuat detail journal.') }
    finally { setLoading(false) }
  }, [journalId])

  useEffect(() => { fetchDetail() }, [fetchDetail])

  // ── Tab Transaction: kartu stok ──
  const loadMovementHistory = useCallback(async () => {
    if (!journalId) return
    setMhLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; results: MovementHistoryRow[] }>(
        `${API.inventoryJournalMovementHistory}?journal_id=${journalId}`, { cache: 'no-store' })
      if (r.success) setMhRows(r.results ?? [])
    } catch { /* ignore */ }
    finally { setMhLoading(false) }
  }, [journalId])

  // ── Tab Vouchers: jurnal buku_besar ──
  const loadVouchers = useCallback(async () => {
    if (!journalId) return
    setVoucherLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; rows: AccountingRow[] }>(
        `${API.inventoryJournalAccounting}?journal_id=${journalId}`, { cache: 'no-store' })
      if (r.success) setVoucherRows(r.rows ?? [])
    } catch { /* ignore */ }
    finally { setVoucherLoading(false) }
  }, [journalId])

  // Pindah tab: set state + sinkron ke URL + muat isinya sekali (lazy).
  // Dilakukan di handler klik, bukan useEffect, supaya tidak memicu cascading
  // render (setState di dalam efek).
  //
  // navigate(..., {replace:true}) — MENGGANTI entri history, bukan menambah.
  // Tanpa replace, tiap pindah tab menumpuk 1 entri sehingga tombol Kembali
  // harus diklik berkali-kali untuk benar-benar keluar dari halaman detail.
  function selectTab(next: TabKey) {
    setTab(next)
    navigate(`/inventory/movement/detail?journal_id=${journalId}&tab=${next}`, { replace: true })
    if (next === 'transaction' && mhRows.length === 0 && !mhLoading) loadMovementHistory()
    if (next === 'vouchers' && voucherRows.length === 0 && !voucherLoading) loadVouchers()
  }

  // Tab awal dari URL (mis. hasil refresh/bookmark) perlu dimuat sekali juga —
  // selectTab() tidak dipanggil untuk tab yang sudah aktif sejak render pertama.
  useEffect(() => {
    if (tabParam === 'transaction') loadMovementHistory()
    if (tabParam === 'vouchers') loadVouchers()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadMovementHistory, loadVouchers])

  const selectedLine = lines.find(l => String(l.line_id) === selectedLineId) ?? null

  // Kembali ke DAFTAR Movement secara eksplisit, bukan navigate(-1). Dgn
  // navigate(-1) tombol Kembali cuma mundur 1 langkah — kalau ada entri
  // tambahan di history (mis. sisa navigasi lain), langkah itu tidak keluar
  // dari halaman detail sehingga terasa harus diklik 2x.
  function goBack() {
    navigate('/inventory/movement')
  }

  // Muat ulang seluruh isi (dipakai tombol refresh & sesudah aksi dokumen).
  function reloadAll() {
    fetchDetail()
    if (mhRows.length > 0) loadMovementHistory()
    if (voucherRows.length > 0) loadVouchers()
  }

  // ── Aksi dokumen ──
  async function handleReverse() {
    if (!header) return
    setReversing(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.inventoryJournalReverse, {
        method: 'POST', body: toFormBody({ journal_id: header.journal_id }),
      })
      if (!r.success) { toast.error(r.message ?? 'Gagal reverse.'); return }
      toast.success(r.message)
      setReverseConfirm(false)
      // Reverse menulis kartu stok & voucher baru → muat ulang tab yang sudah terisi.
      reloadAll()
    } catch { toast.error('Gagal reverse journal.') }
    finally { setReversing(false) }
  }

  async function handleApprove() {
    if (!header) return
    setApproving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.inventoryJournalApprove, {
        method: 'POST', body: toFormBody({ journal_id: header.journal_id }),
      })
      if (!r.success) { toast.error(r.message ?? 'Gagal approve.'); return }
      toast.success(r.message)
      setApproveConfirm(false)
      // Approve langsung memposting → stok/voucher terbentuk, muat ulang.
      reloadAll()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal approve.') }
    finally { setApproving(false) }
  }

  async function handleCancelApprovalRequest() {
    if (!header) return
    setCancelingApproval(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.inventoryJournalCancelApprovalRequest, {
        method: 'POST', body: toFormBody({ journal_id: header.journal_id }),
      })
      if (!r.success) { toast.error(r.message ?? 'Gagal membatalkan pengajuan.'); return }
      toast.success(r.message)
      setCancelApprovalConfirm(false)
      // Journal kembali ke Draft — halaman ini hanya untuk dokumen non-editable,
      // jadi kembali ke daftar supaya user bisa membukanya sbg form edit.
      goBack()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal membatalkan pengajuan.') }
    finally { setCancelingApproval(false) }
  }

  const thCls = 'text-left px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white'

  return (
    <div className="p-3 sm:p-4 pb-4 h-full flex flex-col min-w-0" style={{ zoom: '110%' }}>
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Movement Journal', href: '#' }, { label: 'Detail' }]}
        title={
          <span className="flex items-center gap-3">
            <button type="button" onClick={goBack} title="Kembali"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 hover:text-gray-700 transition-colors flex-shrink-0">
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span>Detail Movement</span>
          </span>
        }
        right={
          /* Aksi dokumen ditaruh di header, bukan sebagai baris terpisah di
             bawah — baris bawah itu flex-shrink-0 dan ikut memakan jatah tinggi
             tabel Lines, membuat barisnya penyet di layar pendek. */
          <span className="flex items-center gap-2">
            <span className="text-[13px] text-gray-900 font-medium">{header?.journal_number ?? '-'}</span>
            {header && (
              <span className={cn('inline-block px-1.5 py-0.5 rounded text-[11px] font-medium',
                STATUS_BADGE[header.status] ?? 'bg-gray-100 text-gray-700')}>
                {STATUS_LABEL[header.status] ?? header.status}
              </span>
            )}
            {header && (
              <span className="flex items-center gap-2 ml-1 pl-2 border-l border-gray-200">
                {header.status === 'Posted' && canPost && (
                  <Button variant="danger" size="sm" onClick={() => setReverseConfirm(true)}>Reverse</Button>
                )}
                {header.status === 'Waiting Approval' && (
                  <>
                    <Button variant="primary" size="sm" onClick={() => setApproveConfirm(true)}>Approve &amp; Post</Button>
                    <Button variant="outline" size="sm" onClick={() => setCancelApprovalConfirm(true)}>Batalkan Pengajuan</Button>
                  </>
                )}
                <Button variant="outline" size="sm" className="gap-1.5"
                  onClick={() => fetchAndPrintMovement(String(header.journal_id))}>
                  <Printer size={14} /> Cetak
                </Button>
              </span>
            )}
          </span>
        }
      />

      {/* ── Ringkasan header dokumen ──
            Bisa dilipat: isinya 10 field (3 baris) & bersifat flex-shrink-0,
            jadi di layar pendek ia memakan jatah tinggi tabel Lines. Melipatnya
            mengembalikan ruang itu ke tabel tanpa kehilangan datanya. */}
      {header && !headerCollapsed && (
        <div className="flex-shrink-0 mb-3 border border-gray-200 rounded-lg bg-white px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
          <div><p className="text-[11px] text-gray-400 mb-0.5">Tanggal</p><p className="text-[13px] font-medium text-gray-800">{formatDate(header.journal_date)}</p></div>
          <div><p className="text-[11px] text-gray-400 mb-0.5">Journal Name</p><p className="text-[13px] font-medium text-gray-800">{header.journal_name || '-'}</p></div>
          <div><p className="text-[11px] text-gray-400 mb-0.5">Cabang</p><p className="text-[13px] font-medium text-gray-800">{header.cabang || '-'}</p></div>
          <div><p className="text-[11px] text-gray-400 mb-0.5">Financial Voucher</p><p className="text-[13px] font-mono text-gray-700">{header.voucher_no || '-'}</p></div>

          <div>
            <p className="text-[11px] text-gray-400 mb-0.5">Offset Account</p>
            {header.offset_account ? (
              <p className="text-[13px] text-gray-700 truncate" title={`${header.offset_account} — ${header.offset_account_nama ?? ''}`}>
                <span className="font-mono">{header.offset_account}</span>
                <span className="text-gray-400"> | </span>
                <span>{header.offset_account_nama || '(nama akun tidak ditemukan)'}</span>
              </p>
            ) : <p className="text-[13px] text-gray-700">-</p>}
          </div>
          <div><p className="text-[11px] text-gray-400 mb-0.5">Departemen</p><p className="text-[13px] text-gray-700">{header.departemen_nama || '-'}</p></div>
          <div><p className="text-[11px] text-gray-400 mb-0.5">Total Qty</p><p className="text-[13px] tabular-nums font-medium text-gray-900">{fmtNum(header.total_qty)}</p></div>
          <div><p className="text-[11px] text-gray-400 mb-0.5">Total Value</p><p className="text-[13px] tabular-nums font-medium text-gray-900">{fmtNum(header.total_value)}</p></div>

          <div className="col-span-2"><p className="text-[11px] text-gray-400 mb-0.5">Deskripsi</p><p className="text-[13px] text-gray-700">{header.description || '-'}</p></div>
          <div><p className="text-[11px] text-gray-400 mb-0.5">Dibuat Oleh</p><p className="text-[13px] text-gray-700">{header.created_by || '-'}</p><p className="text-[11px] text-gray-400">{formatDateTime(header.created_at)}</p></div>
          <div>
            {header.reversed_by ? (
              <>
                <p className="text-[11px] text-gray-400 mb-0.5">Reversed Oleh</p>
                <p className="text-[13px] text-red-600">{header.reversed_by}</p>
                <p className="text-[11px] text-gray-400">{formatDateTime(header.reversed_at)}</p>
              </>
            ) : header.posted_by ? (
              <>
                <p className="text-[11px] text-gray-400 mb-0.5">Posted Oleh</p>
                <p className="text-[13px] text-gray-700">{header.posted_by}</p>
                <p className="text-[11px] text-gray-400">{formatDateTime(header.posted_at)}</p>
              </>
            ) : header.approval_requested_by ? (
              <>
                <p className="text-[11px] text-gray-400 mb-0.5">Diajukan Oleh</p>
                <p className="text-[13px] text-orange-600">{header.approval_requested_by}</p>
                <p className="text-[11px] text-gray-400">{formatDateTime(header.approval_requested_at)}</p>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* ── Tabs ── */}
      <div className="flex items-center gap-5 border-b border-gray-200 flex-shrink-0 mb-3">
        {([
          { key: 'lines',       label: 'Lines',       icon: <ListOrdered className="w-3.5 h-3.5" /> },
          { key: 'transaction', label: 'Transaction', icon: <ArrowLeftRight className="w-3.5 h-3.5" /> },
          { key: 'vouchers',    label: 'Vouchers',    icon: <BookOpen className="w-3.5 h-3.5" /> },
        ] as const).map(t => (
          <button key={t.key} onClick={() => selectTab(t.key)}
            className={cn('pb-2 flex items-center gap-1.5 text-[13px] font-medium border-b-2 transition-colors',
              tab === t.key ? 'border-brand-600 text-brand-600' : 'border-transparent text-gray-500 hover:text-gray-700')}>
            {t.icon}{t.label}
          </button>
        ))}
        <div className="flex-1" />
        <button type="button" onClick={() => setHeaderCollapsed(v => !v)}
          className="pb-2 flex items-center gap-1 text-[11px] text-gray-400 hover:text-brand-600"
          title={headerCollapsed ? 'Tampilkan ringkasan dokumen' : 'Sembunyikan ringkasan dokumen (beri ruang lebih ke tabel)'}>
          <ChevronsDownUp className={cn('w-3.5 h-3.5 transition-transform', headerCollapsed && 'rotate-180')} />
          {headerCollapsed ? 'Tampilkan Info' : 'Sembunyikan Info'}
        </button>
        <button type="button" onClick={() => setAuditOpen(true)}
          className="pb-2 flex items-center gap-1 text-[11px] text-gray-400 hover:text-brand-600" title="Riwayat perubahan">
          <History className="w-3.5 h-3.5" /> Audit
        </button>
        <button type="button" onClick={reloadAll}
          className="pb-2 text-gray-400 hover:text-brand-600" title="Muat ulang">
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* ── Tab: Lines ── */}
      {tab === 'lines' && (
        <>
        {/* Area yang menggulung saat item banyak (header kolom sticky di atas,
            baris Total sticky di bawah). min-h hanya lantai bawah — tabel tetap
            memakai seluruh sisa tinggi lewat flex-1 saat layar cukup panjang. */}
        <div className="flex-1 min-h-[45vh] overflow-y-auto scrollbar-thin border border-gray-200 rounded-lg bg-white" style={{ zoom: '90%' }}>
          {loading ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat...</div>
          ) : error ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-red-500">{error}</div>
          ) : lines.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Tidak ada baris item.</div>
          ) : (
            <table className="w-full border-collapse" style={{ fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
              <thead className="sticky top-0 z-[1]">
                <tr className="bg-white border-b border-gray-200">
                  <th className={cn(thCls, 'w-10 text-center')}>#</th>
                  <th className={thCls}>Item number</th>
                  <th className={thCls}>Product name</th>
                  <th className={thCls}>Site</th>
                  <th className={thCls}>Warehouse</th>
                  <th className={cn(thCls, 'text-right')}>Quantity</th>
                  <th className={thCls}>Unit</th>
                  <th className={cn(thCls, 'text-right')}>Cost price</th>
                  <th className={thCls}>LOT ID Marking</th>
                  <th className={thCls}>LOT ID Inventory</th>
                  <th className={cn(thCls, 'text-right')}>Total</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((ln, i) => (
                  <tr key={ln.line_id}
                    onClick={() => setSelectedLineId(String(ln.line_id))}
                    className={cn('border-b border-gray-100 last:border-b-0 cursor-pointer',
                      String(ln.line_id) === selectedLineId ? 'bg-brand-50/70' : 'hover:bg-gray-50')}>
                    {/* Nomor baris tersimpan (line_number), bukan posisi array —
                        konsisten dgn urutan yang ditata user & hasil cetak. */}
                    <td className="px-3 py-2 text-center text-gray-400 text-[11px]">{ln.line_number || i + 1}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <button type="button"
                        onClick={e => { e.stopPropagation(); navigate(`/inventory/detail?produk_id=${ln.produk_id}&kode=${encodeURIComponent(ln.produk_kode)}&nama=${encodeURIComponent(ln.produk_nama)}&cabang=${encodeURIComponent(header?.cabang ?? '')}`) }}
                        className="font-mono text-brand-600 hover:underline"
                        title="Lihat Inventory 360 (kartu average cost & on-hand)">
                        {ln.produk_kode || '-'}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-gray-800">{ln.produk_nama}</td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{header?.cabang || '-'}</td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{ln.gudang_kode || '-'}</td>
                    <td className={cn('px-3 py-2 text-right tabular-nums font-medium whitespace-nowrap',
                      Number(ln.qty) < 0 ? 'text-red-600' : 'text-gray-900')}>{fmtNum(ln.qty)}</td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{ln.satuan_nama || '-'}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-gray-700 whitespace-nowrap">{fmtNum(ln.cost_price)}</td>
                    {/* Dua kolom terpisah: lot yang DIPILIH user (marking) vs lot
                        yang benar-benar tersentuh di stok saat Post. Keduanya
                        bisa berbeda, jadi tidak digabung jadi satu kolom. */}
                    <td className="px-3 py-2 text-gray-600 max-w-[150px] truncate" title={ln.marked_lots || undefined}>{ln.marked_lots || '-'}</td>
                    <td className="px-3 py-2 text-brand-600 max-w-[150px] truncate" title={inventoryLotOf(ln)}>{inventoryLotOf(ln)}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium text-gray-900 whitespace-nowrap">{fmtNum(ln.total_value)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0">
                <tr className="bg-gray-50 border-t border-gray-200">
                  <td colSpan={5} className="px-3 py-2 text-right text-[11px] text-gray-500 font-medium uppercase tracking-wide">Total</td>
                  <td className="px-3 py-2 text-right tabular-nums font-bold text-gray-900">{fmtNum(header?.total_qty)}</td>
                  {/* Unit, Cost price, LOT Marking, LOT Inventory */}
                  <td colSpan={4} />
                  <td className="px-3 py-2 text-right tabular-nums font-bold text-gray-900">{fmtNum(header?.total_value)}</td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>

        {/* ── Detail baris terpilih (gaya "line details" AX) ──
              Terisi otomatis saat baris tabel di atas diklik. Sengaja dibuat
              RINGKAS (6 kolom sejajar, padding kecil) supaya sisa tinggi jatuh
              ke tabel Lines di atas — itu yang isinya bisa banyak & perlu enak
              dibaca; panel ini cuma menampilkan 1 baris terpilih. */}
        {selectedLine && (
          <div className="flex-shrink-0 mt-2 mb-3 border border-gray-200 rounded-lg bg-white">
            <div className="px-3 py-1.5 border-b border-gray-200 bg-gray-50/70 rounded-t-lg flex items-center gap-2">
              <span className="text-[11px] font-semibold text-gray-600 uppercase tracking-wide">Detail Baris</span>
              <span className="text-[12px] text-gray-500 truncate">
                {selectedLine.produk_kode ? `[${selectedLine.produk_kode}] ` : ''}{selectedLine.produk_nama}
              </span>
            </div>
            <div className="px-4 py-2 grid grid-cols-3 sm:grid-cols-6 gap-x-4 gap-y-2">
              {/* Dua LOT ID dipisah & diberi nama apa adanya — sebelumnya satu
                  field berlabel berubah-ubah ("dikonsumsi"/"FIFO") yang justru
                  membingungkan saat baris punya keduanya. */}
              <div>
                <p className="text-[11px] text-gray-400 mb-0.5">LOT ID Marking</p>
                <p className="text-[13px] font-mono text-gray-800 truncate" title={selectedLine.marked_lots || ''}>
                  {selectedLine.marked_lots || '-'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-gray-400 mb-0.5">LOT ID Inventory</p>
                <p className="text-[13px] font-mono text-gray-800 truncate" title={inventoryLotOf(selectedLine)}>
                  {inventoryLotOf(selectedLine)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-gray-400 mb-0.5">Batch</p>
                <p className="text-[13px] text-gray-800">{selectedLine.batch_number || '-'}</p>
              </div>
              <div>
                <p className="text-[11px] text-gray-400 mb-0.5">Expiry</p>
                <p className="text-[13px] text-gray-800">{selectedLine.exp_date ? formatDate(selectedLine.exp_date) : '-'}</p>
              </div>
              <div>
                <p className="text-[11px] text-gray-400 mb-0.5">Arah</p>
                <p className={cn('text-[13px] font-medium', Number(selectedLine.qty) < 0 ? 'text-red-600' : 'text-green-600')}>
                  {Number(selectedLine.qty) < 0 ? 'OUT (kurang stok)' : 'IN (tambah stok)'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-gray-400 mb-0.5">Date</p>
                <p className="text-[13px] text-gray-800">{formatDate(header?.journal_date || '')}</p>
              </div>
              <div className="col-span-3 sm:col-span-6">
                <p className="text-[11px] text-gray-400 mb-0.5">Keterangan</p>
                <p className="text-[13px] text-gray-700 truncate" title={selectedLine.keterangan || ''}>{selectedLine.keterangan || '-'}</p>
              </div>
            </div>
          </div>
        )}
        </>
      )}

      {/* ── Tab: Transaction — kartu stok (inventory_movement_history) ── */}
      {tab === 'transaction' && (
        <div className="flex-1 min-h-[60vh] overflow-auto scrollbar-thin border border-gray-200 rounded-lg bg-white" style={{ zoom: '90%' }}>
          {mhLoading ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat...</div>
          ) : mhRows.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Belum ada pergerakan stok untuk journal ini.</div>
          ) : (
            <table className="w-full border-collapse whitespace-nowrap" style={{ fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
              <thead className="sticky top-0 z-[1]">
                <tr className="bg-white border-b border-gray-200">
                  <th className={thCls}>Tanggal</th>
                  <th className={thCls}>Item number</th>
                  <th className={thCls}>Product name</th>
                  <th className={thCls}>Warehouse</th>
                  <th className={thCls}>LOT ID</th>
                  <th className={thCls}>Batch / Exp</th>
                  <th className={thCls}>Type</th>
                  <th className={cn(thCls, 'text-right')}>Before</th>
                  <th className={cn(thCls, 'text-right')}>Change</th>
                  <th className={cn(thCls, 'text-right')}>After</th>
                  <th className={cn(thCls, 'text-right')}>Harga</th>
                </tr>
              </thead>
              <tbody>
                {mhRows.map(mh => (
                  <tr key={mh.movement_id} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50">
                    <td className="px-3 py-2 text-gray-600">{formatDate(mh.movement_tanggal)}</td>
                    <td className="px-3 py-2 font-mono text-gray-700">{mh.produk_kode || '-'}</td>
                    <td className="px-3 py-2 text-gray-800">{mh.produk_nama || '-'}</td>
                    <td className="px-3 py-2 text-gray-600">{mh.movement_gudang || '-'}</td>
                    <td className="px-3 py-2 font-mono text-brand-600">{mh.movement_lotid || '-'}</td>
                    <td className="px-3 py-2 leading-tight">
                      <div className="text-gray-700 font-medium">{mh.movement_batch_number || '-'}</div>
                      <div className="text-[11px] text-gray-400">{mh.movement_exp_date ? formatDate(mh.movement_exp_date) : '-'}</div>
                    </td>
                    <td className="px-3 py-2 text-gray-600">{mh.movement_type}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-gray-600">{fmtNum(mh.movement_qty_before)}</td>
                    <td className={cn('px-3 py-2 text-right tabular-nums font-medium', Number(mh.movement_qty_change) < 0 ? 'text-red-600' : 'text-green-600')}>
                      {Number(mh.movement_qty_change) > 0 ? '+' : ''}{fmtNum(mh.movement_qty_change)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium text-gray-900">{fmtNum(mh.movement_qty_after)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-gray-700">{fmtNum(mh.movement_harga)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* ── Tab: Vouchers — jurnal buku_besar ── */}
      {tab === 'vouchers' && (
        <div className="flex-1 min-h-[60vh] overflow-auto scrollbar-thin border border-gray-200 rounded-lg bg-white" style={{ zoom: '90%' }}>
          {voucherLoading ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat...</div>
          ) : voucherRows.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Belum ada jurnal untuk journal ini.</div>
          ) : (
            <table className="w-full border-collapse" style={{ fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
              <thead className="sticky top-0 z-[1]">
                <tr className="bg-white border-b border-gray-200">
                  <th className={thCls}>Date</th>
                  <th className={thCls}>Account</th>
                  <th className={thCls}>Account name</th>
                  <th className={thCls}>Description</th>
                  <th className={thCls}>Departemen</th>
                  <th className={thCls}>Currency</th>
                  <th className={cn(thCls, 'text-right')}>Debet</th>
                  <th className={cn(thCls, 'text-right')}>Kredit</th>
                </tr>
              </thead>
              <tbody>
                {voucherRows.map((r, i) => {
                  const description = (r.buku_keterangan ?? '').split(' / ').slice(1).join(' / ') || (r.buku_keterangan ?? '')
                  const debet  = Number(r.buku_debet)  || 0
                  const kredit = Number(r.buku_kredit) || 0
                  return (
                    <tr key={i} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50">
                      <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{formatDate(r.buku_tanggal)}</td>
                      <td className="px-3 py-2 font-mono text-gray-700 whitespace-nowrap">{r.buku_akun_kode}</td>
                      <td className="px-3 py-2 text-gray-800">{r.akun_nama || '-'}</td>
                      <td className="px-3 py-2 text-gray-600 max-w-[280px] truncate" title={description}>{description}</td>
                      {/* Dimensi per baris GL. Kosong = dokumen tanpa departemen,
                          atau baris lama sebelum dimensi ikut turun ke Buku Besar. */}
                      <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{r.departemen_nama || '-'}</td>
                      <td className="px-3 py-2 text-brand-600 whitespace-nowrap">IDR</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-800 whitespace-nowrap">
                        {debet ? debet.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-800 whitespace-nowrap">
                        {kredit ? kredit.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot className="sticky bottom-0">
                <tr className="bg-gray-50 border-t border-gray-200">
                  <td colSpan={6} className="px-3 py-2 text-right text-[11px] text-gray-500 font-medium uppercase tracking-wide">Total</td>
                  <td className="px-3 py-2 text-right tabular-nums font-bold text-gray-900 whitespace-nowrap">
                    {voucherRows.reduce((s, r) => s + (Number(r.buku_debet) || 0), 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-bold text-gray-900 whitespace-nowrap">
                    {voucherRows.reduce((s, r) => s + (Number(r.buku_kredit) || 0), 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      )}

      {/* Baris aksi bawah DIHAPUS — tombolnya sudah pindah ke PageHeader supaya
          tabel Lines dapat tinggi penuh. "Kembali" tetap tersedia sbg panah di
          samping judul, jadi tidak ada aksi yang hilang. */}

      <ConfirmDialog
        open={reverseConfirm}
        onClose={() => setReverseConfirm(false)}
        onConfirm={handleReverse}
        title="Reverse Movement Journal"
        message={`Reverse journal ${header?.journal_number}? Stok, cost layer, dan jurnal akan dibalik. Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Reverse" variant="danger" loading={reversing}
      />

      <ConfirmDialog
        open={approveConfirm}
        onClose={() => setApproveConfirm(false)}
        onConfirm={handleApprove}
        title="Approve & Post Journal"
        message={`Setujui journal ${header?.journal_number}? Journal akan langsung diposting: stok dan ledger diperbarui.`}
        confirmText="Approve & Post" variant="primary" loading={approving}
      />

      <ConfirmDialog
        open={cancelApprovalConfirm}
        onClose={() => setCancelApprovalConfirm(false)}
        onConfirm={handleCancelApprovalRequest}
        title="Batalkan Pengajuan Approval"
        message={`Batalkan pengajuan approval ${header?.journal_number}? Journal kembali ke status Draft dan bisa diedit lagi.`}
        confirmText="Batalkan Pengajuan" variant="danger" loading={cancelingApproval}
      />

      {header && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Journal"
          refLabel={header.journal_number}
          endpoint={`${API.inventoryJournalAuditTrail}?journal_id=${header.journal_id}`}
        />
      )}
    </div>
  )
}
