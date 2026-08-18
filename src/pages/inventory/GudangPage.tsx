import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, Trash2, Pencil, ChevronDown, Check, History } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { type Cabang } from '@/components/ui/cabang-select'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'

interface CabangListResponse { success: boolean; results: Cabang[] }


const AKTIF_FORM_OPTS = [
  { value: 'Aktif', label: 'Aktif' },
  { value: 'Tidak Aktif', label: 'Tidak Aktif' },
]

interface GudangRow {
  gudang_id: string
  gudang_nama: string
  gudang_kode: string
  gudang_keterangan: string | null
  gudang_aktif: string
  gudang_cabang: string | null
  gudang_creator: string | null
  gudang_date_create: string | null
}

interface ApiResponse {
  success: boolean
  total: number
  results: GudangRow[]
}

const EMPTY_FORM = {
  gudang_id: '',
  gudang_nama: '',
  gudang_kode: '',
  gudang_keterangan: '',
  gudang_aktif: 'Aktif',
}

interface GudangMaster { gmaster_id: string; gmaster_nama: string }

export default function GudangPage() {
  const { user } = useAuth()

  const [data, setData]   = useState<GudangRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  // Cabang state — identik dengan CustomersPage
  const [cabangList, setCabangList]       = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState<string>('')
  const [cabangOpen, setCabangOpen]       = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: GudangRow } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [auditOpen, setAuditOpen]         = useState(false)
  const [auditRow, setAuditRow]           = useState<GudangRow | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)
  const [gudangMasterList, setGudangMasterList] = useState<GudangMaster[]>([])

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

  // Load cabang list dari session user — identik CustomersPage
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
    apiFetch<{ success: boolean; results: GudangMaster[] }>(API.gudangMasterList)
      .then((r) => { if (r.success) setGudangMasterList(r.results ?? []) })
      .catch(() => {})
  }, [])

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

  const selectedCabangNama = cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama
    || user?.user_cabangnama
    || '—'

  const fetchData = useCallback(async (
    pg: number, cab: string, q: string, lim: number,
    srt: { field: string; dir: SortDir } | null = null,
  ) => {
    if (!cab) return
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = {
        start:         String((pg - 1) * lim),
        limit:         String(lim),
        gudang_cabang: cab,
      }
      if (q) body.query = q
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) {
        body.sort_field = srt.field
        body.sort_dir   = srt.dir ?? 'asc'
      }

      const r = await apiFetch<ApiResponse>(API.gudangList, {
        method: 'POST',
        body: toFormBody(body),
      })
      if (!r.success) {
        setError('Gagal memuat data.')
        setData([])
        setTotal(0)
      } else {
        setData(r.results ?? [])
        setTotal(r.total ?? 0)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData(page, selectedCabang, search, limit, sort)
  }, [fetchData, page, selectedCabang, search, limit, sort])

  function handleSelectCabang(c: Cabang) {
    setSelectedCabang(c.cabang_kode)
    setCabangOpen(false)
    setPage(1)
  }

  function handleSearch() {
    setSearch(searchInput)
    setPage(1)
  }

  function handleReset() {
    setSearchInput('')
    setSearch('')
    setPage(1)
  }

  function openAdd() {
    setFormData(EMPTY_FORM)
    setAuditRow(null)
    setFormOpen(true)
  }

  function openEdit(row: GudangRow) {
    setFormData({
      gudang_id:         row.gudang_id,
      gudang_nama:       row.gudang_nama,
      gudang_kode:       row.gudang_kode ?? '',
      gudang_keterangan: row.gudang_keterangan ?? '',
      gudang_aktif:      row.gudang_aktif ?? 'Aktif',
    })
    setAuditRow(row)
    setFormOpen(true)
    setCtxMenu(null)
  }

  async function handleSave() {
    if (!formData.gudang_nama.trim()) {
      toast.error('Nama gudang tidak boleh kosong.')
      return
    }
    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.gudangSave, {
        method: 'POST',
        body: toFormBody({
          gudang_id:         formData.gudang_id,
          gudang_nama:       formData.gudang_nama,
          gudang_kode:       formData.gudang_kode,
          gudang_keterangan: formData.gudang_keterangan,
          gudang_aktif:      formData.gudang_aktif,
          gudang_cabang:     selectedCabang,
        }),
      })
      if (r.success) {
        toast.success(r.message)
        setFormOpen(false)
        fetchData(page, selectedCabang, search, limit, sort)
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menyimpan data.')
    } finally {
      setFormSaving(false)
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
      const r = await apiFetch<{ success: boolean; message: string }>(API.gudangDelete, {
        method: 'POST',
        body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) {
        toast.success(r.message)
        setSelectedIds(new Set())
        fetchData(page, selectedCabang, search, limit, sort)
      } else {
        toast.error(r.message)
      }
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
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAll() {
    if (selectedIds.size === data.length && data.length > 0) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(data.map((r) => r.gudang_id)))
    }
  }

  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Gudang' }]}
        title="Gudang"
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
          onClick={openAdd}
          style={{ zoom: '90%' }}
        >
          Tambah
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
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          placeholder="Cari nama / kode / keterangan..."
        />

        <ToolbarGhostButton
          icon={<Search className="w-3.5 h-3.5 text-gray-500" />}
          onClick={handleSearch}
        />

        <ToolbarGhostButton
          icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}
          onClick={handleReset}
        >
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

      {/* Table */}
      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<GudangRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.gudang_id}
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
            ? ctxMenu.row.gudang_id === r.gudang_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.gudang_id) ? 'bg-blue-50' : undefined
          }
          columns={[
            {
              key: '_check',
              header: (
                <input
                  type="checkbox"
                  checked={allSelected}
                  ref={(el) => { if (el) el.indeterminate = someSelected }}
                  onChange={toggleSelectAll}
                  className="cursor-pointer"
                />
              ),
              className: 'w-[36px]',
              align: 'center',
              cell: (r) => (
                <input
                  type="checkbox"
                  checked={selectedIds.has(r.gudang_id)}
                  onChange={() => toggleSelect(r.gudang_id)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer"
                />
              ),
            },
            {
              key: 'gudang_nama',
              header: 'Nama Gudang',
              sortable: true,
              cell: (r) => (
                <button
                  type="button"
                  className="font-medium text-brand-600 hover:underline text-left"
                  onClick={() => openEdit(r)}
                >
                  {r.gudang_nama}
                </button>
              ),
            },
            {
              key: 'gudang_kode',
              header: 'Kode',
              sortable: true,
              className: 'w-[100px]',
              cell: (r) => <span className="font-mono text-xs">{r.gudang_kode || '-'}</span>,
            },
            {
              key: 'gudang_keterangan',
              header: 'Keterangan',
              cell: (r) => (
                <span className="text-gray-500">{r.gudang_keterangan || '-'}</span>
              ),
            },
            {
              key: 'gudang_aktif',
              header: 'Status',
              sortable: true,
              className: 'w-[90px]',
              align: 'center',
              cell: (r) => {
                const isAktif = r.gudang_aktif === 'Aktif'
                return (
                  <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
                    isAktif ? 'text-green-600 bg-green-50' : 'text-red-600 bg-red-50'
                  }`}>
                    {r.gudang_aktif}
                  </span>
                )
              },
            },
            {
              key: 'gudang_creator',
              header: 'Dibuat Oleh',
              className: 'w-[130px]',
              cell: (r) => <span className="text-gray-400 text-xs">{r.gudang_creator || '-'}</span>,
            },
          ]}
        />
      </div>

      <Pagination
        page={page}
        total={total}
        limit={limit}
        loading={loading}
        onPageChange={setPage}
        onRefresh={() => fetchData(page, selectedCabang, search, limit, sort)}
      />

      {/* Context menu */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div
            onMouseDown={(e) => e.stopPropagation()}
            style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[180px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700"
          >
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
              onClick={() => openEdit(ctxMenu.row)}
            >
              <Pencil className="w-3.5 h-3.5 text-gray-500" />
              Edit
            </button>
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left"
              onClick={() => promptDelete([ctxMenu.row.gudang_id])}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus
            </button>
          </div>
        </>
      )}

      {/* Add / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formData.gudang_id ? 'Edit Gudang' : 'Tambah Gudang'}
        width={480}
        centered
        bodyPadding
        headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>
              Batal
            </Button>
            <Button variant="primary" size="sm" onClick={handleSave} disabled={formSaving}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Nama Gudang <span className="text-red-500">*</span>
            </label>
            {formData.gudang_id ? (
              <div className="h-9 px-3 flex items-center text-[13px] bg-gray-50 border border-gray-200 rounded text-gray-700">
                {formData.gudang_nama || '—'}
              </div>
            ) : (
              <select
                className="h-9 w-full px-3 text-[13px] border border-gray-300 rounded outline-none bg-white focus:border-brand-400"
                value={formData.gudang_nama}
                onChange={(e) => setFormData((f) => ({ ...f, gudang_nama: e.target.value }))}
              >
                <option value="">— Pilih Nama Gudang —</option>
                {gudangMasterList.map((g) => (
                  <option key={g.gmaster_id} value={g.gmaster_nama}>{g.gmaster_nama}</option>
                ))}
              </select>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Kode</label>
            <Input
              value={formData.gudang_kode}
              onChange={(e) => setFormData((f) => ({ ...f, gudang_kode: e.target.value.toUpperCase() }))}
              placeholder="Kode gudang"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
            <Input
              value={formData.gudang_keterangan}
              onChange={(e) => setFormData((f) => ({ ...f, gudang_keterangan: e.target.value }))}
              placeholder="Keterangan (opsional)"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
            <Select
              value={formData.gudang_aktif}
              onChange={(v) => setFormData((f) => ({ ...f, gudang_aktif: v }))}
              options={AKTIF_FORM_OPTS}
            />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Gudang"
        message={`Yakin ingin menghapus ${deleteIds.length} gudang? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Gudang"
          refLabel={auditRow.gudang_nama}
          endpoint={`${API.gudangAuditTrail}?gudang_id=${auditRow.gudang_id}`}
        />
      )}

      <UserAuditTrailModal
        open={moduleAuditOpen}
        onClose={() => setModuleAuditOpen(false)}
        modul="Gudang"
      />
    </div>
  )
}
