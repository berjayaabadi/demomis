import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, Trash2, Pencil, History } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'


const AKTIF_FORM_OPTS = [
  { value: 'Aktif', label: 'Aktif' },
  { value: 'Tidak Aktif', label: 'Tidak Aktif' },
]

const JENIS_FORM_OPTS = [
  { value: '', label: '— Pilih Jenis —' },
  { value: 'paket', label: 'paket' },
  { value: 'perawatan', label: 'perawatan' },
  { value: 'produk', label: 'produk' },
]

interface KategoriRow {
  kategori_id: string
  kategori_nama: string
  kategori_jenis: string
  kategori_aktif: string
  kategori_exclude_netsales: string | null
  kategori_creator: string | null
}

interface ApiResponse {
  success: boolean
  total: number
  results: KategoriRow[]
}

const EMPTY_FORM = {
  kategori_id: '',
  kategori_nama: '',
  kategori_jenis: '',
  kategori_aktif: 'Aktif',
  kategori_exclude_netsales: false,
}

export default function KategoriPage() {
  const { user: _user } = useAuth()

  const [data, setData]   = useState<KategoriRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: KategoriRow } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<KategoriRow | null>(null)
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

  const fetchData = useCallback(async (
    pg: number, q: string, lim: number,
    srt: { field: string; dir: SortDir } | null = null,
  ) => {
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = {
        start: String((pg - 1) * lim),
        limit: String(lim),
      }
      if (q) body.query = q
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) {
        body.sort_field = srt.field
        body.sort_dir   = srt.dir ?? 'asc'
      }

      const r = await apiFetch<ApiResponse>(API.kategoriList, {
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
    fetchData(page, search, limit, sort)
  }, [fetchData, page, search, limit, sort])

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

  function openEdit(row: KategoriRow) {
    setFormData({
      kategori_id:    row.kategori_id,
      kategori_nama:  row.kategori_nama,
      kategori_jenis: row.kategori_jenis ?? '',
      kategori_aktif: row.kategori_aktif ?? 'Aktif',
      kategori_exclude_netsales: row.kategori_exclude_netsales === 'Y',
    })
    setAuditRow(row)
    setFormOpen(true)
    setCtxMenu(null)
  }

  async function handleSave() {
    if (!formData.kategori_nama.trim()) {
      toast.error('Nama kategori tidak boleh kosong.')
      return
    }
    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.kategoriSave, {
        method: 'POST',
        body: toFormBody({
          kategori_id:    formData.kategori_id,
          kategori_nama:  formData.kategori_nama,
          kategori_jenis: formData.kategori_jenis,
          kategori_aktif: formData.kategori_aktif,
          kategori_exclude_netsales: formData.kategori_exclude_netsales ? 'Y' : 'N',
        }),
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
      const r = await apiFetch<{ success: boolean; message: string }>(API.kategoriDelete, {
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
    if (selectedIds.size === data.length && data.length > 0) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(data.map((r) => r.kategori_id)))
    }
  }

  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      <PageHeader
        breadcrumbs={[{ label: 'Master Data', href: '#' }, { label: 'Kategori' }]}
        title="Kategori"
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
          placeholder="Cari nama / jenis..."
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
        <DataTable<KategoriRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.kategori_id}
          sort={sort}
          externallySorted
          onSortChange={(s) => { setSort(s); setPage(1) }}
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            const menuW = 180, menuH = 80
            const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
            const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            setCtxMenu({ x, y, row })
          }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.kategori_id === r.kategori_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.kategori_id) ? 'bg-blue-50' : undefined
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
                  checked={selectedIds.has(r.kategori_id)}
                  onChange={() => toggleSelect(r.kategori_id)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer"
                />
              ),
            },
            {
              key: 'kategori_nama',
              header: 'Nama Kategori',
              sortable: true,
              cell: (r) => (
                <button
                  type="button"
                  className="font-medium text-brand-600 hover:underline text-left"
                  onClick={() => openEdit(r)}
                >
                  {r.kategori_nama}
                </button>
              ),
            },
            {
              key: 'kategori_jenis',
              header: 'Jenis',
              sortable: true,
              className: 'w-[120px]',
              cell: (r) => <span className="text-gray-600">{r.kategori_jenis || '-'}</span>,
            },
            {
              key: 'kategori_aktif',
              header: 'Status',
              sortable: true,
              className: 'w-[90px]',
              align: 'center',
              cell: (r) => {
                const isAktif = r.kategori_aktif === 'Aktif'
                return (
                  <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
                    isAktif ? 'text-green-600 bg-green-50' : 'text-red-600 bg-red-50'
                  }`}>
                    {r.kategori_aktif}
                  </span>
                )
              },
            },
            {
              key: 'kategori_exclude_netsales',
              header: 'Exclude Net Sales',
              className: 'w-[130px]',
              align: 'center',
              cell: (r) => r.kategori_exclude_netsales === 'Y' ? (
                <span className="px-1.5 py-0.5 rounded text-[11px] font-medium text-amber-700 bg-amber-50">
                  Excluded
                </span>
              ) : <span className="text-gray-300 text-xs">-</span>,
            },
            {
              key: 'kategori_creator',
              header: 'Dibuat Oleh',
              className: 'w-[130px]',
              cell: (r) => <span className="text-gray-400 text-xs">{r.kategori_creator || '-'}</span>,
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
              onClick={() => promptDelete([ctxMenu.row.kategori_id])}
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
        title={formData.kategori_id ? 'Edit Kategori' : 'Tambah Kategori'}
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
              Nama Kategori <span className="text-red-500">*</span>
            </label>
            <Input
              value={formData.kategori_nama}
              onChange={(e) => setFormData((f) => ({ ...f, kategori_nama: e.target.value }))}
              placeholder="Nama kategori"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Jenis</label>
            <Select
              value={formData.kategori_jenis}
              onChange={(v) => setFormData((f) => ({ ...f, kategori_jenis: v }))}
              options={JENIS_FORM_OPTS}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
            <Select
              value={formData.kategori_aktif}
              onChange={(v) => setFormData((f) => ({ ...f, kategori_aktif: v }))}
              options={AKTIF_FORM_OPTS}
            />
          </div>
          <div>
            <label className="flex items-center gap-2 text-xs font-medium text-gray-600">
              <input
                type="checkbox"
                checked={formData.kategori_exclude_netsales}
                onChange={(e) => setFormData((f) => ({ ...f, kategori_exclude_netsales: e.target.checked }))}
                className="cursor-pointer"
              />
              Exclude dari laporan Net Sales
            </label>
            <p className="mt-1 text-[11px] text-gray-400">
              Transaksi kategori ini tidak dihitung & tidak ditampilkan di laporan Net Sales (mis. Cek Lab).
            </p>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Kategori"
        message={`Yakin ingin menghapus ${deleteIds.length} kategori? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Kategori"
          refLabel={auditRow.kategori_nama}
          endpoint={`${API.kategoriAuditTrail}?kategori_id=${auditRow.kategori_id}`}
        />
      )}

      <UserAuditTrailModal
        open={moduleAuditOpen}
        onClose={() => setModuleAuditOpen(false)}
        modul="Kategori"
      />
    </div>
  )
}
