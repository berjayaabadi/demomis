import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, Trash2, Pencil, History } from 'lucide-react'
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

const KELOMPOK_OPTS = [
  { value: '',          label: '— Pilih Kelompok —' },
  { value: 'perawatan', label: 'perawatan' },
  { value: 'produk',    label: 'produk' },
  { value: 'paket',     label: 'paket' },
]

interface JenisRow {
  jenis_id:         string
  jenis_kode:       string
  jenis_nama:       string
  jenis_kelompok:   string | null
  jenis_keterangan: string | null
  jenis_aktif:      string
}

interface ApiResponse {
  success: boolean
  total:   number
  results: JenisRow[]
}

const EMPTY_FORM = {
  jenis_id:         '',
  jenis_kode:       '',
  jenis_nama:       '',
  jenis_kelompok:   '',
  jenis_keterangan: '',
  jenis_aktif:      'Aktif',
}

export default function JenisPage() {
  const [data, setData]   = useState<JenisRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: JenisRow } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<JenisRow | null>(null)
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
      const r = await apiFetch<ApiResponse>(API.jenisList, {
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

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset()  { setSearchInput(''); setSearch(''); setPage(1) }

  function openAdd() {
    setFormData(EMPTY_FORM)
    setAuditRow(null)
    setFormOpen(true)
  }

  function openEdit(row: JenisRow) {
    setFormData({
      jenis_id:         row.jenis_id,
      jenis_kode:       row.jenis_kode       ?? '',
      jenis_nama:       row.jenis_nama        ?? '',
      jenis_kelompok:   row.jenis_kelompok    ?? '',
      jenis_keterangan: row.jenis_keterangan  ?? '',
      jenis_aktif:      row.jenis_aktif       ?? 'Aktif',
    })
    setAuditRow(row)
    setFormOpen(true)
    setCtxMenu(null)
  }

  async function handleSave() {
    if (!formData.jenis_nama.trim()) {
      toast.error('Nama tidak boleh kosong.')
      return
    }
    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.jenisSave, {
        method: 'POST',
        body: toFormBody({
          jenis_id:         formData.jenis_id,
          jenis_kode:       formData.jenis_kode,
          jenis_nama:       formData.jenis_nama,
          jenis_kelompok:   formData.jenis_kelompok,
          jenis_keterangan: formData.jenis_keterangan,
          jenis_aktif:      formData.jenis_aktif,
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
      const r = await apiFetch<{ success: boolean; message: string }>(API.jenisDelete, {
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
      setSelectedIds(new Set(data.map((r) => r.jenis_id)))
    }
  }

  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      <PageHeader
        breadcrumbs={[{ label: 'Master Data', href: '#' }, { label: 'Group 2' }]}
        title="Group 2"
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
          placeholder="Cari nama / kode / kelompok..."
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

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<JenisRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.jenis_id}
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
            ? ctxMenu.row.jenis_id === r.jenis_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.jenis_id) ? 'bg-blue-50' : undefined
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
                  checked={selectedIds.has(r.jenis_id)}
                  onChange={() => toggleSelect(r.jenis_id)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer"
                />
              ),
            },
            {
              key: 'jenis_nama',
              header: 'Nama',
              sortable: true,
              cell: (r) => (
                <button
                  type="button"
                  className="font-medium text-brand-600 hover:underline text-left"
                  onClick={() => openEdit(r)}
                >
                  {r.jenis_nama}
                </button>
              ),
            },
            {
              key: 'jenis_kode',
              header: 'Kode',
              sortable: true,
              className: 'w-[90px]',
              cell: (r) => <span>{r.jenis_kode || '-'}</span>,
            },
            {
              key: 'jenis_kelompok',
              header: 'Kelompok',
              sortable: true,
              className: 'w-[130px]',
              cell: (r) => <span className="text-gray-600">{r.jenis_kelompok || '-'}</span>,
            },
            {
              key: 'jenis_keterangan',
              header: 'Keterangan',
              cell: (r) => <span className="text-gray-500">{r.jenis_keterangan || '-'}</span>,
            },
            {
              key: 'jenis_aktif',
              header: 'Status',
              sortable: true,
              className: 'w-[90px]',
              align: 'center',
              cell: (r) => {
                const isAktif = r.jenis_aktif === 'Aktif'
                return (
                  <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
                    isAktif ? 'text-green-600 bg-green-50' : 'text-red-600 bg-red-50'
                  }`}>
                    {r.jenis_aktif}
                  </span>
                )
              },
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
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
              onClick={() => openEdit(ctxMenu.row)}
            >
              <Pencil className="w-3.5 h-3.5 text-gray-500" />
              Edit
            </button>
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left"
              onClick={() => promptDelete([ctxMenu.row.jenis_id])}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus
            </button>
          </div>
        </>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formData.jenis_id ? 'Edit Group 2' : 'Tambah Group 2'}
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
              Nama <span className="text-red-500">*</span>
            </label>
            <Input
              value={formData.jenis_nama}
              onChange={(e) => setFormData((f) => ({ ...f, jenis_nama: e.target.value }))}
              placeholder="Nama group 2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Kode</label>
            <Input
              value={formData.jenis_kode}
              onChange={(e) => setFormData((f) => ({ ...f, jenis_kode: e.target.value.toUpperCase() }))}
              placeholder="Kode"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Kelompok</label>
            <Select
              value={formData.jenis_kelompok}
              onChange={(v) => setFormData((f) => ({ ...f, jenis_kelompok: v }))}
              options={KELOMPOK_OPTS}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
            <Input
              value={formData.jenis_keterangan}
              onChange={(e) => setFormData((f) => ({ ...f, jenis_keterangan: e.target.value }))}
              placeholder="Keterangan (opsional)"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
            <Select
              value={formData.jenis_aktif}
              onChange={(v) => setFormData((f) => ({ ...f, jenis_aktif: v }))}
              options={AKTIF_FORM_OPTS}
            />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Group 2"
        message={`Yakin ingin menghapus ${deleteIds.length} data? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Group 2"
          refLabel={auditRow.jenis_nama}
          endpoint={`${API.jenisAuditTrail}?jenis_id=${auditRow.jenis_id}`}
        />
      )}

      <UserAuditTrailModal
        open={moduleAuditOpen}
        onClose={() => setModuleAuditOpen(false)}
        modul="Jenis"
      />
    </div>
  )
}
