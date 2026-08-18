import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { RefreshCw, History, Calculator, Lock, Unlock, RotateCcw, Check, X, AlertTriangle } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { PageHeader, Toolbar, ToolbarDivider, ToolbarGhostButton } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import SavingOverlay from '@/components/ui/saving-overlay'
import { SmallSelect, type SmallSelectOption } from '@/components/ui/small-select'
import { DatePicker } from '@/components/ui/date-picker'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { usePermissions } from '@/context/PermissionContext'
import { formatDate, formatDateTime } from '@/lib/date'

function todayISO(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

// ── Types ────────────────────────────────────────────────────────────────────

interface RunRow {
  icr_id:           string
  icr_cabang:       string
  cabang_nama:      string | null
  icr_voucher:      string
  icr_type:         'Recalculation' | 'Closing'
  icr_cutoff_date:  string
  icr_executed_at:  string | null
  icr_executed_by:  string | null
  icr_is_ok:        'Y' | 'N'
  icr_has_log:      'Y' | 'N'
  icr_produk_count: number
  icr_change_count: number
  icr_status:       'Active' | 'Reversed' | 'Opened'
  icr_run_state:    'Running' | 'Done' | 'Failed'
  icr_action_at:    string | null
  icr_action_by:    string | null
  can_reverse:      boolean
  can_open:         boolean
}

interface ApiListResponse { success: boolean; total: number; results: RunRow[]; has_more: boolean; locked: string | null }

interface HistRow {
  iach_id:          string
  iach_produk_kode: string
  iach_cost_old:    string | number
  iach_cost_new:    string | number
  iach_stok:        string | number
  iach_source_type: string | null
  iach_datecreated: string | null
  iach_createdby:   string | null
}

interface StaleRow { icr_id: string; icr_voucher: string; icr_cutoff_date: string }

const TYPE_OPTS: SmallSelectOption[] = [
  { value: '', label: 'Semua Tipe' },
  { value: 'Recalculation', label: 'Recalculation' },
  { value: 'Closing', label: 'Closing' },
]

function fmtRp(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 0 })
}

function fmtQty(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 4 })
}

const STATUS_BADGE: Record<string, string> = {
  Active:   'text-green-600 bg-green-50',
  Reversed: 'text-red-500 bg-red-50',
  Opened:   'text-amber-600 bg-amber-50',
}

export default function InventoryClosingPeriodPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()
  const { canDo } = usePermissions()
  const canSpecial = canDo('/inventory/closing-period', 'S')

  const [typeFilter, setTypeFilter] = useState('')
  const [data, setData]   = useState<RunRow[]>([])
  const [total, setTotal] = useState(0)
  const [locked, setLocked] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Modal cut-off (Recalculate / Closing) dgn checkbox konfirmasi.
  const [runModal, setRunModal] = useState<{ kind: 'recalc' | 'closing' } | null>(null)
  const [cutoffDate, setCutoffDate] = useState(todayISO())
  const [confirmChecked, setConfirmChecked] = useState(false)

  // ConfirmDialog untuk reverse / open-closing (juga pakai checkbox).
  const [actConfirm, setActConfirm] = useState<{ kind: 'reverse' | 'open'; run: RunRow } | null>(null)

  // Saving overlay (spinner -> check/X) seperti Release Customer.
  const [saving, setSaving] = useState(false)
  const [savingMsg, setSavingMsg] = useState('')
  const [savingStatus, setSavingStatus] = useState<'saving' | 'success' | 'error'>('saving')

  // Modal detail perubahan cost (klik baris).
  const [histOpen, setHistOpen]     = useState(false)
  const [histRun, setHistRun]       = useState<RunRow | null>(null)
  const [histData, setHistData]     = useState<HistRow[]>([])
  const [histLoading, setHistLoading] = useState(false)

  // Audit trail modul
  const [auditOpen, setAuditOpen] = useState(false)

  // Run nyangkut (Running) — banner peringatan.
  const [stale, setStale] = useState<StaleRow[]>([])

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const scrollToBottomRef = useRef(false)  // minta auto-scroll ke bawah stlh render
  const PAGE = 30

  // Muat batch awal (terbaru) — reset data, lalu auto-scroll ke paling bawah.
  const fetchInitial = useCallback(async (cab: string, typ: string) => {
    setLoading(true); setError(null)
    try {
      const body: Record<string, string> = { limit: String(PAGE) }
      if (cab) body.cabang = cab
      if (typ) body.type = typ
      const r = await apiFetch<ApiListResponse>(API.inventoryClosingPeriodList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0); setLocked(null); setHasMore(false) }
      else {
        setData(r.results ?? [])
        setTotal(r.total ?? 0)
        setLocked(r.locked ?? null)
        setHasMore(!!r.has_more)
        scrollToBottomRef.current = true
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  // Muat batch lebih LAMA (scroll ke atas) — prepend, jaga posisi scroll.
  const loadOlder = useCallback(async () => {
    if (loadingMore || !hasMore || data.length === 0) return
    const before = data[0].icr_id  // id terkecil yg sudah dimuat (paling atas)
    const el = scrollRef.current
    const prevHeight = el?.scrollHeight ?? 0
    setLoadingMore(true)
    try {
      const body: Record<string, string> = { limit: String(PAGE), before }
      if (selectedCabang) body.cabang = selectedCabang
      if (typeFilter) body.type = typeFilter
      const r = await apiFetch<ApiListResponse>(API.inventoryClosingPeriodList, { method: 'POST', body: toFormBody(body) })
      if (r.success) {
        setData((prev) => [...(r.results ?? []), ...prev])
        setHasMore(!!r.has_more)
        // Jaga posisi baca: geser scrollTop sebanyak tinggi konten baru.
        requestAnimationFrame(() => {
          if (el) el.scrollTop += (el.scrollHeight - prevHeight)
        })
      }
    } catch { /* ignore */ }
    finally { setLoadingMore(false) }
  }, [loadingMore, hasMore, data, selectedCabang, typeFilter])

  const loadStale = useCallback(async (cab: string) => {
    if (!cab) { setStale([]); return }
    try {
      const r = await apiFetch<{ success: boolean; results: StaleRow[] }>(`${API.inventoryClosingPeriodStaleRuns}?cabang=${cab}`, { cache: 'no-store' })
      if (r.success) setStale(r.results ?? [])
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    fetchInitial(selectedCabang, typeFilter)
    loadStale(selectedCabang)
  }, [fetchInitial, loadStale, selectedCabang, typeFilter])

  // Auto-scroll ke paling bawah setelah batch awal ter-render (baris terbaru).
  useEffect(() => {
    if (scrollToBottomRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
      scrollToBottomRef.current = false
    }
  }, [data])

  function handleScroll(e: React.UIEvent<HTMLDivElement>) {
    if (!scrollRef.current) scrollRef.current = e.currentTarget
    // Dekat atas -> muat yang lebih lama.
    if (e.currentTarget.scrollTop < 60 && hasMore && !loadingMore) loadOlder()
  }

  function refresh() {
    fetchInitial(selectedCabang, typeFilter)
    loadStale(selectedCabang)
  }

  // ── Recalculate / Closing (buka modal cutoff) ──
  function openRunModal(kind: 'recalc' | 'closing') {
    if (!selectedCabang) { toast.error('Pilih cabang dulu.'); return }
    setCutoffDate(todayISO())
    setConfirmChecked(false)
    setRunModal({ kind })
  }

  async function runProcess() {
    if (!runModal || !cutoffDate || !confirmChecked) return
    const isClosing = runModal.kind === 'closing'
    setRunModal(null)
    setSaving(true); setSavingStatus('saving')
    setSavingMsg(`${isClosing ? 'Closing inventory' : 'Recalculate average cost'} cabang ${selectedCabangNama} s/d ${formatDate(cutoffDate)}...`)
    try {
      const endpoint = isClosing ? API.inventoryClosingPeriodClosing : API.inventoryClosingPeriodRecalculate
      const r = await apiFetch<{ success: boolean; message: string }>(endpoint, {
        method: 'POST',
        body: toFormBody({ cabang: selectedCabang, cutoff: cutoffDate }),
      })
      if (!r.success) throw new Error(r.message)
      setSavingStatus('success'); setSavingMsg(r.message)
      await new Promise((res) => setTimeout(res, 1300))
      setSaving(false)
      refresh()
    } catch (e) {
      setSavingStatus('error'); setSavingMsg(e instanceof Error ? e.message : 'Gagal memproses.')
      await new Promise((res) => setTimeout(res, 2200))
      setSaving(false)
    }
  }

  // ── Reverse / Open Closing ──
  async function runAction() {
    if (!actConfirm) return
    const { kind, run } = actConfirm
    setActConfirm(null)
    setSaving(true); setSavingStatus('saving')
    setSavingMsg(`${kind === 'reverse' ? 'Reverse' : 'Open Closing'} ${run.icr_voucher}...`)
    try {
      const endpoint = kind === 'reverse' ? API.inventoryClosingPeriodReverse : API.inventoryClosingPeriodOpenClosing
      const r = await apiFetch<{ success: boolean; message: string }>(endpoint, {
        method: 'POST',
        body: toFormBody({ icr_id: run.icr_id }),
      })
      if (!r.success) throw new Error(r.message)
      setSavingStatus('success'); setSavingMsg(r.message)
      await new Promise((res) => setTimeout(res, 1300))
      setSaving(false)
      refresh()
    } catch (e) {
      setSavingStatus('error'); setSavingMsg(e instanceof Error ? e.message : 'Gagal memproses.')
      await new Promise((res) => setTimeout(res, 2200))
      setSaving(false)
    }
  }

  async function cleanupStale(icrId: string) {
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.inventoryClosingPeriodCleanupStale, {
        method: 'POST', body: toFormBody({ icr_id: icrId }),
      })
      if (r.success) { toast.success(r.message); refresh() } else toast.error(r.message)
    } catch { toast.error('Gagal membersihkan run.') }
  }

  async function openHistory(run: RunRow) {
    setHistRun(run); setHistOpen(true); setHistData([]); setHistLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; results: HistRow[] }>(`${API.inventoryClosingPeriodHistory}?icr_id=${run.icr_id}`, { cache: 'no-store' })
      if (r.success) setHistData(r.results ?? [])
    } catch { /* ignore */ }
    finally { setHistLoading(false) }
  }

  const isClosingModal = runModal?.kind === 'closing'

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Closing / Average Cost' }]}
        title="Inventory Closing"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={(kode) => setSelectedCabang(kode)}
          />
        }
      />

      <Toolbar className="border-gray-300">
        <div className="flex items-center gap-1.5" style={{ zoom: '90%' }}>
          <span className="text-[12px] text-gray-500 whitespace-nowrap">Tipe</span>
          <div className="w-[150px]">
            <SmallSelect value={typeFilter} onChange={(v) => setTypeFilter(v)} options={TYPE_OPTS} />
          </div>
        </div>

        <ToolbarDivider />

        <Button size="sm" icon={<Calculator className="w-3.5 h-3.5" strokeWidth={2.5} />}
          onClick={() => openRunModal('recalc')} disabled={!selectedCabang} style={{ zoom: '90%' }}>
          Recalculate
        </Button>
        <Button size="sm" variant="outline" icon={<Lock className="w-3.5 h-3.5" strokeWidth={2.5} />}
          onClick={() => openRunModal('closing')} disabled={!selectedCabang} style={{ zoom: '90%' }}>
          Closing Inventory
        </Button>

        <ToolbarDivider />

        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={refresh}>
          <span className="hidden sm:inline">Refresh</span>
        </ToolbarGhostButton>
        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setAuditOpen(true)}>
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      {/* Info locked date + legend */}
      <div className="flex items-center justify-between px-1 py-1.5 text-[12px] flex-shrink-0 gap-4">
        <span className="text-gray-500">
          {locked
            ? <>Inventory cabang ini terkunci s/d <span className="font-medium text-amber-700">{formatDate(locked)}</span> (Closing). Recalculate/Reverse hanya untuk tanggal setelahnya.</>
            : selectedCabang ? 'Belum ada closing aktif — semua tanggal bisa di-recalculate.' : 'Pilih cabang untuk mulai.'}
        </span>
      </div>

      {/* Banner run nyangkut */}
      {stale.length > 0 && (
        <div className="flex-shrink-0 mb-2 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <div className="flex-1">
            Ada {stale.length} proses yang berhenti di tengah jalan (perubahan sudah dibatalkan otomatis). Bersihkan lalu jalankan ulang:
            <div className="mt-1 flex flex-wrap gap-2">
              {stale.map((s) => (
                <button key={s.icr_id} onClick={() => cleanupStale(s.icr_id)}
                  className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-0.5 hover:bg-amber-100">
                  <X className="w-3 h-3" /> Bersihkan {s.icr_voucher}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {loadingMore && (
        <div className="flex-shrink-0 text-center text-[11px] text-gray-400 py-1">Memuat aktivitas lebih lama...</div>
      )}
      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<RunRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.icr_id}
          onScroll={handleScroll}
          emptyMessage={selectedCabang ? 'Belum ada aktivitas recalculate / closing pada cabang ini.' : 'Pilih cabang untuk menampilkan riwayat.'}
          onRowClick={(r) => openHistory(r)}
          rowClassName={(r) => r.icr_status !== 'Active' ? 'opacity-60' : undefined}
          columns={[
            { key: 'icr_cutoff_date', header: 'Cut-off', className: 'w-[100px]', cell: (r) => <span className="tabular-nums text-gray-700">{formatDate(r.icr_cutoff_date)}</span> },
            { key: 'icr_voucher', header: 'Voucher', className: 'w-[150px]', cell: (r) => <span className="font-mono text-brand-600">{r.icr_voucher}</span> },
            {
              key: 'icr_type', header: 'Type', className: 'w-[120px]',
              cell: (r) => <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${r.icr_type === 'Closing' ? 'text-gray-700 bg-gray-100' : 'text-blue-600 bg-blue-50'}`}>{r.icr_type}</span>,
            },
            {
              key: 'executed', header: 'Executed', className: 'w-[170px]',
              cell: (r) => <span className="tabular-nums text-gray-600 text-xs">{formatDateTime(r.icr_executed_at)}<span className="text-gray-400"> · {r.icr_executed_by || '-'}</span></span>,
            },
            {
              key: 'icr_action_at', header: 'Date Updated', className: 'w-[170px]',
              cell: (r) => r.icr_action_at
                ? <span className="tabular-nums text-gray-600 text-xs">{formatDateTime(r.icr_action_at)}<span className="text-gray-400"> · {r.icr_action_by || '-'}</span></span>
                : <span className="text-gray-300">–</span>,
            },
            {
              key: 'produk', header: 'Produk / Ubah', className: 'w-[100px] text-right', align: 'right',
              cell: (r) => <span className="tabular-nums text-gray-600">{r.icr_produk_count} / <span className="font-semibold text-gray-900">{r.icr_change_count}</span></span>,
            },
            { key: 'ok', header: 'OK', className: 'w-[50px]', align: 'center', cell: (r) => r.icr_is_ok === 'Y' ? <Check className="w-3.5 h-3.5 text-green-600 inline" /> : <X className="w-3.5 h-3.5 text-red-500 inline" /> },
            { key: 'log', header: 'Log', className: 'w-[50px]', align: 'center', cell: (r) => r.icr_has_log === 'Y' ? <Check className="w-3.5 h-3.5 text-green-600 inline" /> : <span className="text-gray-300">–</span> },
            {
              key: 'icr_status', header: 'Status', className: 'w-[90px]', align: 'center',
              cell: (r) => <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${STATUS_BADGE[r.icr_status] ?? 'text-gray-600 bg-gray-100'}`}>{r.icr_status}</span>,
            },
            {
              key: '_aksi', header: 'Aksi', className: 'w-[130px]', align: 'center',
              cell: (r) => {
                if (r.can_reverse && canSpecial) {
                  return (
                    <button className="inline-flex items-center gap-1 text-[11px] text-red-600 hover:underline"
                      onClick={(e) => { e.stopPropagation(); setConfirmChecked(false); setActConfirm({ kind: 'reverse', run: r }) }}>
                      <RotateCcw className="w-3 h-3" /> Reverse
                    </button>
                  )
                }
                if (r.can_open && canSpecial) {
                  return (
                    <button className="inline-flex items-center gap-1 text-[11px] text-amber-600 hover:underline"
                      onClick={(e) => { e.stopPropagation(); setConfirmChecked(false); setActConfirm({ kind: 'open', run: r }) }}>
                      <Unlock className="w-3 h-3" /> Open Closing
                    </button>
                  )
                }
                return <span className="text-gray-300">–</span>
              },
            },
          ]}
        />
      </div>

      <div className="flex items-center justify-between px-3 py-1.5 border border-t-0 border-gray-200 rounded-b-lg bg-gray-50 text-[11px] text-gray-500 flex-shrink-0">
        <span>Menampilkan {data.length} dari {total} aktivitas{hasMore ? ' · scroll ke atas untuk memuat lebih lama' : ''}</span>
        <span className="text-gray-400">Urut kronologis — terbaru di paling bawah</span>
      </div>

      {/* Modal cut-off Recalculate / Closing */}
      <Modal
        open={!!runModal}
        onClose={() => { if (!saving) setRunModal(null) }}
        title={isClosingModal ? 'Closing Inventory' : 'Recalculate Average Cost'}
        subtitle={selectedCabangNama}
        width={460}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setRunModal(null)}>Batal</Button>
            <Button variant="primary" size="sm" onClick={runProcess} disabled={!cutoffDate || !confirmChecked}>
              {isClosingModal ? 'Proses Closing' : 'Proses Recalculate'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-3">
          <p className="text-[13px] text-gray-600 leading-relaxed">
            {isClosingModal
              ? 'Average cost dihitung ulang s/d tanggal cut-off, lalu inventory dikunci sampai tanggal itu (voucher ICV). Recalculate & Reverse tanggal ≤ cut-off tidak bisa lagi sebelum Open Closing.'
              : 'Average cost seluruh produk cabang ini dihitung ulang dari transaksi s/d tanggal cut-off.'}
          </p>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal Cut-off <span className="text-red-500">*</span></label>
            <DatePicker value={cutoffDate} onChange={setCutoffDate} placeholder="dd-mm-yyyy" />
            {locked && (
              <p className="mt-1 text-[11px] text-amber-600">Terkunci s/d {formatDate(locked)} — pilih tanggal setelahnya.</p>
            )}
          </div>
          <label className="flex items-start gap-2 text-[12px] text-gray-600 cursor-pointer select-none pt-1">
            <input type="checkbox" checked={confirmChecked} onChange={(e) => setConfirmChecked(e.target.checked)} className="mt-0.5 cursor-pointer" />
            <span>Saya yakin menjalankan {isClosingModal ? 'closing' : 'recalculate'} untuk cabang <b>{selectedCabangNama}</b> s/d <b>{formatDate(cutoffDate)}</b>.</span>
          </label>
        </div>
      </Modal>

      {/* ConfirmDialog reverse / open closing (dgn checkbox) */}
      <Modal
        open={!!actConfirm}
        onClose={() => setActConfirm(null)}
        title={actConfirm?.kind === 'reverse' ? 'Reverse Recalculate' : 'Open Closing'}
        width={460}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setActConfirm(null)}>Batal</Button>
            <Button variant="danger" size="sm" onClick={runAction} disabled={!confirmChecked}>
              {actConfirm?.kind === 'reverse' ? 'Reverse' : 'Open Closing'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-3">
          <p className="text-[13px] text-gray-600 leading-relaxed">
            {actConfirm?.kind === 'reverse'
              ? <>Batalkan run <b>{actConfirm.run.icr_voucher}</b>? Cost & stok semua produk dikembalikan ke keadaan sebelum run ini.</>
              : actConfirm?.kind === 'open'
                ? <>Buka kembali closing <b>{actConfirm.run.icr_voucher}</b> (cut-off {formatDate(actConfirm.run.icr_cutoff_date)})? Inventory tidak lagi terkunci di tanggal itu.</>
                : ''}
          </p>
          <label className="flex items-start gap-2 text-[12px] text-gray-600 cursor-pointer select-none">
            <input type="checkbox" checked={confirmChecked} onChange={(e) => setConfirmChecked(e.target.checked)} className="mt-0.5 cursor-pointer" />
            <span>Saya yakin dengan tindakan ini.</span>
          </label>
        </div>
      </Modal>

      {/* Modal detail perubahan cost */}
      <Modal
        open={histOpen}
        onClose={() => setHistOpen(false)}
        title="Detail Perubahan Cost"
        subtitle={histRun ? `${histRun.icr_voucher} · cut-off ${formatDate(histRun.icr_cutoff_date)}` : undefined}
        width={820}
        centered
        bodyPadding={false}
      >
        <div className="px-5 pt-4 pb-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
            <History className="w-3.5 h-3.5 text-brand-500" /> Produk yang cost-nya berubah pada run ini
          </div>
        </div>
        {histLoading && <div className="text-center text-gray-400 text-[12px] pb-6">Memuat...</div>}
        {!histLoading && histData.length === 0 && (
          <div className="text-center text-gray-400 text-[12px] pb-6">Tidak ada perubahan cost pada run ini.</div>
        )}
        {!histLoading && histData.length > 0 && (
          <div className="border-t border-gray-200 overflow-x-auto">
            <table className="w-full text-[12px] table-fixed">
              <colgroup>
                <col className="w-[130px]" /><col className="w-[120px]" /><col className="w-[120px]" /><col className="w-[90px]" /><col /><col className="w-[110px]" />
              </colgroup>
              <thead className="bg-gray-50/70">
                <tr className="text-left text-gray-500 text-[10px] uppercase tracking-wide">
                  <th className="px-3 py-1.5 font-semibold">Kode Produk</th>
                  <th className="px-3 py-1.5 font-semibold text-right">Cost Lama</th>
                  <th className="px-3 py-1.5 font-semibold text-right">Cost Baru</th>
                  <th className="px-3 py-1.5 font-semibold text-right">Stok</th>
                  <th className="px-3 py-1.5 font-semibold">Oleh</th>
                  <th className="px-3 py-1.5 font-semibold">Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {histData.map((h) => (
                  <tr key={h.iach_id}>
                    <td className="px-3 py-1.5 font-mono text-gray-700 truncate" title={h.iach_produk_kode}>{h.iach_produk_kode}</td>
                    <td className="px-3 py-1.5 tabular-nums text-gray-500 text-right">{fmtRp(h.iach_cost_old)}</td>
                    <td className="px-3 py-1.5 tabular-nums font-semibold text-gray-900 text-right">{fmtRp(h.iach_cost_new)}</td>
                    <td className="px-3 py-1.5 tabular-nums text-gray-600 text-right">{fmtQty(h.iach_stok)}</td>
                    <td className="px-3 py-1.5 text-gray-500 truncate" title={h.iach_createdby || '-'}>{h.iach_createdby || '-'}</td>
                    <td className="px-3 py-1.5 tabular-nums text-gray-500">{formatDateTime(h.iach_datecreated)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      <SavingOverlay open={saving} message={savingMsg} status={savingStatus} />

      <UserAuditTrailModal open={auditOpen} onClose={() => setAuditOpen(false)} modul="InventoryClosingPeriod" />
    </div>
  )
}
