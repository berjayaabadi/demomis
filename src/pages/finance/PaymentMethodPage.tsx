import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, Trash2, Pencil, History, ChevronDown, Check, Copy } from 'lucide-react'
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

interface PaymentMethodRow {
  paymethod_id:     string
  paymethod_kode:   string
  paymethod_nama:   string
  paymethod_type:   string
  paymethod_akun:   string | null
  paymethod_vendor: string | null
  paymethod_cabang: string | null
  paymethod_aktif:  string
  akun_nama:        string | null
  cabang_nama:      string | null
}

interface ApiResponse { success: boolean; total: number; results: PaymentMethodRow[] }
interface AkunOption { value: string; label: string; akun_kode: string }
interface VendorOption { value: string; label: string; akun: string; akun_nama: string }
interface CabangListResponse { success: boolean; results: Cabang[] }

const ALL_CABANG = 'ALL'
const TYPE_OPTS = [
  { value: 'Cash', label: 'Cash' },
  { value: 'Card', label: 'Card' },
  { value: 'Transfer', label: 'Transfer' },
  { value: 'Gift Voucher', label: 'Gift Voucher' },
  { value: 'Other', label: 'Other' },
]

const EMPTY_FORM = {
  paymethod_id:     '',
  paymethod_kode:   '',
  paymethod_nama:   '',
  paymethod_type:   'Cash',
  paymethod_akun:   '',
  paymethod_vendor: '',
  paymethod_cabang: '',
  paymethod_aktif:  'Aktif',
}

export default function PaymentMethodPage() {
  // Hak akses halaman ini (RCUDS) — tombol aksi disembunyikan bila tak berhak.
  const { canCreate, canUpdate, canDelete } = usePagePerm()
  const { user } = useAuth()

  const [data, setData]   = useState<PaymentMethodRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')

  // Filter cabang (navbar) — default cabang user (di-set saat user siap).
  const [cabangList, setCabangList]       = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState<string>('')
  const [cabangOpen, setCabangOpen]       = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: PaymentMethodRow } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)

  // COA (akun) search — async options untuk ledger account
  const [akunOpts, setAkunOpts] = useState<AkunOption[]>([])

  // Payment vendor (payment_vendor) — dipakai saat type Other
  const [vendorOpts, setVendorOpts] = useState<VendorOption[]>([])

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  // Copy antar cabang
  const [copyOpen, setCopyOpen]     = useState(false)
  const [copyFrom, setCopyFrom]     = useState('')
  const [copyTo, setCopyTo]         = useState('')
  const [copying, setCopying]       = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<PaymentMethodRow | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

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
  // Default filter = cabang user (bukan Semua Cabang).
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

  // Load daftar payment vendor (untuk type Other) — sekaligus akun default vendornya.
  useEffect(() => {
    apiFetch<{ success: boolean; results: { value: string; label: string; payvendor_akun: string | null; payvendor_akun_nama: string | null }[] }>(API.paymentMethodVendorList)
      .then((r) => { if (r.success) setVendorOpts((r.results ?? []).map((v) => ({ value: v.label, label: v.label, akun: v.payvendor_akun ?? '', akun_nama: v.payvendor_akun_nama ?? '' }))) })
      .catch(() => {})
  }, [])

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
    apiFetch<{ success: boolean; results: AkunOption[] }>(`${API.paymentMethodAkunSearch}?query=${encodeURIComponent(q)}`)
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
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir }
      const r = await apiFetch<ApiResponse>(API.paymentMethodList, { method: 'POST', body: toFormBody(body) })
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
    setFormData({ ...EMPTY_FORM, paymethod_cabang: selectedCabang !== ALL_CABANG ? selectedCabang : (user?.user_cabang ?? '') })
    setAkunOpts([])
    setAuditRow(null)
    setFormOpen(true)
  }

  function openEdit(row: PaymentMethodRow) {
    setFormData({
      paymethod_id:     row.paymethod_id,
      paymethod_kode:   row.paymethod_kode,
      paymethod_nama:   row.paymethod_nama,
      paymethod_type:   row.paymethod_type || 'Cash',
      paymethod_akun:   row.paymethod_akun ?? '',
      paymethod_vendor: row.paymethod_vendor ?? '',
      paymethod_cabang: row.paymethod_cabang ?? '',
      paymethod_aktif:  row.paymethod_aktif || 'Aktif',
    })
    // Seed opsi COA dengan akun terpilih agar labelnya tampil.
    setAkunOpts(row.paymethod_akun
      ? [{ value: row.paymethod_akun, label: `${row.paymethod_akun} — ${row.akun_nama ?? ''}`, akun_kode: row.paymethod_akun }]
      : [])
    setAuditRow(row)
    setFormOpen(true)
    setCtxMenu(null)
  }

  async function handleSave() {
    if (!formData.paymethod_kode.trim()) { toast.error('Kode wajib diisi.'); return }
    if (!formData.paymethod_nama.trim()) { toast.error('Nama method wajib diisi.'); return }
    if (!formData.paymethod_cabang) { toast.error('Cabang wajib dipilih.'); return }
    if (!formData.paymethod_akun) { toast.error('Ledger account wajib dipilih.'); return }
    if (formData.paymethod_type === 'Other' && !formData.paymethod_vendor) { toast.error('Payment vendor wajib dipilih untuk type Other.'); return }

    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.paymentMethodSave, {
        method: 'POST',
        body: toFormBody({
          paymethod_id:     formData.paymethod_id,
          paymethod_kode:   formData.paymethod_kode.trim(),
          paymethod_nama:   formData.paymethod_nama.trim(),
          paymethod_type:   formData.paymethod_type,
          paymethod_akun:   formData.paymethod_akun,
          paymethod_vendor: formData.paymethod_type === 'Other' ? formData.paymethod_vendor : '',
          paymethod_cabang: formData.paymethod_cabang,
          paymethod_aktif:  formData.paymethod_aktif,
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

  function openCopy() {
    setCopyFrom(selectedCabang !== ALL_CABANG ? selectedCabang : (user?.user_cabang ?? ''))
    setCopyTo('')
    setCopyOpen(true)
  }

  async function handleCopy() {
    if (!copyFrom) { toast.error('Pilih cabang sumber.'); return }
    if (!copyTo) { toast.error('Pilih cabang tujuan.'); return }
    if (copyFrom === copyTo) { toast.error('Cabang sumber & tujuan tidak boleh sama.'); return }
    setCopying(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.paymentMethodCopy, {
        method: 'POST', body: toFormBody({ from_cabang: copyFrom, to_cabang: copyTo }),
      })
      if (r.success) {
        toast.success(r.message)
        setCopyOpen(false)
        // Kalau menyalin ke cabang yang sedang difilter, refresh list.
        if (selectedCabang === ALL_CABANG || selectedCabang === copyTo) fetchData(page, selectedCabang, search, limit, sort)
      } else toast.error(r.message)
    } catch {
      toast.error('Gagal menyalin data.')
    } finally {
      setCopying(false)
    }
  }

  function promptDelete(ids: string[]) { setDeleteIds(ids); setDeleteConfirm(true); setCtxMenu(null) }

  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.paymentMethodDelete, {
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
    else setSelectedIds(new Set(data.map((r) => r.paymethod_id)))
  }

  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Payment Method' }]}
        title="Payment Method"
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
          New
        </Button>

        {canDelete && (

          <Button size="sm" variant="danger" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
            disabled={selectedIds.size === 0} onClick={() => promptDelete(Array.from(selectedIds))} style={{ zoom: '90%' }}>
            Delete{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </Button>

        )}

        <Button size="sm" variant="outline" icon={<Copy className="w-3.5 h-3.5" strokeWidth={2.5} />}
          onClick={openCopy} style={{ zoom: '90%' }}>
          Copy Cabang
        </Button>

        <ToolbarDivider />

        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari kode / nama / akun..." />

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
        <DataTable<PaymentMethodRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.paymethod_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            const menuW = 180, menuH = 80
            const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
            const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            setCtxMenu({ x, y, row })
          }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.paymethod_id === r.paymethod_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.paymethod_id) ? 'bg-blue-50' : undefined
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
                <input type="checkbox" checked={selectedIds.has(r.paymethod_id)}
                  onChange={() => toggleSelect(r.paymethod_id)}
                  onClick={(e) => e.stopPropagation()} className="cursor-pointer" />
              ),
            },
            {
              key: 'paymethod_kode',
              header: 'Kode',
              sortable: true,
              className: 'w-[130px]',
              cell: (r) => (
                <button type="button" className="font-mono font-medium text-brand-600 hover:underline text-left" onClick={() => openEdit(r)}>
                  {r.paymethod_kode}
                </button>
              ),
            },
            {
              key: 'paymethod_nama',
              header: 'Method Name',
              sortable: true,
              cell: (r) => <span className="text-gray-700 truncate">{r.paymethod_nama}</span>,
            },
            {
              key: 'paymethod_type',
              header: 'Type',
              sortable: true,
              className: 'w-[120px]',
              cell: (r) => (
                <span className="text-gray-700">
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-indigo-50 text-indigo-700">{r.paymethod_type}</span>
                  {r.paymethod_type === 'Other' && r.paymethod_vendor && <span className="text-gray-400 text-[11px]"> · {r.paymethod_vendor}</span>}
                </span>
              ),
            },
            {
              key: 'paymethod_akun',
              header: 'Ledger Account',
              sortable: true,
              className: 'w-[130px]',
              cell: (r) => <span className="font-mono text-gray-700">{r.paymethod_akun || '-'}</span>,
            },
            {
              key: 'akun_nama',
              header: 'Nama Akun',
              sortable: true,
              cell: (r) => <span className="text-gray-600 truncate">{r.akun_nama || '-'}</span>,
            },
            {
              key: 'paymethod_cabang',
              header: 'Cabang',
              sortable: true,
              className: 'w-[150px]',
              cell: (r) => (
                <span className="text-gray-700">
                  <span className="font-mono">{r.paymethod_cabang || '-'}</span>
                  {r.cabang_nama && <span className="text-gray-400"> · {r.cabang_nama}</span>}
                </span>
              ),
            },
            {
              key: 'paymethod_aktif',
              header: 'Status',
              sortable: true,
              className: 'w-[100px]',
              cell: (r) => (
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${r.paymethod_aktif === 'Aktif' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                  {r.paymethod_aktif}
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
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openEdit(ctxMenu.row)}>
              <Pencil className="w-3.5 h-3.5 text-gray-500" /> Edit
            </button>
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left" onClick={() => promptDelete([ctxMenu.row.paymethod_id])}>
              <Trash2 className="w-3.5 h-3.5" /> Hapus
            </button>
          </div>
        </>
      )}

      {/* Add / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formData.paymethod_id ? 'Edit Payment Method' : 'Tambah Payment Method'}
        width={480}
        centered
        bodyPadding
        headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Batal</Button>
            {/* TAMBAH butuh C, EDIT butuh U — syarat menyesuaikan mode modal. */}
            <Button variant="primary" size="sm" onClick={handleSave}
              disabled={formSaving || !(formData.paymethod_id ? canUpdate : canCreate)}
              title={(formData.paymethod_id ? canUpdate : canCreate) ? undefined : `Butuh hak akses ${formData.paymethod_id ? 'Update (U)' : 'Create (C)'} pada menu ini.`}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Kode <span className="text-red-500">*</span></label>
              <Input value={formData.paymethod_kode} onChange={(e) => setFormData((f) => ({ ...f, paymethod_kode: e.target.value.toUpperCase() }))} placeholder="Contoh: CASH" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Cabang <span className="text-red-500">*</span></label>
              <SmallSelect value={formData.paymethod_cabang} onChange={(v) => setFormData((f) => ({ ...f, paymethod_cabang: v }))}
                options={cabangList.map((c) => ({ value: c.cabang_kode, label: `${c.cabang_kode} — ${c.cabang_nama}` }))}
                placeholder="— Pilih cabang —" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Method Name <span className="text-red-500">*</span></label>
              <Input value={formData.paymethod_nama} onChange={(e) => setFormData((f) => ({ ...f, paymethod_nama: e.target.value }))} placeholder="Contoh: Cash / Transfer BCA" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Type <span className="text-red-500">*</span></label>
              <SmallSelect value={formData.paymethod_type}
                onChange={(v) => setFormData((f) => ({ ...f, paymethod_type: v, paymethod_vendor: v === 'Other' ? f.paymethod_vendor : '' }))}
                options={TYPE_OPTS} />
            </div>
          </div>

          {formData.paymethod_type === 'Other' && (
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Payment Vendor <span className="text-red-500">*</span></label>
              <SmallSelect value={formData.paymethod_vendor} onChange={(v) => {
                  const ven = vendorOpts.find((o) => o.value === v)
                  // Pilih vendor → ledger account otomatis mengikuti akun vendor.
                  if (ven?.akun) setAkunOpts([{ value: ven.akun, label: `${ven.akun} — ${ven.akun_nama}`, akun_kode: ven.akun }])
                  setFormData((f) => ({ ...f, paymethod_vendor: v, paymethod_akun: ven?.akun ?? f.paymethod_akun }))
                }}
                options={vendorOpts} placeholder="— Pilih vendor —" />
              <p className="mt-1 text-[11px] text-gray-400">Vendor ini otomatis terpilih di POS saat cara bayar memakai method ini. Ledger account mengikuti akun vendor.</p>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
            <SmallSelect value={formData.paymethod_aktif} onChange={(v) => setFormData((f) => ({ ...f, paymethod_aktif: v }))}
              options={[{ value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]} />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Ledger Account (COA) <span className="text-red-500">*</span></label>
            <SelectSearch
              value={formData.paymethod_akun}
              options={akunOpts}
              onChange={(v) => setFormData((f) => ({ ...f, paymethod_akun: v }))}
              onSearch={searchAkun}
              disabled={formData.paymethod_type === 'Other'}
              placeholder="Cari kode / nama akun..."
              searchPlaceholder="Ketik kode / nama akun..."
            />
            <p className="mt-1 text-[11px] text-gray-400">
              {formData.paymethod_type === 'Other'
                ? 'Otomatis mengikuti akun payment vendor terpilih.'
                : 'Akun buku besar tujuan posting saat pembayaran memakai method ini.'}
            </p>
          </div>
        </div>
      </Modal>

      {/* Copy antar cabang */}
      <Modal
        open={copyOpen}
        onClose={() => setCopyOpen(false)}
        title="Copy Payment Method Antar Cabang"
        width={440}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setCopyOpen(false)} disabled={copying}>Batal</Button>
            <Button variant="primary" size="sm" onClick={handleCopy} disabled={copying}>
              {copying ? 'Menyalin...' : 'Copy'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <p className="text-[12px] text-gray-500">Menyalin <strong>semua</strong> payment method dari cabang sumber ke cabang tujuan. Kode yang sudah ada di cabang tujuan akan dilewati.</p>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Copy Dari <span className="text-red-500">*</span></label>
            <SmallSelect value={copyFrom} onChange={setCopyFrom}
              options={cabangList.map((c) => ({ value: c.cabang_kode, label: `${c.cabang_kode} — ${c.cabang_nama}` }))}
              placeholder="— Pilih cabang sumber —" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Copy Ke <span className="text-red-500">*</span></label>
            <SmallSelect value={copyTo} onChange={setCopyTo}
              options={cabangList.filter((c) => c.cabang_kode !== copyFrom).map((c) => ({ value: c.cabang_kode, label: `${c.cabang_kode} — ${c.cabang_nama}` }))}
              placeholder="— Pilih cabang tujuan —" />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Payment Method"
        message={`Yakin ingin menghapus ${deleteIds.length} payment method? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Payment Method"
          refLabel={auditRow.paymethod_kode}
          endpoint={`${API.paymentMethodAuditTrail}?kode=${auditRow.paymethod_kode}`}
        />
      )}

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="PaymentMethod" />
    </div>
  )
}
