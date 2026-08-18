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
import { SelectSearch } from '@/components/ui/select-search'
import { type Cabang } from '@/components/ui/cabang-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { usePagePerm } from '@/hooks/usePagePerm'

interface BankTransferRow {
  bt_id:             string
  bt_no:             string
  bt_tanggal:        string
  bt_from_account:   string
  bt_to_account:     string
  bt_amount:         string | number
  bt_fee:            string | number
  bt_fee_akun_kode:  string | null
  bt_keterangan:     string | null
  bt_ref:            string | null
  bt_cabang:         string | null
  bt_status:         string
  bt_created_by:     string | null
  bt_created_at:     string | null
  bt_posted_by:      string | null
  bt_posted_at:      string | null
  bt_reversed_by:    string | null
  bt_reversed_at:    string | null
  bt_reverse_reason: string | null
  from_nama:         string | null
  from_kode:         string | null
  to_nama:           string | null
  to_kode:           string | null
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

function today() { return new Date().toISOString().slice(0, 10) }

function fmtMoney(v: string | number | null | undefined): string {
  return (Number(v) || 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const EMPTY_FORM = {
  bt_id:            '',
  bt_tanggal:       today(),
  bt_from_account:  '',
  bt_to_account:    '',
  bt_amount:        '',
  bt_fee:           '',
  bt_fee_akun_kode: '',
  bt_keterangan:    '',
  bt_ref:           '',
}

export default function BankTransferPage() {
  const { canCreate, canUpdate, canDelete, canShow } = usePagePerm()
  const { user } = useAuth()

  const [data, setData]   = useState<BankTransferRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo]     = useState('')

  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: BankTransferRow } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)
  // Dokumen non-Draft dibuka read-only — semua input dikunci, tombol Simpan hilang.
  const [formReadOnly, setFormReadOnly] = useState(false)

  const [accountOpts, setAccountOpts] = useState<BankAccountOption[]>([])
  const [akunOpts, setAkunOpts]       = useState<AkunOption[]>([])

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [postRow, setPostRow]   = useState<BankTransferRow | null>(null)
  const [posting, setPosting]   = useState(false)

  const [reverseRow, setReverseRow]       = useState<BankTransferRow | null>(null)
  const [reverseReason, setReverseReason] = useState('')
  const [reversing, setReversing]         = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<BankTransferRow | null>(null)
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

  // Daftar rekening untuk dropdown From/To — ikut cabang yang sedang dipilih.
  useEffect(() => {
    if (!selectedCabang) return
    const q = selectedCabang !== ALL_CABANG ? `?cabang=${encodeURIComponent(selectedCabang)}` : ''
    apiFetch<{ success: boolean; results: BankAccountOption[] }>(`${API.bankAccountDropdown}${q}`)
      .then((r) => { if (r.success) setAccountOpts(r.results ?? []) })
      .catch(() => {})
  }, [selectedCabang])

  const searchAkun = useCallback((q: string) => {
    apiFetch<{ success: boolean; results: AkunOption[] }>(`${API.bankAccountAkunSearch}?query=${encodeURIComponent(q)}`)
      .then((r) => {
        if (r.success) setAkunOpts(r.results.map((a) => ({ value: a.akun_kode, label: `${a.akun_kode} — ${a.label}`, akun_kode: a.akun_kode })))
      })
      .catch(() => {})
  }, [])

  const fetchData = useCallback(async (sort: { field: string; dir: SortDir } | null) => {
    if (!selectedCabang) return
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = { start: String((page - 1) * limit), limit: String(limit) }
      if (search) body.query = search
      if (filterStatus) body.status = filterStatus
      if (selectedCabang !== ALL_CABANG) body.cabang = selectedCabang
      if (dateFrom) body.date_from = dateFrom
      if (dateTo)   body.date_to   = dateTo
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (sort) { body.sort_field = sort.field; body.sort_dir = sort.dir }
      const r = await apiFetch<{ success: boolean; total: number; results: BankTransferRow[] }>(
        API.bankTransferList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }, [page, limit, search, filterStatus, selectedCabang, dateFrom, dateTo])

  useEffect(() => { fetchData(sort) }, [fetchData, sort])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() {
    setSearchInput(''); setSearch(''); setFilterStatus('')
    setDateFrom(''); setDateTo(''); setPage(1)
  }

  function accountLabel(o: BankAccountOption) {
    return o.group_nama ? `${o.group_nama} — ${o.label}` : o.label
  }

  function openAdd() {
    setFormData({ ...EMPTY_FORM, bt_tanggal: today() })
    setFormReadOnly(false)
    setAkunOpts([])
    setAuditRow(null)
    setFormOpen(true)
  }

  function openRow(row: BankTransferRow) {
    setFormData({
      bt_id:            row.bt_id,
      bt_tanggal:       String(row.bt_tanggal ?? '').slice(0, 10),
      bt_from_account:  String(row.bt_from_account ?? ''),
      bt_to_account:    String(row.bt_to_account ?? ''),
      bt_amount:        row.bt_amount != null ? String(Number(row.bt_amount)) : '',
      bt_fee:           row.bt_fee != null && Number(row.bt_fee) !== 0 ? String(Number(row.bt_fee)) : '',
      bt_fee_akun_kode: row.bt_fee_akun_kode ?? '',
      bt_keterangan:    row.bt_keterangan ?? '',
      bt_ref:           row.bt_ref ?? '',
    })
    setFormReadOnly(row.bt_status !== 'Draft')
    setAkunOpts(row.bt_fee_akun_kode ? [{ value: row.bt_fee_akun_kode, label: row.bt_fee_akun_kode, akun_kode: row.bt_fee_akun_kode }] : [])
    setAuditRow(row)
    setFormOpen(true)
    setCtxMenu(null)
  }

  async function handleSave() {
    const amount = Number(formData.bt_amount) || 0
    const fee    = Number(formData.bt_fee) || 0

    if (!formData.bt_tanggal)                          { toast.error('Tanggal wajib diisi.'); return }
    if (!formData.bt_from_account)                     { toast.error('Rekening sumber wajib dipilih.'); return }
    if (!formData.bt_to_account)                       { toast.error('Rekening tujuan wajib dipilih.'); return }
    if (formData.bt_from_account === formData.bt_to_account) { toast.error('Rekening sumber & tujuan tidak boleh sama.'); return }
    if (amount <= 0)                                   { toast.error('Jumlah transfer harus lebih besar dari 0.'); return }
    if (fee < 0)                                       { toast.error('Biaya transfer tidak boleh negatif.'); return }
    if (fee > 0 && !formData.bt_fee_akun_kode)         { toast.error('Akun biaya wajib dipilih bila ada biaya transfer.'); return }

    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string; warning?: string }>(API.bankTransferSave, {
        method: 'POST',
        body: toFormBody({
          bt_id:            formData.bt_id,
          bt_tanggal:       formData.bt_tanggal,
          bt_from_account:  formData.bt_from_account,
          bt_to_account:    formData.bt_to_account,
          bt_amount:        String(amount),
          bt_fee:           String(fee),
          bt_fee_akun_kode: fee > 0 ? formData.bt_fee_akun_kode : '',
          bt_keterangan:    formData.bt_keterangan.trim(),
          bt_ref:           formData.bt_ref.trim(),
        }),
      })
      if (r.success) {
        toast.success(r.message)
        // Peringatan batas kredit / overdraft — informatif, dokumen tetap tersimpan.
        if (r.warning) toast.warning(r.warning, { duration: 10000 })
        setFormOpen(false)
        fetchData(sort)
      } else toast.error(r.message)
    } catch {
      toast.error('Gagal menyimpan data.')
    } finally {
      setFormSaving(false)
    }
  }

  function promptDelete(ids: string[]) { setDeleteIds(ids); setDeleteConfirm(true); setCtxMenu(null) }

  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.bankTransferDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) { toast.success(r.message); setSelectedIds(new Set()); fetchData(sort) }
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
      const r = await apiFetch<{ success: boolean; message: string }>(API.bankTransferPost, {
        method: 'POST', body: toFormBody({ bt_id: postRow.bt_id }),
      })
      if (r.success) { toast.success(r.message); setPostRow(null); fetchData(sort) }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal posting bank transfer.')
    } finally {
      setPosting(false)
    }
  }

  async function handleReverse() {
    if (!reverseRow) return
    if (!reverseReason.trim()) { toast.error('Alasan reverse wajib diisi.'); return }
    setReversing(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.bankTransferReverse, {
        method: 'POST', body: toFormBody({ bt_id: reverseRow.bt_id, reason: reverseReason.trim() }),
      })
      if (r.success) { toast.success(r.message); setReverseRow(null); setReverseReason(''); fetchData(sort) }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal reverse bank transfer.')
    } finally {
      setReversing(false)
    }
  }

  // Hanya Draft yang bisa dihapus — backend menolak sisanya, jadi checkbox non-Draft dikunci.
  const draftIds = data.filter((r) => r.bt_status === 'Draft').map((r) => r.bt_id)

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

  const feeNum = Number(formData.bt_fee) || 0

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Bank Transfer' }]}
        title="Bank Transfer"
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

        <ToolbarDivider />

        <div className="flex items-center gap-1.5" style={{ zoom: '90%' }}>
          <span className="text-[12px] text-gray-500 hidden sm:inline">Tanggal</span>
          <DatePicker value={dateFrom} onChange={(v) => { setDateFrom(v); setPage(1) }} placeholder="Dari" className="w-[130px]" />
          <span className="text-[12px] text-gray-400">s/d</span>
          <DatePicker value={dateTo} onChange={(v) => { setDateTo(v); setPage(1) }} placeholder="Sampai" className="w-[130px]" />
        </div>

        <ToolbarDivider />

        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari no. / keterangan / ref / rekening..." />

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
        <DataTable<BankTransferRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.bt_id}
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
            ? ctxMenu.row.bt_id === r.bt_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.bt_id) ? 'bg-blue-50' : undefined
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
                <input type="checkbox" checked={selectedIds.has(r.bt_id)}
                  disabled={r.bt_status !== 'Draft'}
                  title={r.bt_status !== 'Draft' ? 'Hanya dokumen Draft yang bisa dihapus' : undefined}
                  onChange={() => toggleSelect(r.bt_id)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer disabled:cursor-not-allowed disabled:opacity-30" />
              ),
            },
            {
              key: 'bt_no', header: 'No. Transfer', sortable: true, className: 'w-[150px]',
              cell: (r) => (
                <button type="button" className="font-mono font-medium text-brand-600 hover:underline text-left" onClick={() => openRow(r)}>
                  {r.bt_no}
                </button>
              ),
            },
            {
              key: 'bt_tanggal', header: 'Tanggal', sortable: true, className: 'w-[95px]',
              cell: (r) => <span className="text-gray-700">{formatDate(r.bt_tanggal)}</span>,
            },
            {
              key: 'from_nama', header: 'Dari Rekening', className: 'w-[190px]',
              cell: (r) => (
                <span className="text-gray-700 truncate">
                  {r.from_kode && <span className="font-mono text-gray-400 text-[11px]">{r.from_kode} · </span>}
                  {r.from_nama || '-'}
                </span>
              ),
            },
            {
              key: 'to_nama', header: 'Ke Rekening', className: 'w-[190px]',
              cell: (r) => (
                <span className="text-gray-700 truncate">
                  {r.to_kode && <span className="font-mono text-gray-400 text-[11px]">{r.to_kode} · </span>}
                  {r.to_nama || '-'}
                </span>
              ),
            },
            {
              key: 'bt_amount', header: 'Jumlah', align: 'right', className: 'w-[130px]',
              cell: (r) => <span className="font-google-sans tabular-nums text-gray-800">{fmtMoney(r.bt_amount)}</span>,
            },
            {
              key: 'bt_fee', header: 'Biaya', align: 'right', className: 'w-[110px]',
              cell: (r) => (
                <span className={cn('font-google-sans tabular-nums', Number(r.bt_fee) > 0 ? 'text-gray-700' : 'text-gray-300')}>
                  {fmtMoney(r.bt_fee)}
                </span>
              ),
            },
            {
              key: 'bt_status', header: 'Status', align: 'center', className: 'w-[90px]',
              cell: (r) => (
                <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', STATUS_BADGE[r.bt_status] ?? 'bg-gray-100 text-gray-600')}>
                  {r.bt_status}
                </span>
              ),
            },
            {
              key: '_posted', header: 'Diproses Oleh', className: 'w-[180px]',
              cell: (r) => {
                if (r.bt_status === 'Reversed') {
                  return (
                    <span className="text-gray-500 truncate" title={r.bt_reverse_reason ?? undefined}>
                      {r.bt_reversed_by || '-'}
                      {r.bt_reversed_at && <span className="text-gray-400"> · {formatDateTime(r.bt_reversed_at)}</span>}
                    </span>
                  )
                }
                if (r.bt_status === 'Posted') {
                  return (
                    <span className="text-gray-500 truncate">
                      {r.bt_posted_by || '-'}
                      {r.bt_posted_at && <span className="text-gray-400"> · {formatDateTime(r.bt_posted_at)}</span>}
                    </span>
                  )
                }
                return <span className="text-gray-400 truncate">{r.bt_created_by || '-'}</span>
              },
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading}
        onPageChange={setPage} onRefresh={() => fetchData(sort)} />

      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[190px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            {ctxMenu.row.bt_status === 'Draft' ? (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openRow(ctxMenu.row)}>
                <Pencil className="w-3.5 h-3.5 text-gray-500" /> Edit
              </button>
            ) : (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openRow(ctxMenu.row)}>
                <Eye className="w-3.5 h-3.5 text-gray-500" /> Lihat Detail
              </button>
            )}

            {ctxMenu.row.bt_status === 'Draft' && canShow && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-green-50 text-green-700 text-left"
                onClick={() => { setPostRow(ctxMenu.row); setCtxMenu(null) }}>
                <Send className="w-3.5 h-3.5" /> Post
              </button>
            )}

            {ctxMenu.row.bt_status === 'Posted' && canShow && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-amber-50 text-amber-700 text-left"
                onClick={() => { setReverseRow(ctxMenu.row); setReverseReason(''); setCtxMenu(null) }}>
                <Undo2 className="w-3.5 h-3.5" /> Reverse
              </button>
            )}

            {ctxMenu.row.bt_status === 'Draft' && canDelete && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left"
                onClick={() => promptDelete([ctxMenu.row.bt_id])}>
                <Trash2 className="w-3.5 h-3.5" /> Hapus
              </button>
            )}
          </div>
        </>
      )}

      {/* Add / Edit / View Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formReadOnly ? 'Detail Bank Transfer' : formData.bt_id ? 'Edit Bank Transfer' : 'Tambah Bank Transfer'}
        width={520}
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
                disabled={formSaving || !(formData.bt_id ? canUpdate : canCreate)}
                title={(formData.bt_id ? canUpdate : canCreate) ? undefined : `Butuh hak akses ${formData.bt_id ? 'Update (U)' : 'Create (C)'} pada menu ini.`}>
                {formSaving ? 'Menyimpan...' : 'Simpan'}
              </Button>
            )}
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          {formReadOnly && (
            <div className="rounded-md bg-gray-50 border border-gray-200 px-3 py-2 text-[11px] text-gray-500">
              Dokumen sudah di-post/reverse — hanya bisa dilihat.
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal <span className="text-red-500">*</span></label>
            <DatePicker value={formData.bt_tanggal} onChange={(v) => setFormData((f) => ({ ...f, bt_tanggal: v }))} disabled={formReadOnly} />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Dari Rekening <span className="text-red-500">*</span></label>
            <SelectSearch
              value={formData.bt_from_account}
              options={accountOpts.map((o) => ({ value: o.value, label: accountLabel(o), code: o.account_kode ?? undefined, sublabel: o.account_no_rek ?? undefined }))}
              onChange={(v) => setFormData((f) => ({ ...f, bt_from_account: v }))}
              disabled={formReadOnly}
              placeholder="Pilih rekening sumber..."
              searchPlaceholder="Ketik nama / kode rekening..."
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Ke Rekening <span className="text-red-500">*</span></label>
            <SelectSearch
              value={formData.bt_to_account}
              options={accountOpts.map((o) => ({ value: o.value, label: accountLabel(o), code: o.account_kode ?? undefined, sublabel: o.account_no_rek ?? undefined }))}
              onChange={(v) => setFormData((f) => ({ ...f, bt_to_account: v }))}
              disabled={formReadOnly}
              placeholder="Pilih rekening tujuan..."
              searchPlaceholder="Ketik nama / kode rekening..."
            />
            {formData.bt_from_account && formData.bt_from_account === formData.bt_to_account && (
              <p className="mt-1 text-[11px] text-red-500">Rekening sumber & tujuan tidak boleh sama.</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Jumlah Transfer <span className="text-red-500">*</span></label>
              <Input type="number" min={0} step="0.01" value={formData.bt_amount} disabled={formReadOnly}
                onChange={(e) => setFormData((f) => ({ ...f, bt_amount: e.target.value }))}
                className="text-right" placeholder="0" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Biaya Transfer</label>
              <Input type="number" min={0} step="0.01" value={formData.bt_fee} disabled={formReadOnly}
                onChange={(e) => setFormData((f) => ({ ...f, bt_fee: e.target.value }))}
                className="text-right" placeholder="0" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Akun Biaya {feeNum > 0 && <span className="text-red-500">*</span>}
            </label>
            <SelectSearch
              value={formData.bt_fee_akun_kode}
              options={akunOpts}
              onChange={(v) => setFormData((f) => ({ ...f, bt_fee_akun_kode: v }))}
              onSearch={searchAkun}
              disabled={formReadOnly || feeNum <= 0}
              placeholder={feeNum > 0 ? 'Cari kode / nama akun...' : 'Isi biaya transfer dulu'}
              searchPlaceholder="Ketik kode / nama akun..."
            />
            <p className="mt-1 text-[11px] text-gray-400">Akun beban tempat biaya transfer dibukukan (Dr biaya / Cr rekening sumber).</p>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
            <Input value={formData.bt_keterangan} disabled={formReadOnly}
              onChange={(e) => setFormData((f) => ({ ...f, bt_keterangan: e.target.value }))} placeholder="Opsional" />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">No. Referensi</label>
            <Input value={formData.bt_ref} disabled={formReadOnly}
              onChange={(e) => setFormData((f) => ({ ...f, bt_ref: e.target.value }))} placeholder="Opsional — no. bukti bank" />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Bank Transfer"
        message={`Yakin ingin menghapus ${deleteIds.length} bank transfer? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      <ConfirmDialog
        open={!!postRow}
        onClose={() => setPostRow(null)}
        onConfirm={handlePost}
        title="Post Bank Transfer"
        message={postRow
          ? `Post ${postRow.bt_no} sebesar ${fmtMoney(postRow.bt_amount)}? Jurnal akan dibukukan dan dokumen tidak bisa diubah lagi.`
          : ''}
        confirmText="Post"
        loading={posting}
      />

      {/* Reverse — alasan wajib, dipakai backend sebagai keterangan jurnal balik. */}
      <Modal
        open={!!reverseRow}
        onClose={() => { setReverseRow(null); setReverseReason('') }}
        title="Reverse Bank Transfer"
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
            Jurnal <span className="font-mono font-medium text-gray-800">{reverseRow?.bt_no}</span> sebesar{' '}
            <span className="font-medium text-gray-800">{fmtMoney(reverseRow?.bt_amount)}</span> akan dibalik.
          </p>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Alasan Reverse <span className="text-red-500">*</span></label>
            <textarea
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              rows={3}
              placeholder="Jelaskan alasan pembatalan transfer ini..."
              className="w-full px-3 py-2 border border-gray-300 rounded-md text-theme-sm text-gray-700 outline-none resize-none hover:border-brand-400 focus:border-brand-400"
            />
          </div>
        </div>
      </Modal>

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Bank Transfer"
          refLabel={auditRow.bt_no}
          endpoint={`${API.bankTransferAuditTrail}?no=${encodeURIComponent(auditRow.bt_no)}`}
        />
      )}

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="BankTransfer" />
    </div>
  )
}
