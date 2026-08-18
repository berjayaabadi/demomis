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
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'


interface GroupRow {
  group_id: string
  group_kode: string
  group_nama: string
  kategori_nama: string | null
  akun_kode: string | null
  akun_wip_kode: string | null
  akun_variance_kode: string | null
}

interface ApiResponse {
  success: boolean
  total: number
  results: GroupRow[]
}

interface AkunResult { akun_id: string; akun_kode: string; akun_nama: string }

// 3 field akun (Inventory/WIP/Variance) — Posting Setup ala AX per item-group.
type AkunField = 'akun_kode' | 'akun_wip_kode' | 'akun_variance_kode'

const EMPTY_FORM = {
  group_id: '',
  group_kode: '',
  group_nama: '',
  kategori_nama: '',
  akun_kode: '',
  akun_wip_kode: '',
  akun_variance_kode: '',
}

export default function ProdukGroupPage() {
  const [data, setData]   = useState<GroupRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: GroupRow } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)

  // 3 field akun (Inventory/WIP/Variance) — search debounced, sama pola dgn
  // offset account di InventoryJournalNamesPage.tsx, digandakan per field.
  const [akunQuery, setAkunQuery]     = useState<Record<AkunField, string>>({ akun_kode: '', akun_wip_kode: '', akun_variance_kode: '' })
  const [akunResults, setAkunResults] = useState<Record<AkunField, AkunResult[]>>({ akun_kode: [], akun_wip_kode: [], akun_variance_kode: [] })
  const [akunOpen, setAkunOpen]       = useState<AkunField | null>(null)
  const akunRefs  = useRef<Partial<Record<AkunField, HTMLDivElement | null>>>({})
  const akunTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<GroupRow | null>(null)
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
    if (!akunOpen) return
    function h(e: MouseEvent) { if (akunRefs.current[akunOpen!]?.contains(e.target as Node)) return; setAkunOpen(null) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [akunOpen])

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

      const r = await apiFetch<ApiResponse>(API.produkGroupList, {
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
    setAkunQuery({ akun_kode: '', akun_wip_kode: '', akun_variance_kode: '' })
    setAuditRow(null)
    setFormOpen(true)
  }

  function openEdit(row: GroupRow) {
    setFormData({
      group_id:           row.group_id,
      group_kode:         row.group_kode ?? '',
      group_nama:         row.group_nama,
      kategori_nama:      row.kategori_nama ?? '',
      akun_kode:          row.akun_kode ?? '',
      akun_wip_kode:      row.akun_wip_kode ?? '',
      akun_variance_kode: row.akun_variance_kode ?? '',
    })
    setAkunQuery({
      akun_kode:          row.akun_kode ?? '',
      akun_wip_kode:      row.akun_wip_kode ?? '',
      akun_variance_kode: row.akun_variance_kode ?? '',
    })
    setAuditRow(row)
    setFormOpen(true)
    setCtxMenu(null)
  }

  function handleAkunInput(field: AkunField, val: string) {
    setAkunQuery(q => ({ ...q, [field]: val }))
    setFormData(f => ({ ...f, [field]: val }))
    if (akunTimer.current) clearTimeout(akunTimer.current)
    if (!val.trim()) { setAkunResults(r => ({ ...r, [field]: [] })); setAkunOpen(null); return }
    akunTimer.current = setTimeout(async () => {
      try {
        const r = await apiFetch<{ success: boolean; results: AkunResult[] }>(`${API.ijnAkunSearch}?q=${encodeURIComponent(val)}`)
        if (r.success) { setAkunResults(res => ({ ...res, [field]: r.results ?? [] })); setAkunOpen(field) }
      } catch { /* silent */ }
    }, 300)
  }

  function selectAkun(field: AkunField, a: AkunResult) {
    setAkunQuery(q => ({ ...q, [field]: `${a.akun_kode} - ${a.akun_nama}` }))
    setFormData(f => ({ ...f, [field]: a.akun_kode }))
    setAkunOpen(null)
    setAkunResults(r => ({ ...r, [field]: [] }))
  }

  async function handleSave() {
    if (!formData.group_nama.trim()) {
      toast.error('Nama group tidak boleh kosong.')
      return
    }
    if (!formData.group_kode.trim()) {
      toast.error('Kode group tidak boleh kosong.')
      return
    }
    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.produkGroupSave, {
        method: 'POST',
        body: toFormBody({
          group_id:           formData.group_id,
          group_kode:         formData.group_kode.toUpperCase(),
          group_nama:         formData.group_nama,
          kategori_nama:      formData.kategori_nama,
          akun_kode:          formData.akun_kode,
          akun_wip_kode:      formData.akun_wip_kode,
          akun_variance_kode: formData.akun_variance_kode,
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
      const r = await apiFetch<{ success: boolean; message: string }>(API.produkGroupDelete, {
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
      setSelectedIds(new Set(data.map((r) => r.group_id)))
    }
  }

  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      <PageHeader
        breadcrumbs={[{ label: 'Klinik', href: '#' }, { label: 'Group Produk' }]}
        title="Group Produk"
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
          placeholder="Cari nama / kode / kategori..."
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
        <DataTable<GroupRow>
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
              cell: (r) => (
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
              key: 'group_nama',
              header: 'Nama Group',
              sortable: true,
              cell: (r) => (
                <button
                  type="button"
                  className="font-medium text-brand-600 hover:underline text-left"
                  onClick={() => openEdit(r)}
                >
                  {r.group_nama}
                </button>
              ),
            },
            {
              key: 'group_kode',
              header: 'Kode',
              sortable: true,
              className: 'w-[110px]',
              cell: (r) => <span>{r.group_kode || '-'}</span>,
            },
            {
              key: 'kategori_nama',
              header: 'Kategori',
              sortable: true,
              cell: (r) => <span className="text-gray-600">{r.kategori_nama || '-'}</span>,
            },
            {
              key: 'akun_kode',
              header: 'Akun Inventory',
              className: 'w-[130px]',
              cell: (r) => <span className="font-mono text-gray-600">{r.akun_kode || '-'}</span>,
            },
            {
              key: 'akun_wip_kode',
              header: 'Akun WIP',
              className: 'w-[130px]',
              cell: (r) => <span className="font-mono text-gray-600">{r.akun_wip_kode || '-'}</span>,
            },
            {
              key: 'akun_variance_kode',
              header: 'Akun Variance',
              className: 'w-[130px]',
              cell: (r) => <span className="font-mono text-gray-600">{r.akun_variance_kode || '-'}</span>,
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
              onClick={() => promptDelete([ctxMenu.row.group_id])}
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
        title={formData.group_id ? 'Edit Group Produk' : 'Tambah Group Produk'}
        width={440}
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
              Kode Group <span className="text-red-500">*</span>
            </label>
            <Input
              value={formData.group_kode}
              onChange={(e) => setFormData((f) => ({ ...f, group_kode: e.target.value.toUpperCase() }))}
              placeholder="Contoh: AM"
              maxLength={20}
            />
            <p className="mt-1 text-[11px] text-gray-400">Kode tidak boleh sama dengan group lain.</p>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Nama Group <span className="text-red-500">*</span>
            </label>
            <Input
              value={formData.group_nama}
              onChange={(e) => setFormData((f) => ({ ...f, group_nama: e.target.value }))}
              placeholder="Nama group produk"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Kategori</label>
            <Input
              value={formData.kategori_nama}
              onChange={(e) => setFormData((f) => ({ ...f, kategori_nama: e.target.value }))}
              placeholder="Nama kategori (opsional)"
            />
          </div>
          {([
            { field: 'akun_kode' as const, label: 'Akun Inventory', help: 'Kosongkan untuk pakai akun Inventory default modul (mis. BOM Journal).' },
            { field: 'akun_wip_kode' as const, label: 'Akun WIP', help: 'Posting Setup ala AX — akun Produksi/WIP saat rakit-bongkar BOM. Kosongkan utk fallback ke Offset Account Journal Name, lalu ke penolakan Post kalau keduanya kosong.' },
            { field: 'akun_variance_kode' as const, label: 'Akun Production Variance', help: 'Kosongkan untuk pakai akun Variance default modul (BOM Journal).' },
          ]).map(({ field, label, help }) => (
            <div key={field}>
              <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
              <div ref={(el) => { akunRefs.current[field] = el }} className="relative">
                <Input
                  value={akunQuery[field]}
                  onChange={(e) => handleAkunInput(field, e.target.value)}
                  onFocus={() => { if (akunResults[field].length > 0) setAkunOpen(field) }}
                  placeholder="Cari kode / nama akun... (opsional)"
                />
                {akunOpen === field && akunResults[field].length > 0 && (
                  <div className="absolute z-50 top-full left-0 mt-1 w-full min-w-[320px] bg-white border border-gray-200 rounded-md shadow-lg max-h-52 overflow-y-auto">
                    {akunResults[field].map(a => (
                      <button
                        key={a.akun_id}
                        type="button"
                        onMouseDown={() => selectAkun(field, a)}
                        className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
                      >
                        <span className="font-mono text-sm text-gray-800 w-[90px] flex-shrink-0">{a.akun_kode}</span>
                        <span className="text-sm text-gray-500 truncate">{a.akun_nama}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <p className="mt-1 text-[11px] text-gray-400">{help}</p>
            </div>
          ))}
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Group Produk"
        message={`Yakin ingin menghapus ${deleteIds.length} group produk? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Group Produk"
          refLabel={`${auditRow.group_nama} (${auditRow.group_kode})`}
          endpoint={`${API.produkGroupAuditTrail}?group_id=${auditRow.group_id}`}
        />
      )}

      <UserAuditTrailModal
        open={moduleAuditOpen}
        onClose={() => setModuleAuditOpen(false)}
        modul="ProdukGroup"
      />
    </div>
  )
}
