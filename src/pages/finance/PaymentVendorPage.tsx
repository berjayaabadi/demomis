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
import { SelectSearch } from '@/components/ui/select-search'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { usePagePerm } from '@/hooks/usePagePerm'

interface PaymentVendorRow {
  payvendor_id:    string
  payvendor_nama:  string
  payvendor_akun:  string | null
  payvendor_aktif: string
  akun_nama:       string | null
}

interface ApiResponse { success: boolean; total: number; results: PaymentVendorRow[] }
interface AkunOption { value: string; label: string; akun_kode: string }

const EMPTY_FORM = { payvendor_id: '', payvendor_nama: '', payvendor_akun: '', payvendor_aktif: 'Aktif' }

export default function PaymentVendorPage() {
  // Hak akses halaman ini (RCUDS) — tombol aksi disembunyikan bila tak berhak.
  const { canCreate, canUpdate, canDelete } = usePagePerm()
  const [data, setData]   = useState<PaymentVendorRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: PaymentVendorRow } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)
  const [akunOpts, setAkunOpts]     = useState<AkunOption[]>([])

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<PaymentVendorRow | null>(null)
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

  const searchAkun = useCallback((q: string) => {
    apiFetch<{ success: boolean; results: AkunOption[] }>(`${API.paymentMethodAkunSearch}?query=${encodeURIComponent(q)}`)
      .then(r => { if (r.success) setAkunOpts(r.results.map(a => ({ value: a.akun_kode, label: `${a.akun_kode} — ${a.label}`, akun_kode: a.akun_kode }))) })
      .catch(() => {})
  }, [])

  const fetchData = useCallback(async (pg: number, q: string, lim: number, srt: { field: string; dir: SortDir } | null = null) => {
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim) }
      if (q) body.query = q
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir }
      const r = await apiFetch<ApiResponse>(API.paymentVendorList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { fetchData(page, search, limit, sort) }, [fetchData, page, search, limit, sort])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setPage(1) }

  function openAdd() { setFormData(EMPTY_FORM); setAkunOpts([]); setAuditRow(null); setFormOpen(true) }

  function openEdit(row: PaymentVendorRow) {
    setFormData({
      payvendor_id: row.payvendor_id, payvendor_nama: row.payvendor_nama,
      payvendor_akun: row.payvendor_akun ?? '', payvendor_aktif: row.payvendor_aktif || 'Aktif',
    })
    setAkunOpts(row.payvendor_akun ? [{ value: row.payvendor_akun, label: `${row.payvendor_akun} — ${row.akun_nama ?? ''}`, akun_kode: row.payvendor_akun }] : [])
    setAuditRow(row)
    setFormOpen(true)
    setCtxMenu(null)
  }

  async function handleSave() {
    if (!formData.payvendor_nama.trim()) { toast.error('Nama vendor wajib diisi.'); return }
    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.paymentVendorSave, {
        method: 'POST',
        body: toFormBody({
          payvendor_id: formData.payvendor_id, payvendor_nama: formData.payvendor_nama.trim(),
          payvendor_akun: formData.payvendor_akun, payvendor_aktif: formData.payvendor_aktif,
        }),
      })
      if (r.success) { toast.success(r.message); setFormOpen(false); fetchData(page, search, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal menyimpan data.') }
    finally { setFormSaving(false) }
  }

  function promptDelete(ids: string[]) { setDeleteIds(ids); setDeleteConfirm(true); setCtxMenu(null) }

  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.paymentVendorDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) { toast.success(r.message); setSelectedIds(new Set()); fetchData(page, search, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal menghapus data.') }
    finally { setDeleting(false); setDeleteConfirm(false) }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }
  function toggleSelectAll() {
    if (selectedIds.size === data.length && data.length > 0) setSelectedIds(new Set())
    else setSelectedIds(new Set(data.map((r) => r.payvendor_id)))
  }

  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Payment Vendor' }]} title="Payment Vendor" />

      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAdd} style={{ zoom: '90%' }}>New</Button>
        )}
        {canDelete && (
          <Button size="sm" variant="danger" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
            disabled={selectedIds.size === 0} onClick={() => promptDelete(Array.from(selectedIds))} style={{ zoom: '90%' }}>
            Delete{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </Button>
        )}
        <ToolbarDivider />
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari nama vendor / akun..." />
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
        <DataTable<PaymentVendorRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.payvendor_id}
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
            ? ctxMenu.row.payvendor_id === r.payvendor_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.payvendor_id) ? 'bg-blue-50' : undefined}
          columns={[
            {
              key: '_check',
              header: (<input type="checkbox" checked={allSelected} ref={(el) => { if (el) el.indeterminate = someSelected }} onChange={toggleSelectAll} className="cursor-pointer" />),
              className: 'w-[36px]', align: 'center',
              cell: (r) => (<input type="checkbox" checked={selectedIds.has(r.payvendor_id)} onChange={() => toggleSelect(r.payvendor_id)} onClick={(e) => e.stopPropagation()} className="cursor-pointer" />),
            },
            {
              key: 'payvendor_nama', header: 'Nama Vendor', sortable: true,
              cell: (r) => (<button type="button" className="font-medium text-brand-600 hover:underline text-left" onClick={() => openEdit(r)}>{r.payvendor_nama}</button>),
            },
            { key: 'payvendor_akun', header: 'Ledger Account', className: 'w-[130px]', cell: (r) => <span className="font-mono text-gray-700">{r.payvendor_akun || '-'}</span> },
            { key: 'akun_nama', header: 'Nama Akun', cell: (r) => <span className="text-gray-600 truncate">{r.akun_nama || '-'}</span> },
            {
              key: 'payvendor_aktif', header: 'Status', className: 'w-[100px]',
              cell: (r) => (<span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${r.payvendor_aktif === 'Aktif' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{r.payvendor_aktif}</span>),
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={setPage} onRefresh={() => fetchData(page, search, limit, sort)} />

      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[180px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openEdit(ctxMenu.row)}>
              <Pencil className="w-3.5 h-3.5 text-gray-500" /> Edit
            </button>
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left" onClick={() => promptDelete([ctxMenu.row.payvendor_id])}>
              <Trash2 className="w-3.5 h-3.5" /> Hapus
            </button>
          </div>
        </>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formData.payvendor_id ? 'Edit Payment Vendor' : 'Tambah Payment Vendor'}
        width={460}
        centered
        bodyPadding
        headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Batal</Button>
            {/* TAMBAH butuh C, EDIT butuh U — syarat menyesuaikan mode modal. */}
            <Button variant="primary" size="sm" onClick={handleSave}
              disabled={formSaving || !(formData.payvendor_id ? canUpdate : canCreate)}
              title={(formData.payvendor_id ? canUpdate : canCreate) ? undefined : `Butuh hak akses ${formData.payvendor_id ? 'Update (U)' : 'Create (C)'} pada menu ini.`}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Nama Vendor <span className="text-red-500">*</span></label>
              <Input value={formData.payvendor_nama} onChange={(e) => setFormData((f) => ({ ...f, payvendor_nama: e.target.value }))} placeholder="Contoh: Traveloka" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
              <SmallSelect value={formData.payvendor_aktif} onChange={(v) => setFormData((f) => ({ ...f, payvendor_aktif: v }))}
                options={[{ value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Ledger Account (COA) <span className="text-gray-400 font-normal">(opsional)</span></label>
            <SelectSearch value={formData.payvendor_akun} options={akunOpts}
              onChange={(v) => setFormData((f) => ({ ...f, payvendor_akun: v }))} onSearch={searchAkun}
              placeholder="Cari kode / nama akun..." searchPlaceholder="Ketik kode / nama akun..." />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Payment Vendor"
        message={`Yakin ingin menghapus ${deleteIds.length} vendor? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Payment Vendor"
          refLabel={auditRow.payvendor_nama}
          endpoint={`${API.paymentVendorAuditTrail}?nama=${encodeURIComponent(auditRow.payvendor_nama)}`}
        />
      )}

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="PaymentVendor" />
    </div>
  )
}
