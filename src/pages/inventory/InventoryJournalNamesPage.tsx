import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, Trash2, Search, RefreshCw, History, ChevronDown, Check, Copy } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { SmallSelect } from '@/components/ui/small-select'
import { type Cabang } from '@/components/ui/cabang-select'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'

interface CabangListResponse { success: boolean; results: Cabang[] }

interface IJNRow {
  journal_name_id: string
  name: string
  journal_number_prefix: string | null
  voucher_series: string | null
  description: string
  journal_type: string
  offset_account: string
  branch: string
  private_user_group: string
  approval_workflow: string | null
  // Batas tanggal posting. String kosong / null = tanpa batas.
  max_backdate_days: string | null
  max_postdate_days: string | null
  created_at: string | null
  updated_at: string | null
}

interface AkunResult { akun_id: string; akun_kode: string; akun_nama: string }
interface PrivateGroupResult { group_id: string; group_code: string; group_name: string }

const JOURNAL_TYPE_OPTS = [
  { value: 'Movement', label: 'Movement' },
  { value: 'Transfer', label: 'Transfer' },
  { value: 'BOM',      label: 'BOM'      },
  { value: 'Counting', label: 'Counting' },
]

const EMPTY_FORM: Omit<IJNRow, 'approval_workflow' | 'created_at' | 'updated_at'> = {
  journal_name_id:    '',
  name:               '',
  journal_number_prefix: '',
  voucher_series:     '',
  description:        '',
  journal_type:       'Movement',
  offset_account:     '',
  branch:             '',
  private_user_group: '',
  max_backdate_days:  '',
  max_postdate_days:  '',
}

export default function InventoryJournalNamesPage() {
  const { user } = useAuth()

  const [data, setData]     = useState<IJNRow[]>([])
  const [total, setTotal]   = useState(0)
  const [loading, setLoading] = useState(false)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [activeRow, setActiveRow]     = useState<IJNRow | null>(null)

  // Cabang state — identik dengan GudangPage
  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState<string>('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  // Form state (right panel)
  const [form, setForm]           = useState({ ...EMPTY_FORM })
  const [formDirty, setFormDirty] = useState(false)
  const [saving, setSaving]       = useState(false)
  const [isNew, setIsNew]         = useState(false)

  // Akun search (offset account field)
  const [akunQuery, setAkunQuery]     = useState('')
  const [akunResults, setAkunResults] = useState<AkunResult[]>([])
  const [akunOpen, setAkunOpen]       = useState(false)
  const akunRef = useRef<HTMLDivElement>(null)
  const akunTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Private user group dropdown (dari tabel private_user_group)
  const [usergroups, setUsergroups] = useState<{ value: string; label: string }[]>([])

  // Delete confirm
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  // Audit trail
  const [auditOpen, setAuditOpen]           = useState(false)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  // Copy from branch modal
  const [copyOpen, setCopyOpen]         = useState(false)
  const [copySource, setCopySource]     = useState('')
  const [copyDest, setCopyDest]         = useState('')
  const [copying, setCopying]           = useState(false)
  const [copyConfirm, setCopyConfirm]   = useState(false)

  // Context menu
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: IJNRow } | null>(null)

  // Close context menu
  useEffect(() => {
    if (!ctxMenu) return
    function close() { setCtxMenu(null) }
    document.addEventListener('mousedown', close)
    document.addEventListener('scroll', close, true)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('scroll', close, true)
    }
  }, [ctxMenu])

  // Close akun dropdown on outside click
  useEffect(() => {
    if (!akunOpen) return
    function close(e: MouseEvent) {
      if (akunRef.current && !akunRef.current.contains(e.target as Node)) setAkunOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [akunOpen])

  // Load cabang list dari session user — identik GudangPage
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

  // Close cabang dropdown on outside click
  useEffect(() => {
    if (!cabangOpen) return
    function handler(e: MouseEvent) {
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) {
        setCabangOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [cabangOpen])

  // Load private user groups dari tabel private_user_group
  useEffect(() => {
    apiFetch<{ success: boolean; results: PrivateGroupResult[] }>(API.ijnPrivateGroupList)
      .then(r => {
        if (r.success) {
          setUsergroups([
            { value: '', label: '— Semua —' },
            ...(r.results ?? []).map(g => ({ value: g.group_code, label: `${g.group_code} — ${g.group_name}` })),
          ])
        }
      }).catch(() => {})
  }, [])

  const fetchData = useCallback(async (q: string, cab: string) => {
    if (!cab) return
    setLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; total: number; results: IJNRow[] }>(
        API.ijnList, {
          method: 'POST',
          body: toFormBody({ start: '0', limit: '500', query: q, branch: cab }),
        }
      )
      if (r.success) {
        setData(r.results ?? [])
        setTotal(r.total ?? 0)
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal memuat data.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchData(search, selectedCabang) }, [fetchData, search, selectedCabang])

  const selectedCabangNama = cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama
    || user?.user_cabangnama
    || '—'

  function handleSelectCabang(c: Cabang) {
    setSelectedCabang(c.cabang_kode)
    setCabangOpen(false)
    setActiveRow(null)
    setIsNew(false)
  }

  function handleSearch() { setSearch(searchInput); setSelectedIds(new Set()) }
  function handleReset()  { setSearchInput(''); setSearch(''); setSelectedIds(new Set()) }

  function openRow(row: IJNRow) {
    setActiveRow(row)
    setIsNew(false)
    setForm({
      journal_name_id:    row.journal_name_id,
      name:               row.name,
      journal_number_prefix: row.journal_number_prefix ?? '',
      voucher_series:     row.voucher_series ?? '',
      description:        row.description ?? '',
      journal_type:       row.journal_type ?? 'Movement',
      offset_account:     row.offset_account ?? '',
      branch:             row.branch ?? '',
      private_user_group: row.private_user_group ?? '',
      max_backdate_days:  row.max_backdate_days ?? '',
      max_postdate_days:  row.max_postdate_days ?? '',
    })
    setAkunQuery(row.offset_account ?? '')
    setFormDirty(false)
    setCtxMenu(null)
  }

  function openNew() {
    setActiveRow(null)
    setIsNew(true)
    setForm({ ...EMPTY_FORM })
    setAkunQuery('')
    setFormDirty(false)
  }

  function patchForm(patch: Partial<typeof form>) {
    setForm(f => ({ ...f, ...patch }))
    setFormDirty(true)
  }

  // Akun search debounced
  function handleAkunInput(val: string) {
    setAkunQuery(val)
    patchForm({ offset_account: val })
    if (akunTimer.current) clearTimeout(akunTimer.current)
    if (!val.trim()) { setAkunResults([]); setAkunOpen(false); return }
    akunTimer.current = setTimeout(async () => {
      try {
        const r = await apiFetch<{ success: boolean; results: AkunResult[] }>(
          `${API.ijnAkunSearch}?q=${encodeURIComponent(val)}`)
        if (r.success) { setAkunResults(r.results ?? []); setAkunOpen(true) }
      } catch { /* silent */ }
    }, 300)
  }

  function selectAkun(a: AkunResult) {
    setAkunQuery(`${a.akun_kode} - ${a.akun_nama}`)
    patchForm({ offset_account: a.akun_kode })
    setAkunOpen(false)
    setAkunResults([])
  }

  async function handleSave() {
    if (isNew && !form.name.trim()) { toast.error('Name wajib diisi.'); return }
    if (!form.journal_number_prefix?.trim()) { toast.error('Journal Number wajib diisi.'); return }
    if (!form.voucher_series?.trim()) { toast.error('Voucher Series wajib diisi.'); return }
    setSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.ijnSave, {
        method: 'POST',
        body: toFormBody({
          journal_name_id:    form.journal_name_id,
          name:               form.name,
          journal_number_prefix: form.journal_number_prefix,
          voucher_series:     form.voucher_series,
          description:        form.description,
          journal_type:       form.journal_type,
          offset_account:     form.offset_account,
          branch:             selectedCabang,
          private_user_group: form.private_user_group,
          max_backdate_days:  form.max_backdate_days ?? '',
          max_postdate_days:  form.max_postdate_days ?? '',
        }),
      })
      if (r.success) {
        toast.success(r.message)
        setFormDirty(false)
        await fetchData(search, selectedCabang)
        if (isNew) {
          setIsNew(false)
        }
      } else {
        toast.error(r.message)
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan.')
    } finally {
      setSaving(false)
    }
  }

  function promptDelete(ids: string[]) {
    setDeleteIds(ids)
    setDeleteConfirm(true)
    setCtxMenu(null)
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.ijnDelete, {
        method: 'POST',
        body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) {
        toast.success(r.message)
        setSelectedIds(new Set())
        if (activeRow && deleteIds.includes(activeRow.journal_name_id)) {
          setActiveRow(null); setIsNew(false); setFormDirty(false)
        }
        fetchData(search, selectedCabang)
      } else {
        toast.error(r.message)
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal menghapus.')
    } finally {
      setDeleting(false)
      setDeleteConfirm(false)
    }
  }

  function openCopy() {
    setCopySource('')
    setCopyDest(selectedCabang)
    setCopyOpen(true)
  }

  function promptCopy() {
    if (!copySource) { toast.error('Cabang sumber wajib dipilih.'); return }
    if (!copyDest)   { toast.error('Cabang tujuan wajib dipilih.'); return }
    setCopyConfirm(true)
  }

  async function handleCopy() {
    setCopying(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.ijnCopyFromBranch, {
        method: 'POST',
        body: toFormBody({ source_branch: copySource, dest_branch: copyDest }),
      })
      if (r.success) {
        toast.success(r.message)
        setCopyConfirm(false)
        setCopyOpen(false)
        if (copyDest === selectedCabang) fetchData(search, selectedCabang)
      } else {
        toast.error(r.message)
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyalin data.')
    } finally {
      setCopying(false)
    }
  }

  function toggleSelect(id: string, e: React.MouseEvent) {
    e.stopPropagation()
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  const showPanel = isNew || activeRow !== null

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Inventory Journal Names' }]}
        title="Inventory Journal Names"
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
                {cabangList.length === 0 && (
                  <p className="px-3 py-3 text-center text-theme-xs text-gray-400">Tidak ada cabang</p>
                )}
                {cabangList.map((c) => {
                  const active = c.cabang_kode === selectedCabang
                  return (
                    <button
                      key={c.cabang_id}
                      type="button"
                      onClick={() => handleSelectCabang(c)}
                      className={cn(
                        'w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                        active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50'
                      )}
                    >
                      <span className="flex-1 truncate">
                        {c.cabang_nama}
                        <span className="text-gray-400 font-normal"> - {c.cabang_kode}</span>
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
        <Button
          size="sm"
          icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
          onClick={openNew}
          style={{ zoom: '90%' }}
        >
          New
        </Button>

        <Button
          size="sm"
          variant="outline"
          icon={<Copy className="w-3.5 h-3.5" strokeWidth={2.5} />}
          onClick={openCopy}
          style={{ zoom: '90%' }}
        >
          Copy
        </Button>

        <Button
          size="sm"
          variant="danger"
          icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
          disabled={selectedIds.size === 0}
          onClick={() => promptDelete(Array.from(selectedIds))}
          style={{ zoom: '90%' }}
        >
          Hapus{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
        </Button>

        <ToolbarDivider />

        <ToolbarSearch
          value={searchInput}
          onChange={e => setSearchInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleSearch()}
          placeholder="Cari nama / kode akun..."
        />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>

        <ToolbarDivider />

        <ToolbarGhostButton
          icon={<History className="w-3.5 h-3.5 text-purple-500" />}
          onClick={() => setModuleAuditOpen(true)}
        >
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      {/* Two-panel layout */}
      <div className="flex-1 min-h-0 flex border border-gray-300 rounded-b-md overflow-hidden bg-white">

        {/* LEFT — list */}
        <div className="w-[380px] flex-shrink-0 flex flex-col border-r border-gray-200 overflow-hidden">
          {/* list header */}
          <div className="flex items-center gap-2 px-3 py-2 bg-gray-50 border-b border-gray-200 text-sm font-semibold text-gray-500 select-none">
            <input
              type="checkbox"
              checked={allSelected}
              ref={el => { if (el) el.indeterminate = someSelected }}
              onChange={() => {
                if (allSelected) setSelectedIds(new Set())
                else setSelectedIds(new Set(data.map(r => r.journal_name_id)))
              }}
              className="cursor-pointer"
            />
            <span className="w-[80px]">Kode</span>
            <span className="w-[70px]">Journal No.</span>
            <span className="w-[70px]">Voucher</span>
            <span className="flex-1">Deskripsi</span>
            <span className="w-[70px]">Type</span>
          </div>

          {/* list rows */}
          <div className="flex-1 overflow-y-auto">
            {loading && (
              <p className="text-xs text-gray-400 text-center py-6">Memuat...</p>
            )}
            {!loading && data.length === 0 && (
              <p className="text-xs text-gray-400 text-center py-6">Tidak ada data.</p>
            )}
            {data.map(row => {
              const isActive = (activeRow?.journal_name_id === row.journal_name_id && !isNew)
              return (
                <div
                  key={row.journal_name_id}
                  onClick={() => openRow(row)}
                  onContextMenu={e => {
                    e.preventDefault()
                    const menuW = 180, menuH = 80
                    setCtxMenu({
                      x: Math.min(e.clientX, window.innerWidth - menuW - 4),
                      y: Math.min(e.clientY, window.innerHeight - menuH - 4),
                      row,
                    })
                  }}
                  className={cn(
                    'flex items-center gap-2 px-3 py-2 cursor-pointer border-b border-gray-100 text-sm hover:bg-gray-50 transition-colors select-none',
                    isActive && 'bg-brand-50 hover:bg-brand-50',
                    selectedIds.has(row.journal_name_id) && !isActive && 'bg-blue-50',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.has(row.journal_name_id)}
                    onClick={e => toggleSelect(row.journal_name_id, e)}
                    onChange={() => {}}
                    className="cursor-pointer"
                  />
                  <span className={cn('w-[80px] font-mono text-sm font-semibold truncate', isActive ? 'text-brand-700' : 'text-gray-800')}>
                    {row.name}
                  </span>
                  <span className={cn('w-[70px] font-mono text-xs truncate', row.journal_number_prefix ? 'text-gray-500' : 'text-red-400 italic')}>
                    {row.journal_number_prefix || 'belum diisi'}
                  </span>
                  <span className={cn('w-[70px] font-mono text-xs truncate', row.voucher_series ? 'text-gray-500' : 'text-red-400 italic')}>
                    {row.voucher_series || 'belum diisi'}
                  </span>
                  <span className="flex-1 text-sm text-gray-500 truncate">{row.description || '—'}</span>
                  <span className="w-[70px] text-xs text-gray-400 truncate text-right">{row.journal_type}</span>
                </div>
              )
            })}
          </div>

          {/* footer count */}
          <div className="px-3 py-1.5 border-t border-gray-200 bg-gray-50 text-xs text-gray-400">
            {total} record{total !== 1 ? 's' : ''}
          </div>
        </div>

        {/* RIGHT — detail panel */}
        {showPanel ? (
          <div className="flex-1 flex flex-col overflow-hidden">

            {/* Panel header */}
            <div className="flex items-center justify-between px-5 py-3 border-b border-gray-200 bg-brand-50">
              <h2 className="text-sm font-semibold text-brand-700">
                {isNew ? 'New Journal Name' : (activeRow?.name ?? '—')}
              </h2>
              <div className="flex items-center gap-2">
                {!isNew && activeRow && (
                  <AuditIconButton onClick={() => setAuditOpen(true)} />
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => { setActiveRow(null); setIsNew(false); setFormDirty(false) }}
                  style={{ zoom: '90%' }}
                >
                  Tutup
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={handleSave}
                  disabled={saving || !formDirty}
                  style={{ zoom: '90%' }}
                >
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </Button>
              </div>
            </div>

            {/* Information section */}
            <div className="px-5 py-4 border-b border-gray-200 overflow-y-auto">
              <p className="text-xs font-semibold text-brand-600 uppercase tracking-wide mb-3">Information</p>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Name {isNew && <span className="text-red-500">*</span>}
                  </label>
                  {isNew ? (
                    <Input
                      value={form.name}
                      onChange={e => patchForm({ name: e.target.value.toUpperCase() })}
                      placeholder="Contoh: ADJ"
                    />
                  ) : (
                    <div className="h-9 px-3 flex items-center text-[13px] bg-gray-50 border border-gray-200 rounded text-gray-500">
                      {form.name || '—'}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Journal Number <span className="text-red-500">*</span>
                  </label>
                  <Input
                    value={form.journal_number_prefix ?? ''}
                    onChange={e => patchForm({ journal_number_prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                    placeholder="Contoh: ADJ"
                    maxLength={20}
                  />
                  <p className="text-[11px] text-gray-400 mt-1">
                    Prefix nomor DOKUMEN, dibuat saat disimpan: {(form.journal_number_prefix || 'XXX')}-YY-000000001.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Voucher Series <span className="text-red-500">*</span>
                  </label>
                  <Input
                    value={form.voucher_series ?? ''}
                    onChange={e => patchForm({ voucher_series: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                    placeholder="Contoh: ADJ"
                    maxLength={20}
                  />
                  <p className="text-[11px] text-gray-400 mt-1">
                    Prefix nomor VOUCHER akuntansi, dibuat saat Post: {(form.voucher_series || 'XXX')}-YY-000000001.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Journal Type <span className="text-red-500">*</span>
                  </label>
                  <SmallSelect
                    value={form.journal_type}
                    onChange={v => patchForm({ journal_type: v })}
                    options={JOURNAL_TYPE_OPTS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Description</label>
                  <Input
                    value={form.description}
                    onChange={e => patchForm({ description: e.target.value })}
                    placeholder="Keterangan singkat"
                  />
                </div>
              </div>
            </div>

            {/* General section */}
            <div className="px-5 py-4 overflow-y-auto flex-1">
              <p className="text-xs font-semibold text-brand-600 uppercase tracking-wide mb-3">General</p>
              <div className="grid grid-cols-2 gap-4 max-w-xl">

                {/* Offset account with autocomplete */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Offset account{form.journal_type === 'BOM' ? ' (fallback WIP)' : ''}
                    {form.journal_type !== 'BOM' && <span className="text-red-500"> *</span>}
                  </label>
                  <div ref={akunRef} className="relative">
                    <Input
                      value={akunQuery}
                      onChange={e => handleAkunInput(e.target.value)}
                      onFocus={() => { if (akunResults.length > 0) setAkunOpen(true) }}
                      placeholder="Cari kode / nama akun..."
                    />
                    {akunOpen && akunResults.length > 0 && (
                      <div className="absolute z-50 top-full left-0 mt-1 w-full min-w-[320px] bg-white border border-gray-200 rounded-md shadow-lg max-h-52 overflow-y-auto">
                        {akunResults.map(a => (
                          <button
                            key={a.akun_id}
                            type="button"
                            onMouseDown={() => selectAkun(a)}
                            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
                          >
                            <span className="font-mono text-sm text-gray-800 w-[90px] flex-shrink-0">{a.akun_kode}</span>
                            <span className="text-sm text-gray-500 truncate">{a.akun_nama}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {form.journal_type === 'BOM' && (
                    <p className="mt-1 text-[11px] text-gray-400">
                      Opsional untuk BOM — dipakai hanya kalau item-group produk belum punya akun WIP sendiri di menu Produk Group (Posting Setup ala AX).
                    </p>
                  )}
                </div>

                {/* Private user group */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Private for user group</label>
                  <SmallSelect
                    value={form.private_user_group}
                    onChange={v => patchForm({ private_user_group: v })}
                    options={usergroups}
                  />
                </div>

                {/* Batas tanggal posting — kosong = tanpa batas */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Maks. backdate (hari)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={form.max_backdate_days ?? ''}
                    onChange={e => patchForm({ max_backdate_days: e.target.value })}
                    placeholder="Kosong = tanpa batas"
                  />
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Seberapa jauh journal boleh bertanggal mundur dari hari ini saat Post.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Maks. postdate (hari)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={form.max_postdate_days ?? ''}
                    onChange={e => patchForm({ max_postdate_days: e.target.value })}
                    placeholder="Kosong = tanpa batas"
                  />
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Seberapa jauh journal boleh bertanggal maju. Isi 0 untuk melarang tanggal masa depan.
                  </p>
                </div>
              </div>
            </div>

            {/* Created / updated info */}
            {!isNew && activeRow && (activeRow.created_at || activeRow.updated_at) && (
              <div className="px-5 py-2 border-t border-gray-100 bg-gray-50 flex items-center gap-6 text-xs text-gray-400">
                {activeRow.created_at && (
                  <span>Dibuat pada <strong className="text-gray-600">{activeRow.created_at}</strong></span>
                )}
                {activeRow.updated_at && (
                  <span>Diupdate pada <strong className="text-gray-600">{activeRow.updated_at}</strong></span>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center text-gray-400 text-sm select-none">
            Pilih item di kiri atau klik <strong className="mx-1 text-gray-600">New</strong> untuk menambah.
          </div>
        )}
      </div>

      {/* Context menu */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div
            onMouseDown={e => e.stopPropagation()}
            style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[180px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-sm text-gray-700"
          >
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
              onClick={() => openRow(ctxMenu.row)}
            >
              Edit
            </button>
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left"
              onClick={() => promptDelete([ctxMenu.row.journal_name_id])}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus
            </button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Journal Name"
        message={`Yakin ingin menghapus ${deleteIds.length} item? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {activeRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Journal Name"
          refLabel={activeRow.name}
          endpoint={`${API.ijnAuditTrail}?journal_name_id=${activeRow.journal_name_id}`}
        />
      )}

      <UserAuditTrailModal
        open={moduleAuditOpen}
        onClose={() => setModuleAuditOpen(false)}
        modul="InventoryJournalName"
      />

      {/* Copy from branch */}
      <Modal
        open={copyOpen}
        onClose={() => setCopyOpen(false)}
        title="Copy Journal Name"
        width={560}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setCopyOpen(false)} disabled={copying}>
              Batal
            </Button>
            <Button variant="primary" size="sm" onClick={promptCopy} disabled={copying || !copySource}>
              {copying ? 'Menyalin...' : 'Copy'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Cabang Sumber</label>
              <SmallSelect
                value={copySource}
                onChange={setCopySource}
                options={cabangList.map(c => ({ value: c.cabang_kode, label: `${c.cabang_nama} - ${c.cabang_kode}` }))}
                placeholder="— Pilih cabang sumber —"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Cabang Tujuan</label>
              <SmallSelect
                value={copyDest}
                onChange={setCopyDest}
                options={cabangList.map(c => ({ value: c.cabang_kode, label: `${c.cabang_nama} - ${c.cabang_kode}` }))}
                placeholder="— Pilih cabang tujuan —"
              />
            </div>
          </div>
          <p className="text-xs text-gray-500">
            Semua Journal Name dari cabang sumber akan disalin ke cabang tujuan.
            Data dengan Name &amp; Journal Type yang sudah ada di cabang tujuan akan dilewati.
          </p>
        </div>
      </Modal>

      <ConfirmDialog
        open={copyConfirm}
        onClose={() => setCopyConfirm(false)}
        onConfirm={handleCopy}
        title="Copy Journal Name"
        message={`Yakin ingin menyalin semua Journal Name dari cabang '${copySource}' ke cabang '${copyDest}'? Data dengan Name & Journal Type yang sudah ada akan dilewati.`}
        confirmText="Copy"
        loading={copying}
      />
    </div>
  )
}
