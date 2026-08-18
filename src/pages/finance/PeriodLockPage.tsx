import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Lock, LockOpen, RefreshCw, History, ChevronDown, Check } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { SmallSelect } from '@/components/ui/small-select'
import { type Cabang } from '@/components/ui/cabang-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { usePagePerm } from '@/hooks/usePagePerm'

// ─── PeriodLockPage ──────────────────────────────────────────────────────────
// Admin UI utk period_lock (E6, ala AX "Ledger calendar period"). Enforcement
// server-side sudah ada di PeriodLockTrait (lihat PeriodLock.php) — halaman ini
// murni CRUD Tutup/Buka Kembali periode.

interface PeriodLockRow {
  lock_id:           number
  lock_cabang:        string
  lock_periode:        string
  lock_status:         'Open' | 'Closed'
  lock_keterangan:     string | null
  lock_closed_by:      string | null
  lock_closed_at:      string | null
  lock_reopened_by:    string | null
  lock_reopened_at:    string | null
}

interface ApiResponse { success: boolean; total: number; results: PeriodLockRow[] }
interface CabangListResponse { success: boolean; results: Cabang[] }

const ALL_CABANG = 'ALL'

function fmtDateTime(v: string | null): string {
  if (!v) return '-'
  const d = new Date(v.replace(' ', 'T'))
  if (isNaN(d.getTime())) return v
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const EMPTY_CLOSE_FORM = { cabang: '', periode: '', keterangan: '' }

export default function PeriodLockPage() {
  const { canCreate, canUpdate } = usePagePerm()
  const { user } = useAuth()

  const [data, setData]   = useState<PeriodLockRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Filter cabang (VIEWING — beda konsep dari lock_cabang='ALL' di form Tutup Periode).
  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState<string>('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  const [closeFormOpen, setCloseFormOpen] = useState(false)
  const [closeForm, setCloseForm]         = useState(EMPTY_CLOSE_FORM)
  const [closeSaving, setCloseSaving]     = useState(false)
  // Backend menolak tutup periode kalau ada dokumen Draft yg tanggalnya jatuh
  // di periode itu (dokumen jadi mati — tidak bisa di-Post lagi setelah
  // periode Closed) — user harus lihat peringatannya dulu sebelum force=Y.
  const [forceCloseConfirm, setForceCloseConfirm] = useState(false)
  const [forceCloseMessage, setForceCloseMessage] = useState('')

  const [reopenRow, setReopenRow]         = useState<PeriodLockRow | null>(null)
  const [reopenReason, setReopenReason]   = useState('')
  const [reopening, setReopening]         = useState(false)

  const [auditRow, setAuditRow]               = useState<PeriodLockRow | null>(null)
  const [auditOpen, setAuditOpen]             = useState(false)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  const tableContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const rows = calcPageLimit(h)
      setLimit((prev) => {
        if (prev === rows) return prev
        setPage(1)
        return rows
      })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Load cabang list (admin → semua; non-admin → cabang miliknya) — pola sama BankAccountsPage.
  useEffect(() => {
    if (!user) return
    setSelectedCabang(ALL_CABANG)
    if (user.user_groupid === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then((r) => setCabangList((r.results ?? []).filter((c) => c.cabang_kode !== 'ALL')))
        .catch(() => {})
    } else {
      apiFetch<CabangListResponse>(API.cabangList)
        .then((res) => { if (res.success) setCabangList(res.results ?? []) })
        .catch(() => {})
    }
  }, [user])

  useEffect(() => {
    if (!cabangOpen) return
    function handler(e: MouseEvent) {
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [cabangOpen])

  const fetchData = useCallback(async (pg: number, cab: string, lim: number) => {
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim) }
      if (cab && cab !== ALL_CABANG) body.cabang = cab
      const r = await apiFetch<ApiResponse>(API.periodLockList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchData(page, selectedCabang, limit) }, [fetchData, page, selectedCabang, limit])

  function handleSelectCabang(kode: string) { setSelectedCabang(kode); setCabangOpen(false); setPage(1) }

  function openCloseForm() {
    setCloseForm({ ...EMPTY_CLOSE_FORM, cabang: selectedCabang !== ALL_CABANG ? selectedCabang : '' })
    setCloseFormOpen(true)
  }

  async function handleCloseSave(force = false) {
    if (!closeForm.cabang) { toast.error('Cabang wajib dipilih.'); return }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(closeForm.periode)) { toast.error('Periode wajib format YYYY-MM.'); return }

    setCloseSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string; requires_force?: boolean }>(API.periodLockClose, {
        method: 'POST',
        body: toFormBody({
          cabang:     closeForm.cabang,
          periode:    closeForm.periode,
          keterangan: closeForm.keterangan.trim(),
          force:      force ? 'Y' : '',
        }),
      })
      if (r.success) {
        toast.success(r.message)
        setCloseFormOpen(false)
        setForceCloseConfirm(false)
        fetchData(page, selectedCabang, limit)
      } else if (r.requires_force) {
        // Backend menemukan dokumen Draft di periode ini — tampilkan peringatan,
        // user harus konfirmasi eksplisit sebelum kita kirim ulang dgn force=Y.
        setForceCloseMessage(r.message)
        setForceCloseConfirm(true)
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menutup periode.')
    } finally {
      setCloseSaving(false)
    }
  }

  function promptReopen(row: PeriodLockRow) {
    setReopenRow(row)
    setReopenReason('')
  }

  async function handleReopen() {
    if (!reopenRow) return
    if (!reopenReason.trim()) { toast.error('Alasan buka kembali wajib diisi.'); return }
    setReopening(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.periodLockReopen, {
        method: 'POST',
        body: toFormBody({ lock_id: String(reopenRow.lock_id), reason: reopenReason.trim() }),
      })
      if (r.success) { toast.success(r.message); setReopenRow(null); fetchData(page, selectedCabang, limit) }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal membuka kembali periode.')
    } finally {
      setReopening(false)
    }
  }

  // Month picker sederhana — dua SmallSelect (Tahun/Bulan) menghindari kebutuhan
  // komponen date-range baru, cocok dgn konvensi form input di codebase ini.
  const [closeYear, closeMonth] = closeForm.periode ? closeForm.periode.split('-') : ['', '']
  const currentYear = new Date().getFullYear()
  const yearOpts = Array.from({ length: 6 }, (_, i) => String(currentYear - 3 + i)).map((y) => ({ value: y, label: y }))
  const monthOpts = Array.from({ length: 12 }, (_, i) => {
    const m = String(i + 1).padStart(2, '0')
    return { value: m, label: new Date(2000, i, 1).toLocaleString('id-ID', { month: 'long' }) }
  })
  function setCloseYear(y: string) { setCloseForm((f) => ({ ...f, periode: `${y}-${closeMonth || '01'}` })) }
  function setCloseMonth(m: string) { setCloseForm((f) => ({ ...f, periode: `${closeYear || String(currentYear)}-${m}` })) }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Period Lock' }]}
        title="Period Lock"
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
            <span className="hidden sm:inline">Cabang :</span>
            <button
              type="button"
              onClick={() => setCabangOpen((v) => !v)}
              className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors"
            >
              <span className="truncate">
                {selectedCabang === ALL_CABANG ? 'Semua Cabang' : (cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama || selectedCabang)}
              </span>
              <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                <button
                  type="button"
                  onClick={() => handleSelectCabang(ALL_CABANG)}
                  className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                    selectedCabang === ALL_CABANG ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}
                >
                  <span className="flex-1 truncate">Semua Cabang</span>
                  {selectedCabang === ALL_CABANG && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                </button>
                {cabangList.map((c) => {
                  const active = c.cabang_kode === selectedCabang
                  return (
                    <button
                      key={c.cabang_id}
                      type="button"
                      onClick={() => handleSelectCabang(c.cabang_kode)}
                      className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                        active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}
                    >
                      <span className="flex-1 truncate">
                        {c.cabang_nama}<span className="text-gray-400 font-normal"> - {c.cabang_kode}</span>
                      </span>
                      {active && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        }
      />

      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Lock className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openCloseForm} style={{ zoom: '90%' }}>
            Tutup Periode
          </Button>
        )}

        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={() => fetchData(page, selectedCabang, limit)}>
          <span className="hidden sm:inline">Refresh</span>
        </ToolbarGhostButton>

        <div className="flex-1" />

        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}>
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      {/* Table */}
      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<PeriodLockRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.lock_id}
          columns={[
            {
              key: 'lock_periode',
              header: 'Periode',
              className: 'w-[110px]',
              cell: (r) => <span className="font-mono font-medium text-gray-800">{r.lock_periode}</span>,
            },
            {
              key: 'lock_cabang',
              header: 'Cabang',
              className: 'w-[150px]',
              cell: (r) => (
                <span className="text-gray-700">
                  {r.lock_cabang === 'ALL'
                    ? <span className="font-medium">Semua Cabang</span>
                    : <span className="font-mono">{r.lock_cabang}</span>}
                </span>
              ),
            },
            {
              key: 'lock_status',
              header: 'Status',
              className: 'w-[100px]',
              cell: (r) => (
                <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium',
                  r.lock_status === 'Open' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700')}>
                  {r.lock_status}
                </span>
              ),
            },
            {
              key: 'lock_keterangan',
              header: 'Keterangan',
              cell: (r) => <span className="text-gray-600 truncate">{r.lock_keterangan || '-'}</span>,
            },
            {
              key: 'lock_closed_by',
              header: 'Ditutup',
              className: 'w-[170px]',
              cell: (r) => r.lock_closed_by ? (
                <div className="leading-tight">
                  <div className="text-gray-700">{r.lock_closed_by}</div>
                  <div className="text-[11px] text-gray-400">{fmtDateTime(r.lock_closed_at)}</div>
                </div>
              ) : <span className="text-gray-300">-</span>,
            },
            {
              key: 'lock_reopened_by',
              header: 'Dibuka Kembali',
              className: 'w-[170px]',
              cell: (r) => r.lock_reopened_by ? (
                <div className="leading-tight">
                  <div className="text-gray-700">{r.lock_reopened_by}</div>
                  <div className="text-[11px] text-gray-400">{fmtDateTime(r.lock_reopened_at)}</div>
                </div>
              ) : <span className="text-gray-300">-</span>,
            },
            {
              key: '_actions',
              header: '',
              className: 'w-[130px]',
              align: 'center',
              cell: (r) => (
                <div className="flex items-center justify-center gap-1">
                  {r.lock_status === 'Closed' && canUpdate && (
                    <button type="button"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-amber-700 hover:bg-amber-100"
                      onClick={() => promptReopen(r)}>
                      <LockOpen className="w-3.5 h-3.5" /> Buka Kembali
                    </button>
                  )}
                  <button type="button" className="p-1 rounded hover:bg-gray-100 text-gray-400" title="Riwayat"
                    onClick={() => { setAuditRow(r); setAuditOpen(true) }}>
                    <History className="w-3.5 h-3.5" />
                  </button>
                </div>
              ),
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading}
        onPageChange={setPage} onRefresh={() => fetchData(page, selectedCabang, limit)} />

      {/* Tutup Periode */}
      <Modal
        open={closeFormOpen}
        onClose={() => setCloseFormOpen(false)}
        title="Tutup Periode"
        width={420}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setCloseFormOpen(false)} disabled={closeSaving}>Batal</Button>
            <Button variant="primary" size="sm" onClick={() => handleCloseSave(false)}
              disabled={closeSaving || !canCreate}
              title={canCreate ? undefined : 'Butuh hak akses Create (C) pada menu ini.'}>
              {closeSaving ? 'Menyimpan...' : 'Tutup Periode'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Cabang <span className="text-red-500">*</span></label>
            <SmallSelect
              value={closeForm.cabang}
              onChange={(v) => setCloseForm((f) => ({ ...f, cabang: v }))}
              options={[
                { value: 'ALL', label: 'ALL — Semua Cabang' },
                ...cabangList.map((c) => ({ value: c.cabang_kode, label: `${c.cabang_kode} — ${c.cabang_nama}` })),
              ]}
              placeholder="— Pilih cabang —"
            />
            <p className="mt-1 text-[11px] text-gray-400">
              "ALL — Semua Cabang" mengunci periode ini untuk SELURUH cabang sekaligus (beda dari filter tampilan di atas).
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Periode <span className="text-red-500">*</span></label>
            <div className="grid grid-cols-2 gap-2">
              <SmallSelect value={closeMonth} onChange={setCloseMonth} options={monthOpts} placeholder="Bulan" />
              <SmallSelect value={closeYear} onChange={setCloseYear} options={yearOpts} placeholder="Tahun" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
            <Input value={closeForm.keterangan} onChange={(e) => setCloseForm((f) => ({ ...f, keterangan: e.target.value }))} placeholder="Opsional" />
          </div>
        </div>
      </Modal>

      {/* Buka Kembali */}
      <ConfirmDialog
        open={reopenRow !== null}
        onClose={() => setReopenRow(null)}
        onConfirm={handleReopen}
        title={reopenRow ? `Buka Kembali Periode ${reopenRow.lock_periode}` : 'Buka Kembali Periode'}
        message={
          <div className="flex flex-col gap-2">
            <p>
              Membuka kembali periode {reopenRow?.lock_periode} ({reopenRow?.lock_cabang === 'ALL' ? 'Semua Cabang' : reopenRow?.lock_cabang}) akan
              mengizinkan posting baru ke buku besar untuk periode ini.
            </p>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Alasan Buka Kembali <span className="text-red-500">*</span></label>
              <textarea
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                rows={3}
                className="w-full text-[13px] border border-gray-300 rounded-md px-2.5 py-1.5 outline-none focus:border-brand-400 resize-none"
                placeholder="Contoh: ada koreksi jurnal susulan, dll."
              />
            </div>
          </div>
        }
        confirmText="Buka Kembali"
        variant="danger"
        confirmDisabled={!reopenReason.trim()}
        loading={reopening}
      />

      <ConfirmDialog
        open={forceCloseConfirm}
        onClose={() => setForceCloseConfirm(false)}
        onConfirm={() => handleCloseSave(true)}
        title="Ada Dokumen Draft di Periode Ini"
        message={forceCloseMessage}
        confirmText="Tutup Paksa"
        variant="danger"
        loading={closeSaving}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Period Lock"
          refLabel={`${auditRow.lock_periode} (${auditRow.lock_cabang})`}
          endpoint={`${API.periodLockAuditTrail}?periode=${auditRow.lock_periode}`}
        />
      )}

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="PeriodLock" />
    </div>
  )
}
