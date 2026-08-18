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
import { SmallSelect } from '@/components/ui/small-select'
import { SelectSearch, type SelectSearchOption } from '@/components/ui/select-search'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { formatDateTime } from '@/lib/date'

// ── Types ────────────────────────────────────────────────────────────────────

interface AkunRow {
  akun_id:               string
  akun_kode:              string
  akun_nama:              string
  akun_jenis:             string | null
  akun_saldo:             string
  akun_parent:            string | null
  akun_parent_kode:       string | null
  akun_level:             number | null
  akun_aktiva:            number
  akun_usia_penyusutan:   number | null
  akun_departemen:        number | null
  akun_aktif:             string
  akun_creator:           string | null
  akun_date_create:       string | null
  akun_update:            string | null
  akun_date_update:       string | null
  parent_nama:            string | null
}

interface ApiResponse { success: boolean; total: number; results: AkunRow[] }
interface AkunOption extends SelectSearchOption { akun_kode: string }

const JENIS_OPTS = [
  { value: '', label: '— Pilih Jenis —' },
  { value: 'Neraca', label: 'Neraca' },
  { value: 'Laba Rugi', label: 'Laba Rugi' },
  { value: 'Cashflow', label: 'Cashflow' },
  { value: 'Equity', label: 'Equity' },
]

const SALDO_OPTS = [
  { value: 'Debet', label: 'Debet' },
  { value: 'Kredit', label: 'Kredit' },
]

const AKTIF_OPTS = [
  { value: 'Aktif', label: 'Aktif' },
  { value: 'Tidak Aktif', label: 'Tidak Aktif' },
]

const EMPTY_FORM = {
  akun_id:              '',
  akun_kode:             '',
  akun_nama:             '',
  akun_jenis:            '',
  akun_saldo:            'Debet',
  akun_parent_kode:      '',
  akun_aktiva:           false,
  akun_usia_penyusutan:  '',
  akun_aktif:            'Aktif',
}

export default function MainAccountPage() {
  const [data, setData]   = useState<AkunRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: AkunRow } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)
  const [parentOpts, setParentOpts] = useState<AkunOption[]>([])

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<AkunRow | null>(null)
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

      const r = await apiFetch<ApiResponse>(API.akunList, {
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

  const searchParent = useCallback((q: string, excludeKode?: string) => {
    const params = new URLSearchParams({ query: q })
    if (excludeKode) params.set('exclude', excludeKode)
    apiFetch<{ success: boolean; results: { akun_kode: string; label: string }[] }>(`${API.akunParentSearch}?${params.toString()}`)
      .then(r => { if (r.success) setParentOpts(r.results.map(a => ({ value: a.akun_kode, label: a.label, akun_kode: a.akun_kode, code: a.akun_kode }))) })
      .catch(() => {})
  }, [])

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
    setParentOpts([])
    setAuditRow(null)
    setFormOpen(true)
  }

  function openEdit(row: AkunRow) {
    setFormData({
      akun_id:              row.akun_id,
      akun_kode:             row.akun_kode,
      akun_nama:             row.akun_nama,
      akun_jenis:            row.akun_jenis ?? '',
      akun_saldo:            row.akun_saldo ?? 'Debet',
      akun_parent_kode:      row.akun_parent_kode ?? '',
      akun_aktiva:           row.akun_aktiva === 1,
      akun_usia_penyusutan:  row.akun_usia_penyusutan != null ? String(row.akun_usia_penyusutan) : '',
      akun_aktif:            row.akun_aktif ?? 'Aktif',
    })
    setParentOpts(row.akun_parent_kode
      ? [{ value: row.akun_parent_kode, label: `${row.akun_parent_kode} - ${row.parent_nama ?? ''}`, akun_kode: row.akun_parent_kode, code: row.akun_parent_kode }]
      : [])
    setAuditRow(row)
    setFormOpen(true)
    setCtxMenu(null)
  }

  async function handleSave() {
    if (!formData.akun_kode.trim()) {
      toast.error('Kode akun tidak boleh kosong.')
      return
    }
    if (!formData.akun_nama.trim()) {
      toast.error('Nama akun tidak boleh kosong.')
      return
    }
    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.akunSave, {
        method: 'POST',
        body: toFormBody({
          akun_id:              formData.akun_id,
          akun_kode:             formData.akun_kode,
          akun_nama:             formData.akun_nama,
          akun_jenis:            formData.akun_jenis,
          akun_saldo:            formData.akun_saldo,
          akun_parent_kode:      formData.akun_parent_kode,
          akun_aktiva:           formData.akun_aktiva ? '1' : '0',
          akun_usia_penyusutan:  formData.akun_usia_penyusutan,
          akun_aktif:            formData.akun_aktif,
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
      const r = await apiFetch<{ success: boolean; message: string }>(API.akunDelete, {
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
      setSelectedIds(new Set(data.map((r) => r.akun_id)))
    }
  }

  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length
  const isEditing    = !!formData.akun_id

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      <PageHeader
        breadcrumbs={[{ label: 'Accounting', href: '#' }, { label: 'Main Account' }]}
        title="Main Account (Chart of Accounts)"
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
          variant="outline-danger"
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
          placeholder="Cari kode / nama akun..."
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
        <DataTable<AkunRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.akun_id}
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
            ? ctxMenu.row.akun_id === r.akun_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.akun_id) ? 'bg-blue-50' : undefined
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
                  checked={selectedIds.has(r.akun_id)}
                  onChange={() => toggleSelect(r.akun_id)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer"
                />
              ),
            },
            {
              key: 'akun_kode',
              header: 'Kode',
              sortable: true,
              className: 'w-[110px]',
              cell: (r) => (
                <button
                  type="button"
                  className="font-mono font-medium text-brand-600 hover:underline text-left"
                  onClick={() => openEdit(r)}
                >
                  {r.akun_kode}
                </button>
              ),
            },
            {
              key: 'akun_nama',
              header: 'Nama Akun',
              sortable: true,
              nowrap: false,
              cell: (r) => <span className="text-gray-800">{r.akun_nama}</span>,
            },
            {
              key: 'akun_jenis',
              header: 'Jenis',
              sortable: true,
              className: 'w-[100px]',
              cell: (r) => <span className="text-gray-600">{r.akun_jenis || '-'}</span>,
            },
            {
              key: 'akun_saldo',
              header: 'Saldo Normal',
              className: 'w-[100px]',
              cell: (r) => <span className="text-gray-600">{r.akun_saldo}</span>,
            },
            {
              key: 'akun_parent_kode',
              header: 'Parent',
              className: 'w-[160px]',
              cell: (r) => <span className="text-gray-500 text-xs">{r.akun_parent_kode ? `${r.akun_parent_kode} - ${r.parent_nama ?? ''}` : '-'}</span>,
            },
            {
              key: 'akun_aktif',
              header: 'Status',
              sortable: true,
              className: 'w-[90px]',
              align: 'center',
              cell: (r) => {
                const isAktif = r.akun_aktif === 'Aktif'
                return (
                  <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
                    isAktif ? 'text-green-600 bg-green-50' : 'text-red-600 bg-red-50'
                  }`}>
                    {r.akun_aktif}
                  </span>
                )
              },
            },
            {
              key: 'akun_creator',
              header: 'Dibuat Oleh',
              className: 'w-[130px]',
              cell: (r) => <span className="text-gray-400 text-xs">{r.akun_creator || '-'}</span>,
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
              onClick={() => promptDelete([ctxMenu.row.akun_id])}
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
        title={isEditing ? 'Edit Main Account' : 'Tambah Main Account'}
        width={520}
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
              Kode Akun <span className="text-red-500">*</span>
            </label>
            <Input
              value={formData.akun_kode}
              onChange={(e) => setFormData((f) => ({ ...f, akun_kode: e.target.value }))}
              placeholder="mis. 1110000"
              disabled={isEditing}
              className={isEditing ? 'font-mono bg-gray-100 text-gray-500' : 'font-mono'}
            />
            {isEditing && (
              <p className="mt-1 text-[11px] text-gray-400">Kode akun tidak dapat diubah setelah dibuat.</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Nama Akun <span className="text-red-500">*</span>
            </label>
            <Input
              value={formData.akun_nama}
              onChange={(e) => setFormData((f) => ({ ...f, akun_nama: e.target.value }))}
              placeholder="Nama akun"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Jenis</label>
              <SmallSelect
                value={formData.akun_jenis}
                onChange={(v) => setFormData((f) => ({ ...f, akun_jenis: v }))}
                options={JENIS_OPTS}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Saldo Normal</label>
              <SmallSelect
                value={formData.akun_saldo}
                onChange={(v) => setFormData((f) => ({ ...f, akun_saldo: v }))}
                options={SALDO_OPTS}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Parent Account</label>
            <SelectSearch
              value={formData.akun_parent_kode}
              options={parentOpts}
              onChange={(v) => setFormData((f) => ({ ...f, akun_parent_kode: v }))}
              onSearch={(q) => searchParent(q, isEditing ? formData.akun_kode : undefined)}
              placeholder="— Tanpa Parent —"
              searchPlaceholder="Cari kode / nama akun..."
            />
          </div>

          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <label className="flex items-center gap-2 text-xs font-medium text-gray-600 mb-1">
                <input
                  type="checkbox"
                  checked={formData.akun_aktiva}
                  onChange={(e) => setFormData((f) => ({ ...f, akun_aktiva: e.target.checked, akun_usia_penyusutan: e.target.checked ? f.akun_usia_penyusutan : '' }))}
                  className="cursor-pointer"
                />
                Aktiva Tetap (dapat disusutkan)
              </label>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Usia Penyusutan (bulan)</label>
              <Input
                type="number"
                min={0}
                value={formData.akun_usia_penyusutan}
                onChange={(e) => setFormData((f) => ({ ...f, akun_usia_penyusutan: e.target.value }))}
                disabled={!formData.akun_aktiva}
                placeholder="-"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
            <SmallSelect
              value={formData.akun_aktif}
              onChange={(v) => setFormData((f) => ({ ...f, akun_aktif: v }))}
              options={AKTIF_OPTS}
            />
          </div>

          {isEditing && auditRow?.akun_date_create && (
            <p className="text-[11px] text-gray-400">
              Dibuat: {formatDateTime(auditRow.akun_date_create)}
              {auditRow.akun_creator ? ` oleh ${auditRow.akun_creator}` : ''}
            </p>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Main Account"
        message={`Yakin ingin menghapus ${deleteIds.length} akun? Akun yang sudah memiliki transaksi atau menjadi parent akun lain tidak dapat dihapus.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Akun"
          refLabel={`${auditRow.akun_kode} - ${auditRow.akun_nama}`}
          endpoint={`${API.akunAuditTrail}?akun_id=${auditRow.akun_id}`}
        />
      )}

      <UserAuditTrailModal
        open={moduleAuditOpen}
        onClose={() => setModuleAuditOpen(false)}
        modul="Akun"
      />
    </div>
  )
}
