import { useState, useEffect, useCallback, useRef } from 'react'
import { RefreshCw, Search, Trash2, History } from 'lucide-react'
import { toast } from 'sonner'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarDivider, ToolbarSearch } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { Select } from '@/components/ui/select'
import { SmallSelect } from '@/components/ui/small-select'
import { DatePicker } from '@/components/ui/date-picker'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'

const TYPE_OPTS = [
  { value: '', label: 'Semua Type' },
  { value: 'Medis', label: 'Medis' },
  { value: 'Non Medis', label: 'Non Medis' },
  { value: 'Medical', label: 'Medical' },
  { value: 'Medical MASC', label: 'Medical MASC' },
  { value: 'Aesthetic', label: 'Aesthetic' },
]

const STATUS_OPTS = [
  { value: 'Open', label: 'Open' },
  { value: 'Tindakan', label: 'Tindakan' },
  { value: 'Selesai', label: 'Selesai' },
  { value: 'Cancel', label: 'Cancel' },
]

interface TindakanRow {
  rmtm_id: string
  rmtm_rekammedis: string
  rmtm_norm: string | null
  rmtm_cabang: string
  rmtm_status: string
  tanggal: string
  account: string | null
  nama: string | null
  source: string | null
  type: string | null
  resource: string | null
  keterangan: string | null
  jam_datang: string | null
  jam_tindakan: string | null
  jam_selesai: string | null
}

interface ApiResponse {
  success: boolean
  total: number
  results: TindakanRow[]
}

interface ResourceOption { user_id: string; user_name: string; user_nama: string }

interface DetailRow {
  rmt_id: string
  rmt_treatmentkode: string | null
  rmt_treatmentname: string | null
  rmt_type: string
  rmt_asistensi: string | null
  rmt_qty: string | null
  rmt_catatan: string | null
  rmt_status: string
}

function fmtDateTime(v?: string | null) {
  if (!v) return '-'
  const [d, t] = v.split(' ')
  const [y, m, dd] = d.split('-')
  return `${dd}-${m}-${y}${t ? ' ' + t.slice(0, 5) : ''}`
}

function fmtTime(v?: string | null) {
  if (!v) return '-'
  return v.slice(0, 5)
}

function statusColor(s: string) {
  return s === 'Selesai' ? 'text-green-600 bg-green-50'
    : s === 'Cancel'     ? 'text-red-600 bg-red-50'
    : s === 'Tindakan'   ? 'text-blue-600 bg-blue-50'
    : 'text-yellow-700 bg-yellow-50'
}

export default function TindakanPage() {
  const [data, setData] = useState<TindakanRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')

  const today = () => new Date().toISOString().slice(0, 10)
  const [dateFrom, setDateFrom] = useState(today)
  const [dateTo, setDateTo]     = useState(today)
  const [filterType, setFilterType] = useState('')
  const [filterResource, setFilterResource] = useState('')

  const [resourceOpts, setResourceOpts] = useState<{ value: string; label: string }[]>([])

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: TindakanRow } | null>(null)

  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()
  const tableContainerRef = useRef<HTMLDivElement>(null)

  // Edit modal (status master saja — tidak ada Add)
  const [editOpen, setEditOpen]   = useState(false)
  const [editRow, setEditRow]     = useState<TindakanRow | null>(null)
  const [editStatus, setEditStatus] = useState('')
  const [editSaving, setEditSaving] = useState(false)

  // Detail tindakan modal ("Rekam Medis")
  const [detailOpen, setDetailOpen]   = useState(false)
  const [detailRow, setDetailRow]     = useState<TindakanRow | null>(null)
  const [detailRows, setDetailRows]   = useState<DetailRow[]>([])
  const [detailLoading, setDetailLoading] = useState(false)

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<TindakanRow | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  // Fetch resource list when cabang changes
  useEffect(() => {
    if (!selectedCabang) return
    setFilterResource('')
    apiFetch<{ success: boolean; data: ResourceOption[] }>(
      `${API.tindakanResourceList}?cabang=${encodeURIComponent(selectedCabang)}`
    ).then((res) => {
      if (res.success) {
        setResourceOpts(res.data.map((r) => ({ value: r.user_id, label: r.user_nama })))
      }
    }).catch(() => {})
  }, [selectedCabang])

  // Dynamic page limit based on container height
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
    pg: number, cab: string, df: string, dt: string, tp: string, res: string, q: string, lim: number,
    srt: { field: string; dir: SortDir } | null = null,
  ) => {
    if (!cab) return
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = {
        cabang: cab,
        start: String((pg - 1) * lim),
        limit: String(lim),
      }
      if (df)  body.date_from = df
      if (dt)  body.date_to = dt
      if (tp)  body.app_type = tp
      if (res) body.resource = res
      if (q)   body.query = q
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) {
        body.sort_field = srt.field
        body.sort_dir   = srt.dir ?? 'asc'
      }

      const r = await apiFetch<ApiResponse>(API.tindakanList, {
        method: 'POST',
        body: toFormBody(body),
      })
      if (!r.success) {
        setError('Gagal memuat data dari server.')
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
    if (selectedCabang) {
      fetchData(page, selectedCabang, dateFrom, dateTo, filterType, filterResource, search, limit, sort)
    }
  }, [fetchData, page, selectedCabang, dateFrom, dateTo, filterType, filterResource, search, limit, sort])

  function handleSearch() {
    setSearch(searchInput)
    setPage(1)
  }

  function handleReset() {
    setSearchInput('')
    setSearch('')
    setDateFrom(today())
    setDateTo(today())
    setFilterType('')
    setFilterResource('')
    setPage(1)
    setSort(null)
  }

  function openEdit(row: TindakanRow) {
    setEditRow(row)
    setEditStatus(row.rmtm_status)
    setAuditRow(row)
    setEditOpen(true)
    setCtxMenu(null)
  }

  async function handleSaveEdit() {
    if (!editRow) return
    setEditSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.tindakanSave, {
        method: 'POST',
        body: toFormBody({ rmtm_id: editRow.rmtm_id, rmtm_status: editStatus }),
      })
      if (r.success) {
        toast.success(r.message)
        setEditOpen(false)
        fetchData(page, selectedCabang, dateFrom, dateTo, filterType, filterResource, search, limit, sort)
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menyimpan data.')
    } finally {
      setEditSaving(false)
    }
  }

  async function openDetail(row: TindakanRow) {
    setDetailRow(row)
    setDetailOpen(true)
    setDetailLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; results: DetailRow[] }>(API.tindakanDetail, {
        method: 'POST',
        body: toFormBody({ rmtm_rekammedis: row.rmtm_rekammedis }),
      })
      setDetailRows(r.success ? (r.results ?? []) : [])
    } catch {
      setDetailRows([])
    } finally {
      setDetailLoading(false)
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
      const r = await apiFetch<{ success: boolean; message: string }>(API.tindakanDelete, {
        method: 'POST',
        body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) {
        toast.success(r.message)
        setSelectedIds(new Set())
        fetchData(page, selectedCabang, dateFrom, dateTo, filterType, filterResource, search, limit, sort)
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
      setSelectedIds(new Set(data.map((r) => r.rmtm_id)))
    }
  }

  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      <PageHeader
        breadcrumbs={[{ label: 'Klinik', href: '#' }, { label: 'Tindakan' }]}
        title="Daftar Tindakan"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={(kode) => { setSelectedCabang(kode); setPage(1) }}
          />
        }
      />

      <Toolbar className="border-gray-300">
        <Button
          size="sm"
          variant="danger"
          icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
          disabled={selectedIds.size === 0}
          onClick={() => promptDelete(Array.from(selectedIds))}
          style={{ zoom: '90%' }}
        >
          Delete{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
        </Button>

        <ToolbarDivider />

        <DatePicker value={dateFrom} onChange={(v) => { setDateFrom(v); setPage(1) }} placeholder="Dari" />
        <span className="text-gray-400 text-xs">–</span>
        <DatePicker value={dateTo} onChange={(v) => { setDateTo(v); setPage(1) }} placeholder="Sampai" />

        <ToolbarDivider />

        <Select
          value={filterType}
          onChange={(v) => { setFilterType(v); setPage(1) }}
          options={TYPE_OPTS}
          placeholder="Semua Type"
        />

        <ToolbarDivider />

        <Select
          value={filterResource}
          onChange={(v) => { setFilterResource(v); setPage(1) }}
          options={resourceOpts}
          placeholder="Semua Resource"
        />

        <ToolbarDivider />

        <ToolbarSearch
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          placeholder="Cari nomor / account / nama..."
        />

        <ToolbarGhostButton
          icon={<Search className="w-3.5 h-3.5 text-gray-500" />}
          onClick={handleSearch}
        />

        <ToolbarGhostButton
          icon={<RefreshCw className={`w-3.5 h-3.5 text-blue-500 ${loading ? 'animate-spin' : ''}`} />}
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

      {error && (
        <div className="mt-2 px-3 py-2 text-sm text-red-600 bg-red-50 border border-red-200 rounded">
          {error}
        </div>
      )}

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0 mt-2">
        <DataTable<TindakanRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.rmtm_id}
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
            ? ctxMenu.row.rmtm_id === r.rmtm_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.rmtm_id) ? 'bg-blue-50' : undefined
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
                  checked={selectedIds.has(r.rmtm_id)}
                  onChange={() => toggleSelect(r.rmtm_id)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer"
                />
              ),
            },
            {
              key: 'tanggal',
              header: 'Date',
              sortable: true,
              className: 'w-[130px]',
              cell: (r) => <span className="whitespace-nowrap text-gray-700">{fmtDateTime(r.tanggal)}</span>,
            },
            {
              key: 'rmtm_norm',
              header: 'Number',
              sortable: true,
              className: 'w-[150px]',
              cell: (r) => (
                <button
                  type="button"
                  className="font-mono font-medium text-brand-600 hover:underline text-left"
                  onClick={() => openEdit(r)}
                >
                  {r.rmtm_norm ?? '-'}
                </button>
              ),
            },
            {
              key: 'account',
              header: 'Account',
              className: 'w-[100px]',
              cell: (r) => <span className="text-gray-700">{r.account ?? '-'}</span>,
            },
            {
              key: 'nama',
              header: 'Name',
              cell: (r) => <span className="text-gray-700 truncate">{r.nama ?? '-'}</span>,
            },
            {
              key: 'source',
              header: 'Source',
              className: 'w-[150px]',
              cell: (r) => <span className="text-gray-700 truncate">{r.source ?? '-'}</span>,
            },
            {
              key: 'type',
              header: 'Type',
              className: 'w-[90px]',
              cell: (r) => <span className="text-gray-700">{r.type ?? '-'}</span>,
            },
            {
              key: 'resource',
              header: 'Resource',
              className: 'w-[140px]',
              cell: (r) => <span className="text-gray-700 truncate">{r.resource ?? '-'}</span>,
            },
            {
              key: 'keterangan',
              header: 'Keterangan',
              cell: (r) => (
                <span className="text-gray-700 truncate max-w-[160px] block">{r.keterangan || '-'}</span>
              ),
            },
            {
              key: 'rmtm_rekammedis',
              header: 'Rekam Medis',
              className: 'w-[110px]',
              cell: (r) => (
                <button
                  type="button"
                  className="text-brand-600 hover:underline"
                  onClick={() => openDetail(r)}
                >
                  Lihat
                </button>
              ),
            },
            {
              key: 'jam_datang',
              header: 'Jam Dtg.',
              className: 'w-[70px]',
              align: 'center',
              cell: (r) => <span className="whitespace-nowrap text-gray-700">{fmtTime(r.jam_datang)}</span>,
            },
            {
              key: 'jam_tindakan',
              header: 'Jam Tind.',
              className: 'w-[70px]',
              align: 'center',
              cell: (r) => <span className="whitespace-nowrap text-gray-700">{fmtTime(r.jam_tindakan)}</span>,
            },
            {
              key: 'jam_selesai',
              header: 'Jam Sel.',
              className: 'w-[70px]',
              align: 'center',
              cell: (r) => <span className="whitespace-nowrap text-gray-700">{fmtTime(r.jam_selesai)}</span>,
            },
            {
              key: 'rmtm_status',
              header: 'Status',
              sortable: true,
              className: 'w-[80px]',
              cell: (r) => (
                <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${statusColor(r.rmtm_status)}`}>
                  {r.rmtm_status}
                </span>
              ),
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
        onRefresh={() => fetchData(page, selectedCabang, dateFrom, dateTo, filterType, filterResource, search, limit, sort)}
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
              <History className="w-3.5 h-3.5 text-gray-500" />
              Edit Status
            </button>
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left"
              onClick={() => promptDelete([ctxMenu.row.rmtm_id])}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus
            </button>
          </div>
        </>
      )}

      {/* Edit Modal (status master saja — tidak ada Add) */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit Tindakan"
        width={420}
        centered
        bodyPadding
        headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setEditOpen(false)} disabled={editSaving}>
              Batal
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveEdit} disabled={editSaving}>
              {editSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }
      >
        {editRow && (
          <div className="px-5 py-4 flex flex-col gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Number</label>
              <div className="h-9 px-3 flex items-center text-[13px] bg-gray-50 border border-gray-200 rounded text-gray-500 truncate">
                {editRow.rmtm_norm} — {editRow.nama ?? '-'}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Status <span className="text-red-500">*</span>
              </label>
              <SmallSelect
                value={editStatus}
                onChange={setEditStatus}
                options={STATUS_OPTS}
                placeholder="— Pilih status —"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Detail Tindakan Modal ("Rekam Medis") — read-only */}
      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title="Detail Tindakan"
        subtitle={detailRow ? `${detailRow.rmtm_norm} — ${detailRow.nama ?? '-'}` : undefined}
        width={720}
        centered
      >
        <DataTable<DetailRow>
          data={detailRows}
          loading={detailLoading}
          fontSize={13}
          rowKey={(r) => r.rmt_id}
          emptyMessage="Belum ada tindakan tercatat."
          stickyHeader={false}
          className="border-0 rounded-none"
          columns={[
            { key: 'rmt_treatmentkode', header: 'Kode', className: 'w-[90px]', cell: (r) => <span className="font-mono text-xs">{r.rmt_treatmentkode ?? '-'}</span> },
            { key: 'rmt_treatmentname', header: 'Treatment', cell: (r) => <span className="truncate">{r.rmt_treatmentname ?? '-'}</span> },
            { key: 'rmt_type', header: 'Type', className: 'w-[130px]' },
            { key: 'rmt_asistensi', header: 'Asistensi', className: 'w-[120px]', cell: (r) => <span>{r.rmt_asistensi ?? '-'}</span> },
            { key: 'rmt_qty', header: 'Qty', className: 'w-[50px]', align: 'center', cell: (r) => <span>{r.rmt_qty ?? '-'}</span> },
            {
              key: 'rmt_status', header: 'Status', className: 'w-[80px]',
              cell: (r) => <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${statusColor(r.rmt_status)}`}>{r.rmt_status}</span>,
            },
          ]}
        />
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Tindakan"
        message={`Yakin ingin menghapus ${deleteIds.length} data tindakan beserta detailnya? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Tindakan"
          refLabel={auditRow.rmtm_norm ?? ''}
          endpoint={`${API.tindakanAuditTrail}?rmtm_norm=${encodeURIComponent(auditRow.rmtm_norm ?? '')}`}
        />
      )}

      <UserAuditTrailModal
        open={moduleAuditOpen}
        onClose={() => setModuleAuditOpen(false)}
        modul="Tindakan"
      />
    </div>
  )
}
