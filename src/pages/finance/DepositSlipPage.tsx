import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, Trash2, Pencil, History, ChevronDown, Check, Send, Undo2, Eye } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { DatePicker } from '@/components/ui/date-picker'
import { SmallSelect } from '@/components/ui/small-select'
import { SelectSearch } from '@/components/ui/select-search'
import { type Cabang } from '@/components/ui/cabang-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { usePagePerm } from '@/hooks/usePagePerm'

interface DepositSlipRow {
  ds_id:             string
  ds_no:             string
  ds_tanggal:        string
  ds_account_id:     string
  ds_total:          string | number
  ds_offset_akun:    string | null
  ds_keterangan:     string | null
  ds_cabang:         string | null
  ds_status:         string
  ds_created_by:     string | null
  ds_posted_by:      string | null
  ds_posted_at:      string | null
  ds_reversed_by:    string | null
  ds_reversed_at:    string | null
  ds_reverse_reason: string | null
  account_nama:      string | null
  account_kode:      string | null
  account_no_rek:    string | null
  group_nama:        string | null
}

interface DepositSlipLineRow {
  dsl_id:         string
  dsl_ds_id:      string
  dsl_tipe:       string
  dsl_amount:     string | number
  dsl_cheque_no:  string | null
  dsl_bank_asal:  string | null
  dsl_akun_kode:  string | null
  dsl_keterangan: string | null
  akun_nama:      string | null
}

interface BankAccountOption {
  value:             string
  label:             string
  group_nama:        string | null
  account_kode:      string | null
  account_no_rek:    string | null
  account_akun_kode: string | null
  account_cabang:    string | null
}

interface AkunOption { value: string; label: string; akun_kode: string }
interface CabangListResponse { success: boolean; results: Cabang[] }

/** Baris grid di form — `key` hanya identitas React, tidak dikirim ke server. */
interface FormLine {
  key:        number
  tipe:       string
  amount:     string
  cheque_no:  string
  bank_asal:  string
  akun_kode:  string
  akunOpts:   AkunOption[]
  keterangan: string
}

const ALL_CABANG = 'ALL'

const STATUS_BADGE: Record<string, string> = {
  Draft:    'bg-amber-100 text-amber-700',
  Posted:   'bg-green-100 text-green-700',
  Reversed: 'bg-red-100 text-red-600',
}

const STATUS_OPTS = [
  { value: '',         label: 'Semua Status' },
  { value: 'Draft',    label: 'Draft' },
  { value: 'Posted',   label: 'Posted' },
  { value: 'Reversed', label: 'Reversed' },
]

const TIPE_OPTS = [
  { value: 'Cash',     label: 'Cash' },
  { value: 'Cheque',   label: 'Cheque' },
  { value: 'Transfer', label: 'Transfer' },
  { value: 'Other',    label: 'Other' },
]

const LINE_GRID_COLS = '110px 130px 130px 130px 1fr 1fr 32px'

function today() { return new Date().toISOString().slice(0, 10) }

function fmtMoney(v: string | number | null | undefined): string {
  return (Number(v) || 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const cellCls = 'h-8 w-full px-2 text-[12px] text-gray-700 bg-white outline-none border border-gray-200 rounded focus:border-brand-400 disabled:bg-gray-50 disabled:text-gray-400'

export default function DepositSlipPage() {
  const { canCreate, canUpdate, canDelete, canShow } = usePagePerm()
  const { user } = useAuth()

  const [data, setData]   = useState<DepositSlipRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [filterAccount, setFilterAccount] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo]     = useState('')

  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: DepositSlipRow } | null>(null)

  const [formOpen, setFormOpen]         = useState(false)
  const [formSaving, setFormSaving]     = useState(false)
  const [formLoading, setFormLoading]   = useState(false)
  const [formReadOnly, setFormReadOnly] = useState(false)
  const [formId, setFormId]             = useState('')
  const [formTanggal, setFormTanggal]   = useState(today())
  const [formAccountId, setFormAccountId] = useState('')
  const [formOffsetAkun, setFormOffsetAkun] = useState('')
  const [formOffsetOpts, setFormOffsetOpts] = useState<AkunOption[]>([])
  const [formKeterangan, setFormKeterangan] = useState('')
  const [formLines, setFormLines]           = useState<FormLine[]>([])
  const lineKeyRef = useRef(0)

  const [accountOpts, setAccountOpts] = useState<BankAccountOption[]>([])

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [postRow, setPostRow] = useState<DepositSlipRow | null>(null)
  const [posting, setPosting] = useState(false)

  const [reverseRow, setReverseRow]       = useState<DepositSlipRow | null>(null)
  const [reverseReason, setReverseReason] = useState('')
  const [reversing, setReversing]         = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<DepositSlipRow | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  const tableContainerRef = useRef<HTMLDivElement>(null)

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

  useEffect(() => {
    if (!ctxMenu) return
    function close() { setCtxMenu(null) }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setCtxMenu(null) }
    document.addEventListener('mousedown', close)
    document.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [ctxMenu])

  useEffect(() => {
    if (!user) return
    setSelectedCabang(user.user_cabang)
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

  useEffect(() => {
    if (!selectedCabang) return
    const q = selectedCabang !== ALL_CABANG ? `?cabang=${encodeURIComponent(selectedCabang)}` : ''
    apiFetch<{ success: boolean; results: BankAccountOption[] }>(`${API.bankAccountDropdown}${q}`)
      .then((r) => { if (r.success) setAccountOpts(r.results ?? []) })
      .catch(() => {})
  }, [selectedCabang])

  const fetchAkun = useCallback(async (q: string): Promise<AkunOption[]> => {
    try {
      const r = await apiFetch<{ success: boolean; results: AkunOption[] }>(
        `${API.bankAccountAkunSearch}?query=${encodeURIComponent(q)}`)
      if (!r.success) return []
      return r.results.map((a) => ({ value: a.akun_kode, label: `${a.akun_kode} — ${a.label}`, akun_kode: a.akun_kode }))
    } catch { return [] }
  }, [])

  const fetchData = useCallback(async () => {
    if (!selectedCabang) return
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = { start: String((page - 1) * limit), limit: String(limit) }
      if (search) body.query = search
      if (filterStatus) body.status = filterStatus
      if (filterAccount) body.account_id = filterAccount
      if (selectedCabang !== ALL_CABANG) body.cabang = selectedCabang
      if (dateFrom) body.date_from = dateFrom
      if (dateTo)   body.date_to   = dateTo
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (sort) { body.sort_field = sort.field; body.sort_dir = sort.dir }
      const r = await apiFetch<{ success: boolean; total: number; results: DepositSlipRow[] }>(
        API.depositSlipList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }, [page, limit, search, filterStatus, filterAccount, selectedCabang, dateFrom, dateTo, sort])

  useEffect(() => { fetchData() }, [fetchData])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() {
    setSearchInput(''); setSearch(''); setFilterStatus(''); setFilterAccount('')
    setDateFrom(''); setDateTo(''); setPage(1)
  }

  function accountLabel(o: BankAccountOption) {
    return o.group_nama ? `${o.group_nama} — ${o.label}` : o.label
  }

  function newLine(): FormLine {
    return { key: ++lineKeyRef.current, tipe: 'Cash', amount: '', cheque_no: '', bank_asal: '', akun_kode: '', akunOpts: [], keterangan: '' }
  }

  function openAdd() {
    setFormId('')
    setFormTanggal(today())
    setFormAccountId('')
    setFormOffsetAkun('')
    setFormOffsetOpts([])
    setFormKeterangan('')
    setFormLines([newLine()])
    setFormReadOnly(false)
    setAuditRow(null)
    setFormOpen(true)
  }

  // Lines tidak ikut endpoint list — buka detail dulu supaya grid terisi.
  async function openRow(row: DepositSlipRow) {
    setCtxMenu(null)
    setFormLoading(true)
    setFormOpen(true)
    setAuditRow(row)
    setFormReadOnly(row.ds_status !== 'Draft')
    try {
      const r = await apiFetch<{ success: boolean; header: DepositSlipRow & { account_akun_kode?: string | null }; lines: DepositSlipLineRow[]; message?: string }>(
        `${API.depositSlipDetail}?ds_id=${encodeURIComponent(row.ds_id)}`)
      if (!r.success) { toast.error(r.message ?? 'Gagal memuat detail.'); setFormOpen(false); return }

      const h = r.header
      setFormId(String(h.ds_id))
      setFormTanggal(String(h.ds_tanggal ?? '').slice(0, 10))
      setFormAccountId(String(h.ds_account_id ?? ''))
      setFormOffsetAkun(h.ds_offset_akun ?? '')
      setFormOffsetOpts(h.ds_offset_akun ? [{ value: h.ds_offset_akun, label: h.ds_offset_akun, akun_kode: h.ds_offset_akun }] : [])
      setFormKeterangan(h.ds_keterangan ?? '')
      setFormLines((r.lines ?? []).map((l) => ({
        key:        ++lineKeyRef.current,
        tipe:       l.dsl_tipe || 'Cash',
        amount:     l.dsl_amount != null ? String(Number(l.dsl_amount)) : '',
        cheque_no:  l.dsl_cheque_no ?? '',
        bank_asal:  l.dsl_bank_asal ?? '',
        akun_kode:  l.dsl_akun_kode ?? '',
        akunOpts:   l.dsl_akun_kode
          ? [{ value: l.dsl_akun_kode, label: l.akun_nama ? `${l.dsl_akun_kode} — ${l.akun_nama}` : l.dsl_akun_kode, akun_kode: l.dsl_akun_kode }]
          : [],
        keterangan: l.dsl_keterangan ?? '',
      })))
    } catch {
      toast.error('Gagal memuat detail.')
      setFormOpen(false)
    } finally {
      setFormLoading(false)
    }
  }

  function patchLine(idx: number, patch: Partial<FormLine>) {
    setFormLines((prev) => {
      const next = [...prev]
      next[idx] = { ...next[idx], ...patch }
      return next
    })
  }

  const linesTotal = formLines.reduce((s, l) => s + (Number(l.amount) || 0), 0)

  async function handleSave() {
    if (!formTanggal)   { toast.error('Tanggal wajib diisi.'); return }
    if (!formAccountId) { toast.error('Rekening tujuan wajib dipilih.'); return }

    const filled = formLines.filter((l) => (Number(l.amount) || 0) > 0)
    if (filled.length === 0) { toast.error('Minimal 1 baris dgn nominal > 0.'); return }

    // Cerminan aturan backend: tiap baris butuh akun lawan, entah dari barisnya
    // sendiri atau dari offset header.
    if (!formOffsetAkun) {
      const idx = filled.findIndex((l) => !l.akun_kode)
      if (idx >= 0) {
        toast.error(`Baris ${idx + 1}: akun lawan wajib diisi (atau isi akun offset di header).`)
        return
      }
    }

    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.depositSlipSave, {
        method: 'POST',
        body: toFormBody({
          ds_id:          formId,
          ds_tanggal:     formTanggal,
          ds_account_id:  formAccountId,
          ds_offset_akun: formOffsetAkun,
          ds_keterangan:  formKeterangan.trim(),
          lines: JSON.stringify(filled.map((l) => ({
            tipe:       l.tipe,
            amount:     Number(l.amount) || 0,
            cheque_no:  l.tipe === 'Cheque' ? l.cheque_no.trim() : '',
            bank_asal:  l.tipe === 'Cheque' ? l.bank_asal.trim() : '',
            akun_kode:  l.akun_kode,
            keterangan: l.keterangan.trim(),
          }))),
        }),
      })
      if (r.success) { toast.success(r.message); setFormOpen(false); fetchData() }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal menyimpan deposit slip.')
    } finally {
      setFormSaving(false)
    }
  }

  function promptDelete(ids: string[]) { setDeleteIds(ids); setDeleteConfirm(true); setCtxMenu(null) }

  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.depositSlipDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) { toast.success(r.message); setSelectedIds(new Set()); fetchData() }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal menghapus data.')
    } finally {
      setDeleting(false)
      setDeleteConfirm(false)
    }
  }

  async function handlePost() {
    if (!postRow) return
    setPosting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.depositSlipPost, {
        method: 'POST', body: toFormBody({ ds_id: postRow.ds_id }),
      })
      if (r.success) { toast.success(r.message); setPostRow(null); fetchData() }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal posting deposit slip.')
    } finally {
      setPosting(false)
    }
  }

  async function handleReverse() {
    if (!reverseRow) return
    if (!reverseReason.trim()) { toast.error('Alasan reverse wajib diisi.'); return }
    setReversing(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.depositSlipReverse, {
        method: 'POST', body: toFormBody({ ds_id: reverseRow.ds_id, reason: reverseReason.trim() }),
      })
      if (r.success) { toast.success(r.message); setReverseRow(null); setReverseReason(''); fetchData() }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal reverse deposit slip.')
    } finally {
      setReversing(false)
    }
  }

  const draftIds = data.filter((r) => r.ds_status === 'Draft').map((r) => r.ds_id)

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id); else n.add(id)
      return n
    })
  }
  function toggleSelectAll() {
    if (selectedIds.size === draftIds.length && draftIds.length > 0) setSelectedIds(new Set())
    else setSelectedIds(new Set(draftIds))
  }
  const allSelected  = draftIds.length > 0 && selectedIds.size === draftIds.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < draftIds.length

  const selectedCabangNama = selectedCabang === ALL_CABANG
    ? 'Semua Cabang'
    : (cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama || selectedCabang)

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Deposit Slip' }]}
        title="Deposit Slip"
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
            <span className="hidden sm:inline">Cabang :</span>
            <button
              type="button"
              onClick={() => setCabangOpen((v) => !v)}
              className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors"
            >
              <span className="truncate">{selectedCabangNama}</span>
              <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                <button
                  type="button"
                  onClick={() => { setSelectedCabang(ALL_CABANG); setCabangOpen(false); setPage(1) }}
                  className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                    selectedCabang === ALL_CABANG ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}
                >
                  <span className="flex-1 truncate">Semua Cabang</span>
                  {selectedCabang === ALL_CABANG && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                </button>
                {cabangList.map((c) => {
                  const active = c.cabang_kode === selectedCabang
                  return (
                    <button key={c.cabang_id} type="button"
                      onClick={() => { setSelectedCabang(c.cabang_kode); setCabangOpen(false); setPage(1) }}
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
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAdd} style={{ zoom: '90%' }}>
            Baru
          </Button>
        )}

        {canDelete && (
          <Button size="sm" variant="danger" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
            disabled={selectedIds.size === 0} onClick={() => promptDelete(Array.from(selectedIds))} style={{ zoom: '90%' }}>
            Hapus{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </Button>
        )}

        <ToolbarDivider />

        <select
          value={filterStatus}
          onChange={(e) => { setFilterStatus(e.target.value); setPage(1) }}
          style={{ zoom: '90%' }}
          className="h-8 px-2 border border-gray-300 rounded text-[12px] bg-white text-gray-700 outline-none hover:border-brand-400 focus:border-brand-400"
        >
          {STATUS_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>

        <div style={{ zoom: '90%' }} className="w-[190px]">
          <SmallSelect
            value={filterAccount}
            onChange={(v) => { setFilterAccount(v); setPage(1) }}
            options={accountOpts.map((o) => ({ value: o.value, label: accountLabel(o) }))}
            placeholder="— Semua Rekening —"
          />
        </div>

        <ToolbarDivider />

        <div className="flex items-center gap-1.5" style={{ zoom: '90%' }}>
          <span className="text-[12px] text-gray-500 hidden sm:inline">Tanggal</span>
          <DatePicker value={dateFrom} onChange={(v) => { setDateFrom(v); setPage(1) }} placeholder="Dari" className="w-[130px]" />
          <span className="text-[12px] text-gray-400">s/d</span>
          <DatePicker value={dateTo} onChange={(v) => { setDateTo(v); setPage(1) }} placeholder="Sampai" className="w-[130px]" />
        </div>

        <ToolbarDivider />

        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari no. slip / keterangan / rekening..." />

        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />

        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>

        <ToolbarDivider />

        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}>
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<DepositSlipRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.ds_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            const menuW = 190, menuH = 150
            const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
            const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            setCtxMenu({ x, y, row })
          }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.ds_id === r.ds_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.ds_id) ? 'bg-blue-50' : undefined
          }
          columns={[
            {
              key: '_check',
              header: (
                <input type="checkbox" checked={allSelected}
                  ref={(el) => { if (el) el.indeterminate = someSelected }}
                  onChange={toggleSelectAll} className="cursor-pointer" />
              ),
              className: 'w-[36px]',
              align: 'center',
              cell: (r) => (
                <input type="checkbox" checked={selectedIds.has(r.ds_id)}
                  disabled={r.ds_status !== 'Draft'}
                  title={r.ds_status !== 'Draft' ? 'Hanya dokumen Draft yang bisa dihapus' : undefined}
                  onChange={() => toggleSelect(r.ds_id)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer disabled:cursor-not-allowed disabled:opacity-30" />
              ),
            },
            {
              key: 'ds_no', header: 'No. Slip', sortable: true, className: 'w-[150px]',
              cell: (r) => (
                <button type="button" className="font-mono font-medium text-brand-600 hover:underline text-left" onClick={() => openRow(r)}>
                  {r.ds_no}
                </button>
              ),
            },
            {
              key: 'ds_tanggal', header: 'Tanggal', sortable: true, className: 'w-[95px]',
              cell: (r) => <span className="text-gray-700">{formatDate(r.ds_tanggal)}</span>,
            },
            {
              key: 'account_nama', header: 'Rekening Tujuan',
              cell: (r) => (
                <span className="text-gray-700 truncate">
                  {r.group_nama && <span className="font-medium">{r.group_nama} · </span>}
                  {r.account_nama || '-'}
                  {r.account_no_rek && <span className="text-gray-400 text-[11px]"> · {r.account_no_rek}</span>}
                </span>
              ),
            },
            {
              key: 'ds_total', header: 'Total Setoran', align: 'right', className: 'w-[140px]',
              cell: (r) => <span className="font-google-sans tabular-nums text-gray-800">{fmtMoney(r.ds_total)}</span>,
            },
            {
              key: 'ds_status', header: 'Status', align: 'center', className: 'w-[90px]',
              cell: (r) => (
                <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', STATUS_BADGE[r.ds_status] ?? 'bg-gray-100 text-gray-600')}>
                  {r.ds_status}
                </span>
              ),
            },
            {
              key: '_posted', header: 'Diproses Oleh', className: 'w-[180px]',
              cell: (r) => {
                if (r.ds_status === 'Reversed') {
                  return (
                    <span className="text-gray-500 truncate" title={r.ds_reverse_reason ?? undefined}>
                      {r.ds_reversed_by || '-'}
                      {r.ds_reversed_at && <span className="text-gray-400"> · {formatDateTime(r.ds_reversed_at)}</span>}
                    </span>
                  )
                }
                if (r.ds_status === 'Posted') {
                  return (
                    <span className="text-gray-500 truncate">
                      {r.ds_posted_by || '-'}
                      {r.ds_posted_at && <span className="text-gray-400"> · {formatDateTime(r.ds_posted_at)}</span>}
                    </span>
                  )
                }
                return <span className="text-gray-400 truncate">{r.ds_created_by || '-'}</span>
              },
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading}
        onPageChange={setPage} onRefresh={fetchData} />

      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[190px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            {ctxMenu.row.ds_status === 'Draft' ? (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openRow(ctxMenu.row)}>
                <Pencil className="w-3.5 h-3.5 text-gray-500" /> Edit
              </button>
            ) : (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openRow(ctxMenu.row)}>
                <Eye className="w-3.5 h-3.5 text-gray-500" /> Lihat Detail
              </button>
            )}

            {ctxMenu.row.ds_status === 'Draft' && canShow && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-green-50 text-green-700 text-left"
                onClick={() => { setPostRow(ctxMenu.row); setCtxMenu(null) }}>
                <Send className="w-3.5 h-3.5" /> Post
              </button>
            )}

            {ctxMenu.row.ds_status === 'Posted' && canShow && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-amber-50 text-amber-700 text-left"
                onClick={() => { setReverseRow(ctxMenu.row); setReverseReason(''); setCtxMenu(null) }}>
                <Undo2 className="w-3.5 h-3.5" /> Reverse
              </button>
            )}

            {ctxMenu.row.ds_status === 'Draft' && canDelete && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left"
                onClick={() => promptDelete([ctxMenu.row.ds_id])}>
                <Trash2 className="w-3.5 h-3.5" /> Hapus
              </button>
            )}
          </div>
        </>
      )}

      {/* Master-detail form: header + grid baris setoran */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formReadOnly ? 'Detail Deposit Slip' : formId ? 'Edit Deposit Slip' : 'Tambah Deposit Slip'}
        width={980}
        centered
        bodyPadding
        headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>
              {formReadOnly ? 'Tutup' : 'Batal'}
            </Button>
            {!formReadOnly && (
              <Button variant="primary" size="sm" onClick={handleSave}
                disabled={formSaving || formLoading || !(formId ? canUpdate : canCreate)}
                title={(formId ? canUpdate : canCreate) ? undefined : `Butuh hak akses ${formId ? 'Update (U)' : 'Create (C)'} pada menu ini.`}>
                {formSaving ? 'Menyimpan...' : 'Simpan'}
              </Button>
            )}
          </div>
        }
      >
        {formLoading ? (
          <div className="px-5 py-10 text-center text-theme-sm text-gray-400">Memuat...</div>
        ) : (
          <div className="px-5 py-4 flex flex-col gap-4">
            {formReadOnly && (
              <div className="rounded-md bg-gray-50 border border-gray-200 px-3 py-2 text-[11px] text-gray-500">
                Dokumen sudah di-post/reverse — hanya bisa dilihat.
              </div>
            )}

            {/* Header */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal <span className="text-red-500">*</span></label>
                <DatePicker value={formTanggal} onChange={setFormTanggal} disabled={formReadOnly} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Rekening Tujuan <span className="text-red-500">*</span></label>
                <SmallSelect
                  value={formAccountId}
                  onChange={setFormAccountId}
                  options={accountOpts.map((o) => ({ value: o.value, label: accountLabel(o), sublabel: o.account_no_rek ?? undefined }))}
                  disabled={formReadOnly}
                  placeholder="— Pilih rekening —"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Akun Lawan (default)</label>
                <SelectSearch
                  value={formOffsetAkun}
                  options={formOffsetOpts}
                  onChange={setFormOffsetAkun}
                  onSearch={(q) => { fetchAkun(q).then(setFormOffsetOpts) }}
                  disabled={formReadOnly}
                  placeholder="Cari kode / nama akun..."
                  searchPlaceholder="Ketik kode / nama akun..."
                />
                <p className="mt-1 text-[11px] text-gray-400">Dipakai oleh baris yang tidak mengisi akun sendiri.</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
                <Input value={formKeterangan} disabled={formReadOnly}
                  onChange={(e) => setFormKeterangan(e.target.value)} placeholder="Opsional" />
              </div>
            </div>

            {/* Line grid */}
            <div className="border border-gray-200 rounded-md overflow-hidden">
              <div className="flex items-center justify-between px-3 py-2 bg-gray-50 border-b border-gray-200">
                <span className="text-xs font-semibold text-gray-700">Baris Setoran</span>
                {!formReadOnly && (
                  <Button size="sm" variant="outline" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
                    onClick={() => setFormLines((prev) => [...prev, newLine()])} style={{ zoom: '90%' }}>
                    Tambah Baris
                  </Button>
                )}
              </div>

              <div className="overflow-x-auto">
                <div className="min-w-[860px]">
                  <div className="grid gap-1.5 px-3 py-1.5 bg-gray-50/60 border-b border-gray-200 text-[11px] font-medium text-gray-500"
                    style={{ gridTemplateColumns: LINE_GRID_COLS }}>
                    <span>Tipe</span>
                    <span className="text-right">Nominal</span>
                    <span>No. Cek</span>
                    <span>Bank Asal</span>
                    <span>Akun Lawan</span>
                    <span>Keterangan</span>
                    <span />
                  </div>

                  <div className="max-h-[280px] overflow-y-auto scrollbar-thin">
                    {formLines.length === 0 ? (
                      <div className="px-3 py-6 text-center text-theme-sm text-gray-400">Belum ada baris setoran.</div>
                    ) : formLines.map((l, idx) => {
                      const isCheque = l.tipe === 'Cheque'
                      return (
                        <div key={l.key} className="grid gap-1.5 px-3 py-1.5 border-b border-gray-100 items-center"
                          style={{ gridTemplateColumns: LINE_GRID_COLS }}>
                          <SmallSelect value={l.tipe} onChange={(v) => patchLine(idx, { tipe: v })}
                            options={TIPE_OPTS} disabled={formReadOnly} panelClassName="z-[100030]" />

                          <input type="number" min={0} step="0.01" value={l.amount} disabled={formReadOnly}
                            onChange={(e) => patchLine(idx, { amount: e.target.value })}
                            placeholder="0" className={cn(cellCls, 'text-right font-google-sans')} />

                          <input type="text" value={l.cheque_no} disabled={formReadOnly || !isCheque}
                            onChange={(e) => patchLine(idx, { cheque_no: e.target.value })}
                            placeholder={isCheque ? 'No. cek' : '—'} className={cellCls} />

                          <input type="text" value={l.bank_asal} disabled={formReadOnly || !isCheque}
                            onChange={(e) => patchLine(idx, { bank_asal: e.target.value })}
                            placeholder={isCheque ? 'Bank penerbit' : '—'} className={cellCls} />

                          <SelectSearch
                            value={l.akun_kode}
                            options={l.akunOpts}
                            onChange={(v) => patchLine(idx, { akun_kode: v })}
                            onSearch={(q) => { fetchAkun(q).then((opts) => patchLine(idx, { akunOpts: opts })) }}
                            disabled={formReadOnly}
                            clearable
                            placeholder="ikut akun lawan default"
                            searchPlaceholder="Ketik kode / nama akun..."
                            panelWidth={280}
                          />

                          <input type="text" value={l.keterangan} disabled={formReadOnly}
                            onChange={(e) => patchLine(idx, { keterangan: e.target.value })}
                            placeholder="Opsional" className={cellCls} />

                          {!formReadOnly ? (
                            <button type="button" title="Hapus baris"
                              onClick={() => setFormLines((prev) => prev.filter((_, i) => i !== idx))}
                              className="h-8 w-8 flex items-center justify-center rounded text-red-500 hover:bg-red-50">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ) : <span />}
                        </div>
                      )
                    })}
                  </div>

                  <div className="grid gap-1.5 px-3 py-2 bg-gray-50 border-t border-gray-200 items-center"
                    style={{ gridTemplateColumns: LINE_GRID_COLS }}>
                    <span className="text-xs font-semibold text-gray-600">Total</span>
                    <span className="text-right text-[13px] font-semibold text-gray-800 font-google-sans tabular-nums">
                      {fmtMoney(linesTotal)}
                    </span>
                    <span className="col-span-5" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Deposit Slip"
        message={`Yakin ingin menghapus ${deleteIds.length} deposit slip? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      <ConfirmDialog
        open={!!postRow}
        onClose={() => setPostRow(null)}
        onConfirm={handlePost}
        title="Post Deposit Slip"
        message={postRow
          ? `Post ${postRow.ds_no} sebesar ${fmtMoney(postRow.ds_total)}? Jurnal akan dibukukan dan baris bertipe Cheque akan ditandai cair.`
          : ''}
        confirmText="Post"
        loading={posting}
      />

      <Modal
        open={!!reverseRow}
        onClose={() => { setReverseRow(null); setReverseReason('') }}
        title="Reverse Deposit Slip"
        width={440}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => { setReverseRow(null); setReverseReason('') }} disabled={reversing}>Batal</Button>
            <Button variant="danger" size="sm" onClick={handleReverse} disabled={reversing || !reverseReason.trim()}>
              {reversing ? 'Memproses...' : 'Reverse'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-3">
          <p className="text-theme-sm text-gray-600">
            Jurnal <span className="font-mono font-medium text-gray-800">{reverseRow?.ds_no}</span> sebesar{' '}
            <span className="font-medium text-gray-800">{fmtMoney(reverseRow?.ds_total)}</span> akan dibalik, dan cek yang
            sempat ditandai cair oleh slip ini dikembalikan ke status Issued.
          </p>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Alasan Reverse <span className="text-red-500">*</span></label>
            <textarea
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              rows={3}
              placeholder="Jelaskan alasan pembatalan setoran ini..."
              className="w-full px-3 py-2 border border-gray-300 rounded-md text-theme-sm text-gray-700 outline-none resize-none hover:border-brand-400 focus:border-brand-400"
            />
          </div>
        </div>
      </Modal>

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Deposit Slip"
          refLabel={auditRow.ds_no}
          endpoint={`${API.depositSlipAuditTrail}?no=${encodeURIComponent(auditRow.ds_no)}`}
        />
      )}

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="DepositSlip" />
    </div>
  )
}
