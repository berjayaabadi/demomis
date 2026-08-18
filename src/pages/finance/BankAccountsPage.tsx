import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, Trash2, Pencil, History, ChevronDown, Check, Landmark, Eye } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { SmallSelect } from '@/components/ui/small-select'
import { SelectSearch } from '@/components/ui/select-search'
import { type Cabang } from '@/components/ui/cabang-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { usePagePerm } from '@/hooks/usePagePerm'

interface BankAccountRow {
  account_id:         string
  account_group_id:   string
  account_kode:        string
  account_nama:        string
  account_no_rek:      string | null
  account_atas_nama:   string | null
  account_cabang:      string | null
  account_akun_kode:   string | null
  account_aktif:       string
  group_kode:          string | null
  group_nama:          string | null
  akun_nama:           string | null
  cabang_nama:          string | null
  // Detail bank & kontak (A9) + batas kredit (A10) — opsional, hanya terisi
  // bila endpoint list sudah menyertakan kolomnya.
  account_bank_cabang?:    string | null
  account_alamat?:         string | null
  account_kota?:           string | null
  account_telepon?:        string | null
  account_email?:          string | null
  account_cp_nama?:        string | null
  account_cp_telepon?:     string | null
  account_swift?:          string | null
  account_credit_limit?:   string | number | null
  account_limit_warning?:  string | null
}

interface BankGroupRow {
  group_id:          string
  group_kode:        string
  group_nama:        string
  group_keterangan:  string | null
  group_aktif:       string
  group_creator:      string | null
  group_date_create:  string | null
}

interface ApiResponse { success: boolean; total: number; results: BankAccountRow[] }
interface GroupApiResponse { success: boolean; total: number; results: BankGroupRow[] }
interface GroupDropdownOption { value: string; label: string; group_kode: string }
interface AkunOption { value: string; label: string; akun_kode: string }
interface CabangListResponse { success: boolean; results: Cabang[] }

const ALL_CABANG = 'ALL'

const EMPTY_FORM = {
  account_id:        '',
  account_group_id:  '',
  account_kode:       '',
  account_nama:       '',
  account_no_rek:     '',
  account_atas_nama:  '',
  account_cabang:     '',
  account_akun_kode:  '',
  account_aktif:      'Aktif',
  account_bank_cabang:   '',
  account_alamat:        '',
  account_kota:          '',
  account_telepon:       '',
  account_email:         '',
  account_cp_nama:       '',
  account_cp_telepon:    '',
  account_swift:         '',
  account_credit_limit:  '0',
  account_limit_warning: 'Y',
}

const EMPTY_GROUP_FORM = {
  group_id:          '',
  group_kode:        '',
  group_nama:        '',
  group_keterangan:  '',
  group_aktif:       'Aktif',
}

/** Seksi collapsible di dalam modal — form bank account sudah 18 field,
 *  dikelompokkan supaya yang jarang dipakai tidak ikut memanjangkan layar. */
function FormSection({ title, subtitle, open, onToggle, children }: {
  title: string; subtitle?: string; open: boolean; onToggle: () => void; children: React.ReactNode
}) {
  return (
    <div className="border border-gray-200 rounded-md overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-gray-50 hover:bg-gray-100 transition-colors text-left"
      >
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-gray-700">{title}</span>
          {subtitle && <span className="block text-[11px] text-gray-400 truncate">{subtitle}</span>}
        </span>
        <ChevronDown className={cn('w-3.5 h-3.5 text-gray-500 transition-transform flex-shrink-0', open && 'rotate-180')} />
      </button>
      {open && <div className="px-3 py-3 flex flex-col gap-3 border-t border-gray-200">{children}</div>}
    </div>
  )
}

export default function BankAccountsPage() {
  const { canCreate, canUpdate, canDelete } = usePagePerm()
  const { user } = useAuth()
  const navigate = useNavigate()

  const [data, setData]   = useState<BankAccountRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')

  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState<string>('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: BankAccountRow } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)

  const [groupOpts, setGroupOpts] = useState<GroupDropdownOption[]>([])
  const [akunOpts, setAkunOpts]   = useState<AkunOption[]>([])
  const [openSection, setOpenSection] = useState<{ rek: boolean; kontak: boolean; limit: boolean }>(
    { rek: true, kontak: false, limit: false })

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<BankAccountRow | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  // Manage Bank Groups (nested modal — simple list + inline add/edit form)
  const [groupMgrOpen, setGroupMgrOpen]         = useState(false)
  const [groupRows, setGroupRows]               = useState<BankGroupRow[]>([])
  const [groupRowsLoading, setGroupRowsLoading] = useState(false)
  const [groupFormOpen, setGroupFormOpen]       = useState(false)
  const [groupFormData, setGroupFormData]       = useState(EMPTY_GROUP_FORM)
  const [groupFormSaving, setGroupFormSaving]   = useState(false)
  const [groupDeleteConfirm, setGroupDeleteConfirm] = useState(false)
  const [groupDeleteId, setGroupDeleteId]           = useState<string | null>(null)
  const [groupDeleting, setGroupDeleting]           = useState(false)

  const tableContainerRef = useRef<HTMLDivElement>(null)

  // Dynamic page limit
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

  // Close ctx menu on outside click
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

  // Load cabang list (admin → semua; non-admin → cabang miliknya).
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

  // Load bank group dropdown (utk form Bank Account)
  const loadGroupOpts = useCallback(() => {
    apiFetch<{ success: boolean; results: GroupDropdownOption[] }>(API.bankGroupDropdown)
      .then((r) => { if (r.success) setGroupOpts(r.results ?? []) })
      .catch(() => {})
  }, [])
  useEffect(() => { loadGroupOpts() }, [loadGroupOpts])

  // Close cabang dropdown on outside click
  useEffect(() => {
    if (!cabangOpen) return
    function handler(e: MouseEvent) {
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [cabangOpen])

  const searchAkun = useCallback((q: string) => {
    apiFetch<{ success: boolean; results: AkunOption[] }>(`${API.bankAccountAkunSearch}?query=${encodeURIComponent(q)}`)
      .then(r => { if (r.success) setAkunOpts(r.results.map(a => ({ value: a.akun_kode, label: `${a.akun_kode} — ${a.label}`, akun_kode: a.akun_kode }))) })
      .catch(() => {})
  }, [])

  const fetchData = useCallback(async (
    pg: number, cab: string, q: string, lim: number,
    srt: { field: string; dir: SortDir } | null = null,
  ) => {
    if (!cab) return
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim) }
      if (q) body.query = q
      if (cab && cab !== ALL_CABANG) body.cabang = cab
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir ?? 'asc' }
      const r = await apiFetch<ApiResponse>(API.bankAccountList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchData(page, selectedCabang, search, limit, sort) }, [fetchData, page, selectedCabang, search, limit, sort])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setPage(1) }

  function handleSelectCabang(kode: string) { setSelectedCabang(kode); setCabangOpen(false); setPage(1) }

  function openAdd() {
    setFormData({ ...EMPTY_FORM, account_cabang: selectedCabang !== ALL_CABANG ? selectedCabang : '' })
    setAkunOpts([])
    setAuditRow(null)
    setFormOpen(true)
  }

  function openEdit(row: BankAccountRow) {
    setFormData({
      account_id:        row.account_id,
      account_group_id:  row.account_group_id ?? '',
      account_kode:       row.account_kode,
      account_nama:       row.account_nama,
      account_no_rek:     row.account_no_rek ?? '',
      account_atas_nama:  row.account_atas_nama ?? '',
      account_cabang:     row.account_cabang ?? '',
      account_akun_kode:  row.account_akun_kode ?? '',
      account_aktif:      row.account_aktif || 'Aktif',
      account_bank_cabang:   row.account_bank_cabang ?? '',
      account_alamat:        row.account_alamat ?? '',
      account_kota:          row.account_kota ?? '',
      account_telepon:       row.account_telepon ?? '',
      account_email:         row.account_email ?? '',
      account_cp_nama:       row.account_cp_nama ?? '',
      account_cp_telepon:    row.account_cp_telepon ?? '',
      account_swift:         row.account_swift ?? '',
      account_credit_limit:  row.account_credit_limit != null ? String(Number(row.account_credit_limit)) : '0',
      account_limit_warning: row.account_limit_warning === 'N' ? 'N' : 'Y',
    })
    setAkunOpts(row.account_akun_kode
      ? [{ value: row.account_akun_kode, label: `${row.account_akun_kode} — ${row.akun_nama ?? ''}`, akun_kode: row.account_akun_kode }]
      : [])
    setAuditRow(row)
    setFormOpen(true)
    setCtxMenu(null)
  }

  async function handleSave() {
    if (!formData.account_group_id) { toast.error('Bank group wajib dipilih.'); return }
    if (!formData.account_kode.trim()) { toast.error('Kode rekening wajib diisi.'); return }
    if (!formData.account_nama.trim()) { toast.error('Nama rekening wajib diisi.'); return }

    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.bankAccountSave, {
        method: 'POST',
        body: toFormBody({
          account_id:        formData.account_id,
          account_group_id:  formData.account_group_id,
          account_kode:       formData.account_kode.trim().toUpperCase(),
          account_nama:       formData.account_nama.trim(),
          account_no_rek:     formData.account_no_rek.trim(),
          account_atas_nama:  formData.account_atas_nama.trim(),
          account_cabang:     formData.account_cabang,
          account_akun_kode:  formData.account_akun_kode,
          account_aktif:      formData.account_aktif,
          account_bank_cabang:   formData.account_bank_cabang.trim(),
          account_alamat:        formData.account_alamat.trim(),
          account_kota:          formData.account_kota.trim(),
          account_telepon:       formData.account_telepon.trim(),
          account_email:         formData.account_email.trim(),
          account_cp_nama:       formData.account_cp_nama.trim(),
          account_cp_telepon:    formData.account_cp_telepon.trim(),
          account_swift:         formData.account_swift.trim().toUpperCase(),
          account_credit_limit:  String(Number(formData.account_credit_limit) || 0),
          account_limit_warning: formData.account_limit_warning,
        }),
      })
      if (r.success) { toast.success(r.message); setFormOpen(false); fetchData(page, selectedCabang, search, limit, sort) }
      else toast.error(r.message)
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
      const r = await apiFetch<{ success: boolean; message: string }>(API.bankAccountDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) { toast.success(r.message); setSelectedIds(new Set()); fetchData(page, selectedCabang, search, limit, sort) }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal menghapus data.')
    } finally {
      setDeleting(false)
      setDeleteConfirm(false)
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  function toggleSelectAll() {
    if (selectedIds.size === data.length && data.length > 0) setSelectedIds(new Set())
    else setSelectedIds(new Set(data.map((r) => r.account_id)))
  }

  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  // ── Bank Group management (nested modal) ──────────────────────────────
  const fetchGroupRows = useCallback(async () => {
    setGroupRowsLoading(true)
    try {
      const r = await apiFetch<GroupApiResponse>(API.bankGroupList, {
        method: 'POST', body: toFormBody({ start: '0', limit: '500' }),
      })
      if (r.success) setGroupRows(r.results ?? [])
    } catch {
      toast.error('Gagal memuat bank group.')
    } finally {
      setGroupRowsLoading(false)
    }
  }, [])

  function openGroupMgr() {
    setGroupMgrOpen(true)
    fetchGroupRows()
  }

  function openGroupAdd() {
    setGroupFormData(EMPTY_GROUP_FORM)
    setGroupFormOpen(true)
  }

  function openGroupEdit(row: BankGroupRow) {
    setGroupFormData({
      group_id:          row.group_id,
      group_kode:        row.group_kode,
      group_nama:        row.group_nama,
      group_keterangan:  row.group_keterangan ?? '',
      group_aktif:       row.group_aktif || 'Aktif',
    })
    setGroupFormOpen(true)
  }

  async function handleGroupSave() {
    if (!groupFormData.group_kode.trim()) { toast.error('Kode bank wajib diisi.'); return }
    if (!groupFormData.group_nama.trim()) { toast.error('Nama bank wajib diisi.'); return }
    setGroupFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.bankGroupSave, {
        method: 'POST',
        body: toFormBody({
          group_id:          groupFormData.group_id,
          group_kode:        groupFormData.group_kode.trim().toUpperCase(),
          group_nama:        groupFormData.group_nama.trim(),
          group_keterangan:  groupFormData.group_keterangan.trim(),
          group_aktif:       groupFormData.group_aktif,
        }),
      })
      if (r.success) {
        toast.success(r.message)
        setGroupFormOpen(false)
        fetchGroupRows()
        loadGroupOpts()
        fetchData(page, selectedCabang, search, limit, sort)
      } else toast.error(r.message)
    } catch {
      toast.error('Gagal menyimpan bank group.')
    } finally {
      setGroupFormSaving(false)
    }
  }

  function promptGroupDelete(id: string) { setGroupDeleteId(id); setGroupDeleteConfirm(true) }

  async function handleGroupDelete() {
    if (!groupDeleteId) return
    setGroupDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.bankGroupDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify([groupDeleteId]) }),
      })
      if (r.success) {
        toast.success(r.message)
        fetchGroupRows()
        loadGroupOpts()
        fetchData(page, selectedCabang, search, limit, sort)
      } else toast.error(r.message)
    } catch {
      toast.error('Gagal menghapus bank group.')
    } finally {
      setGroupDeleting(false)
      setGroupDeleteConfirm(false)
      setGroupDeleteId(null)
    }
  }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Bank Accounts' }]}
        title="Bank Accounts"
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
        <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAdd} style={{ zoom: '90%' }}>
          New Account
        </Button>

        <Button size="sm" variant="outline" icon={<Landmark className="w-3.5 h-3.5" strokeWidth={2.5} />}
          onClick={openGroupMgr} style={{ zoom: '90%' }}>
          Manage Bank Groups
        </Button>

        {canDelete && (
          <Button size="sm" variant="danger" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
            disabled={selectedIds.size === 0} onClick={() => promptDelete(Array.from(selectedIds))} style={{ zoom: '90%' }}>
            Delete{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </Button>
        )}

        <ToolbarDivider />

        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari kode / nama / no. rekening / bank..." />

        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />

        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>

        <ToolbarDivider />

        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}>
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      {/* Table */}
      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<BankAccountRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.account_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            const menuW = 180, menuH = 112
            const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
            const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            setCtxMenu({ x, y, row })
          }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.account_id === r.account_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.account_id) ? 'bg-blue-50' : undefined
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
                <input type="checkbox" checked={selectedIds.has(r.account_id)}
                  onChange={() => toggleSelect(r.account_id)}
                  onClick={(e) => e.stopPropagation()} className="cursor-pointer" />
              ),
            },
            {
              key: 'group_nama',
              header: 'Bank',
              sortable: true,
              className: 'w-[160px]',
              cell: (r) => (
                <span className="text-gray-700">
                  <span className="font-medium">{r.group_nama || '-'}</span>
                  {r.group_kode && <span className="text-gray-400 text-[11px]"> · {r.group_kode}</span>}
                </span>
              ),
            },
            {
              key: 'account_kode',
              header: 'Kode',
              sortable: true,
              className: 'w-[110px]',
              cell: (r) => (
                <button type="button" className="font-mono font-medium text-brand-600 hover:underline text-left" onClick={() => openEdit(r)}>
                  {r.account_kode}
                </button>
              ),
            },
            {
              key: 'account_nama',
              header: 'Nama Rekening',
              cell: (r) => <span className="text-gray-700 truncate">{r.account_nama}</span>,
            },
            {
              key: 'account_no_rek',
              header: 'No. Rekening',
              className: 'w-[150px]',
              cell: (r) => <span className="font-mono text-gray-700">{r.account_no_rek || '-'}</span>,
            },
            {
              key: 'account_atas_nama',
              header: 'Atas Nama',
              className: 'w-[160px]',
              cell: (r) => <span className="text-gray-600 truncate">{r.account_atas_nama || '-'}</span>,
            },
            {
              key: 'account_akun_kode',
              header: 'Ledger Account',
              className: 'w-[130px]',
              cell: (r) => <span className="font-mono text-gray-700">{r.account_akun_kode || '-'}</span>,
            },
            {
              key: 'account_cabang',
              header: 'Cabang',
              className: 'w-[150px]',
              cell: (r) => (
                <span className="text-gray-700">
                  {r.account_cabang
                    ? <><span className="font-mono">{r.account_cabang}</span>{r.cabang_nama && <span className="text-gray-400"> · {r.cabang_nama}</span>}</>
                    : <span className="text-gray-400">Semua Cabang</span>}
                </span>
              ),
            },
            {
              key: 'account_aktif',
              header: 'Status',
              className: 'w-[100px]',
              cell: (r) => (
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${r.account_aktif === 'Aktif' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                  {r.account_aktif}
                </span>
              ),
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading}
        onPageChange={setPage} onRefresh={() => fetchData(page, selectedCabang, search, limit, sort)} />

      {/* Context menu */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[180px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
              onClick={() => navigate(`/finance/bank-accounts/detail?account_id=${ctxMenu.row.account_id}`)}>
              <Eye className="w-3.5 h-3.5 text-gray-500" /> Lihat Detail
            </button>
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openEdit(ctxMenu.row)}>
              <Pencil className="w-3.5 h-3.5 text-gray-500" /> Edit
            </button>
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left" onClick={() => promptDelete([ctxMenu.row.account_id])}>
              <Trash2 className="w-3.5 h-3.5" /> Hapus
            </button>
          </div>
        </>
      )}

      {/* Add / Edit Modal — Bank Account */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formData.account_id ? 'Edit Bank Account' : 'Tambah Bank Account'}
        width={480}
        centered
        bodyPadding
        headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Batal</Button>
            <Button variant="primary" size="sm" onClick={handleSave}
              disabled={formSaving || !(formData.account_id ? canUpdate : canCreate)}
              title={(formData.account_id ? canUpdate : canCreate) ? undefined : `Butuh hak akses ${formData.account_id ? 'Update (U)' : 'Create (C)'} pada menu ini.`}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-3">
          <FormSection
            title="Informasi Rekening"
            subtitle="Identitas rekening & akun buku besar"
            open={openSection.rek}
            onToggle={() => setOpenSection((s) => ({ ...s, rek: !s.rek }))}
          >
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Bank Group <span className="text-red-500">*</span></label>
              <SmallSelect value={formData.account_group_id} onChange={(v) => setFormData((f) => ({ ...f, account_group_id: v }))}
                options={groupOpts.map((g) => ({ value: g.value, label: `${g.group_kode} — ${g.label}` }))}
                placeholder="— Pilih bank group —" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Kode <span className="text-red-500">*</span></label>
                <Input value={formData.account_kode} onChange={(e) => setFormData((f) => ({ ...f, account_kode: e.target.value.toUpperCase() }))} placeholder="Contoh: BCA-SDR" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Cabang</label>
                <SmallSelect value={formData.account_cabang} onChange={(v) => setFormData((f) => ({ ...f, account_cabang: v }))}
                  options={cabangList.map((c) => ({ value: c.cabang_kode, label: `${c.cabang_kode} — ${c.cabang_nama}` }))}
                  placeholder="— Semua Cabang —" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Nama Rekening <span className="text-red-500">*</span></label>
              <Input value={formData.account_nama} onChange={(e) => setFormData((f) => ({ ...f, account_nama: e.target.value }))} placeholder="Contoh: BCA Cabang Sudirman" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">No. Rekening</label>
                <Input value={formData.account_no_rek} onChange={(e) => setFormData((f) => ({ ...f, account_no_rek: e.target.value }))} placeholder="Nomor rekening" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Atas Nama</label>
                <Input value={formData.account_atas_nama} onChange={(e) => setFormData((f) => ({ ...f, account_atas_nama: e.target.value }))} placeholder="Nama pemilik rekening" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
              <SmallSelect value={formData.account_aktif} onChange={(v) => setFormData((f) => ({ ...f, account_aktif: v }))}
                options={[{ value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]} />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Ledger Account (COA)</label>
              <SelectSearch
                value={formData.account_akun_kode}
                options={akunOpts}
                onChange={(v) => setFormData((f) => ({ ...f, account_akun_kode: v }))}
                onSearch={searchAkun}
                placeholder="Cari kode / nama akun..."
                searchPlaceholder="Ketik kode / nama akun..."
              />
              <p className="mt-1 text-[11px] text-gray-400">Akun buku besar tujuan posting saat transaksi memakai rekening ini.</p>
            </div>
          </FormSection>

          <FormSection
            title="Detail Bank & Kontak"
            subtitle="Alamat cabang bank, telepon, contact person, SWIFT"
            open={openSection.kontak}
            onToggle={() => setOpenSection((s) => ({ ...s, kontak: !s.kontak }))}
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Cabang Bank</label>
                <Input value={formData.account_bank_cabang} onChange={(e) => setFormData((f) => ({ ...f, account_bank_cabang: e.target.value }))} placeholder="Contoh: KCP Sudirman" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Kota</label>
                <Input value={formData.account_kota} onChange={(e) => setFormData((f) => ({ ...f, account_kota: e.target.value }))} placeholder="Contoh: Jakarta Pusat" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Alamat</label>
              <Input value={formData.account_alamat} onChange={(e) => setFormData((f) => ({ ...f, account_alamat: e.target.value }))} placeholder="Alamat cabang bank" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Telepon</label>
                <Input value={formData.account_telepon} onChange={(e) => setFormData((f) => ({ ...f, account_telepon: e.target.value }))} placeholder="Nomor telepon bank" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Email</label>
                <Input type="email" value={formData.account_email} onChange={(e) => setFormData((f) => ({ ...f, account_email: e.target.value }))} placeholder="email@bank.co.id" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Contact Person</label>
                <Input value={formData.account_cp_nama} onChange={(e) => setFormData((f) => ({ ...f, account_cp_nama: e.target.value }))} placeholder="Nama relationship manager" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Telepon CP</label>
                <Input value={formData.account_cp_telepon} onChange={(e) => setFormData((f) => ({ ...f, account_cp_telepon: e.target.value }))} placeholder="Nomor contact person" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Kode SWIFT / BIC</label>
              <Input value={formData.account_swift} onChange={(e) => setFormData((f) => ({ ...f, account_swift: e.target.value.toUpperCase() }))} placeholder="Contoh: CENAIDJA" maxLength={20} />
              <p className="mt-1 text-[11px] text-gray-400">Dipakai untuk transfer internasional.</p>
            </div>
          </FormSection>

          <FormSection
            title="Batas Kredit"
            subtitle="Ambang overdraft & peringatannya"
            open={openSection.limit}
            onToggle={() => setOpenSection((s) => ({ ...s, limit: !s.limit }))}
          >
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Credit Limit</label>
              <Input type="number" min={0} step="0.01" value={formData.account_credit_limit}
                onChange={(e) => setFormData((f) => ({ ...f, account_credit_limit: e.target.value }))}
                className="text-right" placeholder="0" />
              <p className="mt-1 text-[11px] text-gray-400">0 = tanpa batas.</p>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Peringatan Batas</label>
              <SmallSelect value={formData.account_limit_warning} onChange={(v) => setFormData((f) => ({ ...f, account_limit_warning: v }))}
                options={[{ value: 'Y', label: 'Ya — tampilkan peringatan' }, { value: 'N', label: 'Tidak' }]} />
              <p className="mt-1 text-[11px] text-gray-400">
                Bila aktif, transaksi yang membuat saldo melewati batas akan memunculkan peringatan (tidak memblokir).
              </p>
            </div>
          </FormSection>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Bank Account"
        message={`Yakin ingin menghapus ${deleteIds.length} bank account? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Bank Account"
          refLabel={auditRow.account_kode}
          endpoint={`${API.bankAccountAuditTrail}?kode=${auditRow.account_kode}`}
        />
      )}

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="BankAccount" />

      {/* Manage Bank Groups — nested modal, simple CRUD list */}
      <Modal
        open={groupMgrOpen}
        onClose={() => setGroupMgrOpen(false)}
        title="Manage Bank Groups"
        width={560}
        centered
        overlayClassName="z-[100010]"
        footer={
          <div className="flex justify-between items-center px-5 py-3">
            <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openGroupAdd}
              disabled={!canCreate} style={{ zoom: '90%' }}>
              Tambah Bank Group
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setGroupMgrOpen(false)}>Tutup</Button>
          </div>
        }
      >
        <div className="max-h-[420px] overflow-y-auto scrollbar-thin">
          {groupRowsLoading ? (
            <div className="px-5 py-8 text-center text-theme-sm text-gray-400">Memuat...</div>
          ) : groupRows.length === 0 ? (
            <div className="px-5 py-8 text-center text-theme-sm text-gray-400">Belum ada bank group.</div>
          ) : (
            <table className="w-full text-theme-sm">
              <thead className="sticky top-0 bg-gray-50 border-b border-gray-200">
                <tr className="text-left text-gray-500">
                  <th className="px-4 py-2 font-medium">Kode</th>
                  <th className="px-4 py-2 font-medium">Nama Bank</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium w-[80px]"></th>
                </tr>
              </thead>
              <tbody>
                {groupRows.map((g) => (
                  <tr key={g.group_id} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="px-4 py-2 font-mono text-gray-700">{g.group_kode}</td>
                    <td className="px-4 py-2 text-gray-700">{g.group_nama}</td>
                    <td className="px-4 py-2">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${g.group_aktif === 'Aktif' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                        {g.group_aktif}
                      </span>
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-1 justify-end">
                        <button type="button" className="p-1 rounded hover:bg-gray-200 text-gray-500" onClick={() => openGroupEdit(g)} title="Edit">
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {canDelete && (
                          <button type="button" className="p-1 rounded hover:bg-red-100 text-red-500" onClick={() => promptGroupDelete(g.group_id)} title="Hapus">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Modal>

      {/* Add / Edit Bank Group — nested inside Manage Bank Groups modal */}
      <Modal
        open={groupFormOpen}
        onClose={() => setGroupFormOpen(false)}
        title={groupFormData.group_id ? 'Edit Bank Group' : 'Tambah Bank Group'}
        width={420}
        centered
        bodyPadding
        overlayClassName="z-[100020]"
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setGroupFormOpen(false)} disabled={groupFormSaving}>Batal</Button>
            <Button variant="primary" size="sm" onClick={handleGroupSave}
              disabled={groupFormSaving || !(groupFormData.group_id ? canUpdate : canCreate)}>
              {groupFormSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Kode Bank <span className="text-red-500">*</span></label>
            <Input value={groupFormData.group_kode} onChange={(e) => setGroupFormData((f) => ({ ...f, group_kode: e.target.value.toUpperCase() }))} placeholder="Contoh: BCA" maxLength={20} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Nama Bank <span className="text-red-500">*</span></label>
            <Input value={groupFormData.group_nama} onChange={(e) => setGroupFormData((f) => ({ ...f, group_nama: e.target.value }))} placeholder="Contoh: Bank Central Asia" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
            <Input value={groupFormData.group_keterangan} onChange={(e) => setGroupFormData((f) => ({ ...f, group_keterangan: e.target.value }))} placeholder="Opsional" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
            <SmallSelect value={groupFormData.group_aktif} onChange={(v) => setGroupFormData((f) => ({ ...f, group_aktif: v }))}
              options={[{ value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]}
              panelClassName="z-[100021]" />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={groupDeleteConfirm}
        onClose={() => setGroupDeleteConfirm(false)}
        onConfirm={handleGroupDelete}
        title="Hapus Bank Group"
        message="Yakin ingin menghapus bank group ini? Tindakan ini tidak dapat dibatalkan."
        confirmText="Hapus"
        variant="danger"
        loading={groupDeleting}
      />
    </div>
  )
}
