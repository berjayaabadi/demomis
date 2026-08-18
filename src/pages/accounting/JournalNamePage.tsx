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
import { SmallSelect, type SmallSelectOption } from '@/components/ui/small-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { formatDateTime } from '@/lib/date'

// ── Types ────────────────────────────────────────────────────────────────────

interface JournalNameRow {
  journal_name_id:        string
  jn_name:                 string
  jn_description:          string
  jn_modul:                string
  jn_voucher_series:       string | null
  jn_journal_prefix:       string | null
  jn_account_type:         string
  jn_private_user_group:   string | null
  jn_aktif:                string
  jn_creator:              string | null
  jn_date_create:          string | null
  jn_update:               string | null
  jn_date_update:          string | null
  private_user_group_nama: string | null
}

interface ApiResponse { success: boolean; total: number; results: JournalNameRow[] }

const MODUL_OPTS: SmallSelectOption[] = [
  { value: 'General Journal',          label: 'General Journal' },
  { value: 'Vendor Payment Journal',   label: 'Vendor Payment Journal' },
  { value: 'Customer Payment Journal', label: 'Customer Payment Journal' },
]

// Modul yang menomori voucher GL sendiri saat Post — Voucher Series wajib diisi.
// Harus sinkron dgn JournalName::MODUL_BUTUH_VOUCHER di backend.
const MODUL_BUTUH_VOUCHER = ['Vendor Payment Journal', 'Customer Payment Journal', 'General Journal']

/** Prefix hanya boleh HURUF BESAR + angka — sama seperti normalisasi backend. */
function normalizePrefix(v: string) {
  return v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20)
}

const ACCOUNT_TYPE_OPTS: SmallSelectOption[] = [
  { value: 'Ledger', label: 'Ledger' },
  { value: 'Bank', label: 'Bank' },
  { value: 'Customer', label: 'Customer' },
  { value: 'Vendor', label: 'Vendor' },
]

const AKTIF_OPTS: SmallSelectOption[] = [
  { value: 'Aktif', label: 'Aktif' },
  { value: 'Tidak Aktif', label: 'Tidak Aktif' },
]

const EMPTY_FORM = {
  journal_name_id:       '',
  jn_name:               '',
  jn_description:        '',
  jn_modul:              'General Journal',
  jn_voucher_series:     '',
  jn_journal_prefix:     '',
  jn_account_type:       'Ledger',
  jn_private_user_group: '',
  jn_aktif:              'Aktif',
}

export default function JournalNamePage() {
  const [data, setData]   = useState<JournalNameRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: JournalNameRow } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)
  const [privateGroupOpts, setPrivateGroupOpts] = useState<SmallSelectOption[]>([])

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<JournalNameRow | null>(null)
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

  // Load private_user_group options once for the "Private for User Group" dropdown.
  useEffect(() => {
    apiFetch<{ success: boolean; results: { value: string; label: string }[] }>(API.journalNamePrivateGroupList)
      .then(r => {
        if (r.success) {
          setPrivateGroupOpts([{ value: '', label: '— Semua User Group —' }, ...r.results])
        }
      })
      .catch(() => {})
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

      const r = await apiFetch<ApiResponse>(API.journalNameList, {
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

  function openEdit(row: JournalNameRow) {
    setFormData({
      journal_name_id:       row.journal_name_id,
      jn_name:               row.jn_name,
      jn_description:        row.jn_description ?? '',
      jn_modul:              row.jn_modul ?? 'General Journal',
      jn_voucher_series:     row.jn_voucher_series ?? '',
      jn_journal_prefix:     row.jn_journal_prefix ?? '',
      jn_account_type:       row.jn_account_type ?? 'Ledger',
      jn_private_user_group: row.jn_private_user_group ?? '',
      jn_aktif:              row.jn_aktif ?? 'Aktif',
    })
    setAuditRow(row)
    setFormOpen(true)
    setCtxMenu(null)
  }

  async function handleSave() {
    if (!formData.jn_name.trim()) {
      toast.error('Name tidak boleh kosong.')
      return
    }
    if (!formData.jn_description.trim()) {
      toast.error('Description tidak boleh kosong.')
      return
    }
    if (MODUL_BUTUH_VOUCHER.includes(formData.jn_modul) && !formData.jn_voucher_series.trim()) {
      toast.error(`Voucher Series wajib diisi untuk modul ${formData.jn_modul}.`)
      return
    }
    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.journalNameSave, {
        method: 'POST',
        body: toFormBody({
          journal_name_id:       formData.journal_name_id,
          jn_name:               formData.jn_name,
          jn_description:        formData.jn_description,
          jn_modul:              formData.jn_modul,
          jn_voucher_series:     formData.jn_voucher_series,
          jn_journal_prefix:     formData.jn_journal_prefix,
          jn_account_type:       formData.jn_account_type,
          jn_private_user_group: formData.jn_private_user_group,
          jn_aktif:              formData.jn_aktif,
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
      const r = await apiFetch<{ success: boolean; message: string }>(API.journalNameDelete, {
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
      setSelectedIds(new Set(data.map((r) => r.journal_name_id)))
    }
  }

  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length
  const isEditing    = !!formData.journal_name_id

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      <PageHeader
        breadcrumbs={[{ label: 'Accounting', href: '#' }, { label: 'Journal Names' }]}
        title="Journal Names"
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
          placeholder="Cari name / description..."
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
        <DataTable<JournalNameRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.journal_name_id}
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
            ? ctxMenu.row.journal_name_id === r.journal_name_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.journal_name_id) ? 'bg-blue-50' : undefined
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
                  checked={selectedIds.has(r.journal_name_id)}
                  onChange={() => toggleSelect(r.journal_name_id)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer"
                />
              ),
            },
            {
              key: 'jn_name',
              header: 'Name',
              sortable: true,
              className: 'w-[110px]',
              cell: (r) => (
                <button
                  type="button"
                  className="font-mono font-medium text-brand-600 hover:underline text-left"
                  onClick={() => openEdit(r)}
                >
                  {r.jn_name}
                </button>
              ),
            },
            {
              key: 'jn_description',
              header: 'Description',
              sortable: true,
              nowrap: false,
              cell: (r) => <span className="text-gray-800">{r.jn_description}</span>,
            },
            {
              key: 'jn_modul',
              header: 'Modul',
              sortable: true,
              className: 'w-[160px]',
              cell: (r) => <span className="text-gray-600">{r.jn_modul}</span>,
            },
            {
              key: 'jn_voucher_series',
              header: 'Voucher Series',
              className: 'w-[110px]',
              cell: (r) => r.jn_voucher_series
                ? <span className="font-mono text-gray-600">{r.jn_voucher_series}</span>
                : <span className="text-gray-300">-</span>,
            },
            {
              key: 'jn_account_type',
              header: 'Account Type',
              className: 'w-[110px]',
              cell: (r) => <span className="text-gray-600">{r.jn_account_type}</span>,
            },
            {
              key: 'jn_private_user_group',
              header: 'Private for User Group',
              className: 'w-[160px]',
              cell: (r) => <span className="text-gray-500 text-xs">{r.private_user_group_nama || '-'}</span>,
            },
            {
              key: 'jn_aktif',
              header: 'Status',
              sortable: true,
              className: 'w-[90px]',
              align: 'center',
              cell: (r) => {
                const isAktif = r.jn_aktif === 'Aktif'
                return (
                  <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
                    isAktif ? 'text-green-600 bg-green-50' : 'text-red-600 bg-red-50'
                  }`}>
                    {r.jn_aktif}
                  </span>
                )
              },
            },
            {
              key: 'jn_creator',
              header: 'Dibuat Oleh',
              className: 'w-[130px]',
              cell: (r) => <span className="text-gray-400 text-xs">{r.jn_creator || '-'}</span>,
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
              onClick={() => promptDelete([ctxMenu.row.journal_name_id])}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus
            </button>
          </div>
        </>
      )}

      {/* Add / Edit Modal — layout meniru group "General" D365 F&O Journal Names */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={isEditing ? 'Edit Journal Name' : 'Tambah Journal Name'}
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Name <span className="text-red-500">*</span>
              </label>
              <Input
                value={formData.jn_name}
                onChange={(e) => setFormData((f) => ({ ...f, jn_name: e.target.value }))}
                placeholder="mis. BDJ"
                disabled={isEditing}
                className={isEditing ? 'font-mono bg-gray-100 text-gray-500' : 'font-mono'}
              />
              {isEditing && (
                <p className="mt-1 text-[11px] text-gray-400">Name tidak dapat diubah setelah dibuat.</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Description <span className="text-red-500">*</span>
              </label>
              <Input
                value={formData.jn_description}
                onChange={(e) => setFormData((f) => ({ ...f, jn_description: e.target.value }))}
                placeholder="mis. Bank Disbursement Journal"
              />
            </div>
          </div>

          <fieldset className="border border-gray-200 rounded-md px-3 pt-2 pb-3">
            <legend className="px-1 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">General</legend>
            <div className="flex flex-col gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Modul</label>
                <SmallSelect
                  value={formData.jn_modul}
                  onChange={(v) => setFormData((f) => ({ ...f, jn_modul: v }))}
                  options={MODUL_OPTS}
                />
              </div>

              {/* Penomoran — dua nomor terpisah seperti AX: nomor dokumen jurnal
                  (dibuat saat Draft) dan nomor voucher GL (dibuat saat Post). */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Voucher Series
                    {MODUL_BUTUH_VOUCHER.includes(formData.jn_modul) && <span className="text-red-500"> *</span>}
                  </label>
                  <Input
                    value={formData.jn_voucher_series}
                    onChange={(e) => setFormData((f) => ({ ...f, jn_voucher_series: normalizePrefix(e.target.value) }))}
                    placeholder="mis. VPAY"
                    className="font-mono"
                  />
                  <p className="mt-1 text-[11px] text-gray-400">
                    Prefix nomor voucher GL, dibuat saat Post{formData.jn_voucher_series
                      ? ` — ${formData.jn_voucher_series}-${String(new Date().getFullYear()).slice(2)}-000001`
                      : '.'}
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Journal Prefix</label>
                  <Input
                    value={formData.jn_journal_prefix}
                    onChange={(e) => setFormData((f) => ({ ...f, jn_journal_prefix: normalizePrefix(e.target.value) }))}
                    placeholder="mis. VPJ"
                    className="font-mono"
                  />
                  <p className="mt-1 text-[11px] text-gray-400">
                    Prefix nomor dokumen jurnal, dibuat saat Draft{formData.jn_journal_prefix
                      ? ` — ${formData.jn_journal_prefix}-${String(new Date().getFullYear()).slice(2)}-000001`
                      : '.'}
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Account Type</label>
                <SmallSelect
                  value={formData.jn_account_type}
                  onChange={(v) => setFormData((f) => ({ ...f, jn_account_type: v }))}
                  options={ACCOUNT_TYPE_OPTS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Private for User Group</label>
                <SmallSelect
                  value={formData.jn_private_user_group}
                  onChange={(v) => setFormData((f) => ({ ...f, jn_private_user_group: v }))}
                  options={privateGroupOpts}
                  placeholder="— Semua User Group —"
                />
              </div>
            </div>
          </fieldset>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
            <SmallSelect
              value={formData.jn_aktif}
              onChange={(v) => setFormData((f) => ({ ...f, jn_aktif: v }))}
              options={AKTIF_OPTS}
            />
          </div>

          {isEditing && auditRow?.jn_date_create && (
            <p className="text-[11px] text-gray-400">
              Dibuat: {formatDateTime(auditRow.jn_date_create)}
              {auditRow.jn_creator ? ` oleh ${auditRow.jn_creator}` : ''}
            </p>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Journal Name"
        message={`Yakin ingin menghapus ${deleteIds.length} journal name? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Journal Name"
          refLabel={`${auditRow.jn_name} - ${auditRow.jn_description}`}
          endpoint={`${API.journalNameAuditTrail}?journal_name_id=${auditRow.journal_name_id}`}
        />
      )}

      <UserAuditTrailModal
        open={moduleAuditOpen}
        onClose={() => setModuleAuditOpen(false)}
        modul="JournalName"
      />
    </div>
  )
}
