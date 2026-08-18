import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, Trash2, Pencil, Lock } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { SmallSelect } from '@/components/ui/small-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import { usePermissions } from '@/context/PermissionContext'

interface CustomerGroupRow {
  group_id:          string
  group_kode:        string
  group_nama:        string
  group_keterangan:  string | null
  group_aktif:        string
  group_locked:       string | number
  group_creator:      string | null
  group_date_create:  string | null
}

interface ApiResponse { success: boolean; total: number; results: CustomerGroupRow[] }

// Panel ini hidup di Settings > Customer — hak akses menumpang menu Customer
// Posting Profile (satu paket privilege utk Customer Group + Posting Profile).
const MENU_LINK = 'finance/customer-posting-profile'

const EMPTY_FORM = { group_id: '', group_kode: '', group_nama: '', group_keterangan: '', group_aktif: 'Aktif' }

function isLocked(row: CustomerGroupRow): boolean {
  return Number(row.group_locked) === 1
}

export default function CustomerGroupPanel() {
  const { canDo } = usePermissions()
  const canCreate = canDo(MENU_LINK, 'C')
  const canUpdate = canDo(MENU_LINK, 'U')
  const canDelete = canDo(MENU_LINK, 'D')

  const [data, setData]   = useState<CustomerGroupRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: CustomerGroupRow } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [auditOpen, setAuditOpen] = useState(false)
  const [auditRow, setAuditRow]   = useState<CustomerGroupRow | null>(null)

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

  const fetchData = useCallback(async (pg: number, q: string, lim: number, srt: { field: string; dir: SortDir } | null = null) => {
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim) }
      if (q) body.query = q
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) {
        body.sort_field = srt.field
        body.sort_dir   = srt.dir ?? 'asc'
      }
      const r = await apiFetch<ApiResponse>(API.customerGroupList, { method: 'POST', body: toFormBody(body) })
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

  useEffect(() => { fetchData(page, search, limit, sort) }, [fetchData, page, search, limit, sort])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setPage(1) }

  function openAdd() {
    setFormData(EMPTY_FORM)
    setAuditRow(null)
    setFormOpen(true)
  }

  function openEdit(row: CustomerGroupRow) {
    if (isLocked(row)) return
    setFormData({
      group_id: row.group_id,
      group_kode: row.group_kode,
      group_nama: row.group_nama,
      group_keterangan: row.group_keterangan ?? '',
      group_aktif: row.group_aktif ?? 'Aktif',
    })
    setAuditRow(row)
    setFormOpen(true)
    setCtxMenu(null)
  }

  async function handleSave() {
    if (!formData.group_kode.trim()) { toast.error('Kode customer group tidak boleh kosong.'); return }
    if (!formData.group_nama.trim()) { toast.error('Nama customer group tidak boleh kosong.'); return }
    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.customerGroupSave, {
        method: 'POST',
        body: toFormBody(formData),
      })
      if (r.success) {
        toast.success(r.message)
        setFormOpen(false)
        fetchData(page, search, limit, sort)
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
      const r = await apiFetch<{ success: boolean; message: string }>(API.customerGroupDelete, {
        method: 'POST',
        body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) {
        toast.success(r.message)
        setSelectedIds(new Set())
        fetchData(page, search, limit, sort)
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
    const selectableIds = data.filter((r) => !isLocked(r)).map((r) => r.group_id)
    if (selectedIds.size === selectableIds.length && selectableIds.length > 0) setSelectedIds(new Set())
    else setSelectedIds(new Set(selectableIds))
  }

  const selectableData = data.filter((r) => !isLocked(r))
  const allSelected  = selectableData.length > 0 && selectedIds.size === selectableData.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < selectableData.length
  const isEditing    = !!formData.group_id

  return (
    <div className="h-full flex flex-col min-w-0">
      <h2 className="text-[17px] font-bold text-gray-900">Customer Group</h2>
      <p className="text-[13px] text-gray-500 mb-4">Pengelompokan customer — dipakai sebagai Account/Group number "Group" di Customer Posting Profile. Group "Customer" adalah bawaan sistem dan tidak dapat diedit/dihapus.</p>

      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAdd} style={{ zoom: '90%' }}>
            Tambah
          </Button>
        )}
        {canDelete && (
          <Button
            size="sm"
            variant="outline-danger"
            icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
            disabled={selectedIds.size === 0}
            onClick={() => promptDelete(Array.from(selectedIds))}
            style={{ zoom: '90%' }}
          >
            Hapus{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </Button>
        )}

        <ToolbarDivider />

        <ToolbarSearch
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          placeholder="Cari kode / nama..."
        />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<CustomerGroupRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.group_id}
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
            ? ctxMenu.row.group_id === r.group_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.group_id) ? 'bg-blue-50' : undefined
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
              cell: (r) => isLocked(r) ? (
                <Lock className="w-3 h-3 text-gray-300 mx-auto" />
              ) : (
                <input
                  type="checkbox"
                  checked={selectedIds.has(r.group_id)}
                  onChange={() => toggleSelect(r.group_id)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer"
                />
              ),
            },
            {
              key: 'group_kode',
              header: 'Kode',
              sortable: true,
              className: 'w-[120px]',
              cell: (r) => isLocked(r) ? (
                <span className="font-mono font-medium text-gray-500">{r.group_kode}</span>
              ) : (
                <button
                  type="button"
                  className="font-mono font-medium text-brand-600 hover:underline text-left"
                  onClick={() => openEdit(r)}
                >
                  {r.group_kode}
                </button>
              ),
            },
            {
              key: 'group_nama',
              header: 'Nama',
              sortable: true,
              nowrap: false,
              cell: (r) => (
                <span className="text-gray-800 flex items-center gap-1.5">
                  {r.group_nama}
                  {isLocked(r) && <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-500">Bawaan Sistem</span>}
                </span>
              ),
            },
            {
              key: 'group_keterangan',
              header: 'Keterangan',
              nowrap: false,
              cell: (r) => <span className="text-gray-500 text-xs">{r.group_keterangan || '-'}</span>,
            },
            {
              key: 'group_aktif',
              header: 'Status',
              sortable: true,
              className: 'w-[90px]',
              align: 'center',
              cell: (r) => {
                const isAktif = r.group_aktif === 'Aktif'
                return (
                  <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${isAktif ? 'text-green-600 bg-green-50' : 'text-red-600 bg-red-50'}`}>
                    {r.group_aktif}
                  </span>
                )
              },
            },
            {
              key: 'group_creator',
              header: 'Dibuat Oleh',
              className: 'w-[130px]',
              cell: (r) => <span className="text-gray-400 text-xs">{r.group_creator || '-'}</span>,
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
        onRefresh={() => fetchData(page, search, limit, sort)}
      />

      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div
            onMouseDown={(e) => e.stopPropagation()}
            style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[180px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700"
          >
            {isLocked(ctxMenu.row) ? (
              <div className="px-3 py-1.5 text-gray-400 flex items-center gap-2">
                <Lock className="w-3.5 h-3.5" />
                Bawaan sistem
              </div>
            ) : (
              <>
                {canUpdate && (
                  <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openEdit(ctxMenu.row)}>
                    <Pencil className="w-3.5 h-3.5 text-gray-500" />
                    Edit
                  </button>
                )}
                {canDelete && (
                  <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left" onClick={() => promptDelete([ctxMenu.row.group_id])}>
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={isEditing ? 'Edit Customer Group' : 'Tambah Customer Group'}
        width={460}
        centered
        bodyPadding
        headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Batal</Button>
            <Button variant="primary" size="sm" onClick={handleSave} disabled={formSaving}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Kode <span className="text-red-500">*</span>
            </label>
            <Input
              value={formData.group_kode}
              onChange={(e) => setFormData((f) => ({ ...f, group_kode: e.target.value.toUpperCase() }))}
              placeholder="mis. VIP"
              className="font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Nama <span className="text-red-500">*</span>
            </label>
            <Input
              value={formData.group_nama}
              onChange={(e) => setFormData((f) => ({ ...f, group_nama: e.target.value }))}
              placeholder="mis. Customer VIP"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
            <Input
              value={formData.group_keterangan}
              onChange={(e) => setFormData((f) => ({ ...f, group_keterangan: e.target.value }))}
              placeholder="Opsional"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
            <SmallSelect
              value={formData.group_aktif}
              onChange={(v) => setFormData((f) => ({ ...f, group_aktif: v }))}
              options={[{ value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]}
            />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Customer Group"
        message={`Yakin ingin menghapus ${deleteIds.length} customer group? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Customer Group"
          refLabel={`${auditRow.group_kode} - ${auditRow.group_nama}`}
          endpoint={`${API.customerGroupAuditTrail}?group_id=${auditRow.group_id}`}
        />
      )}
    </div>
  )
}
