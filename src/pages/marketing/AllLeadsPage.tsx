import { useState, useEffect, useCallback, useRef } from 'react'
import { List, RefreshCw, Archive, ArchiveRestore } from 'lucide-react'
import { toast } from 'sonner'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import LeadsGroupModal from './LeadsGroupModal'
import LeadsDetailModal from './LeadsDetailModal'
import AddLeadModal from './AddLeadModal'

const PAGE_SIZE = 15

interface LeadRow {
  lgroup_id: string
  lgroup_name: string
  lgroup_cabang: string
  lgroup_status: string
  cabang_nama: string
  last_update: string | null
  cnt_new: number
  cnt_contacted: number
  cnt_appointment: number
  cnt_lost: number
  cnt_converted: number
  cnt_app_canceled: number
  cnt_qualified: number
  cnt_total: number
}

interface LeadsListResponse {
  total: number
  results: LeadRow[]
}

function Badge({ count, color }: { count: number; color: string }) {
  if (!count) return <span className="text-gray-300">-</span>
  return (
    <span className={cn('inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded text-[11px] font-semibold', color)}>
      {count}
    </span>
  )
}

export default function AllLeadsPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [groupModalOpen, setGroupModalOpen] = useState(false)
  const [addLeadOpen, setAddLeadOpen] = useState(false)
  const [detailModal, setDetailModal] = useState<{ open: boolean; lgroupId: string; lgroupName: string; cabang: string; cabangNama: string }>({ open: false, lgroupId: '', lgroupName: '', cabang: '', cabangNama: '' })

  const [showLost, setShowLost] = useState(false)
  const [showArchive, setShowArchive] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')

  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [statusConfirm, setStatusConfirm] = useState<'Archived' | 'Open' | null>(null)
  const [updatingStatus, setUpdatingStatus] = useState(false)

  const [rows, setRows] = useState<LeadRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)

  const fetchData = useCallback(async (p: number, cab: string, q: string, lost: boolean, archive: boolean) => {
    if (!cab) return
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl

    setLoading(true)
    setError(null)
    try {
      const res = await apiFetch<LeadsListResponse>(API.leadsGetList, {
        method: 'POST',
        body: toFormBody({
          start: String((p - 1) * PAGE_SIZE),
          limit: String(PAGE_SIZE),
          query: q,
          cabang: cab,
          show_lost: lost ? '1' : '0',
          show_archive: archive ? '1' : '0',
        }),
        signal: ctrl.signal,
      })
      setRows(res.results ?? [])
      setTotal(res.total ?? 0)
      setSelected(new Set())
    } catch (e: unknown) {
      if ((e as Error)?.name !== 'AbortError') setError('Gagal memuat data')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData(page, selectedCabang, search, showLost, showArchive)
  }, [page, selectedCabang, search, showLost, showArchive, fetchData])

  function refresh() {
    fetchData(page, selectedCabang, search, showLost, showArchive)
  }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const allChecked = rows.length > 0 && rows.every((r) => selected.has(r.lgroup_id))
  const someChecked = rows.some((r) => selected.has(r.lgroup_id))

  function toggleAll() {
    if (allChecked) setSelected(new Set())
    else setSelected(new Set(rows.map((r) => r.lgroup_id)))
  }

  // Apakah semua yang terpilih sudah Archived → tampilkan tombol Set Open
  const selectedRows = rows.filter((r) => selected.has(r.lgroup_id))
  const allSelectedArchived = selectedRows.length > 0 && selectedRows.every((r) => r.lgroup_status === 'Archived')

  async function handleUpdateStatus(status: 'Archived' | 'Open') {
    if (selected.size === 0) return
    setUpdatingStatus(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.leadsGroupUpdateStatus, {
        method: 'POST',
        body: toFormBody({ lgroup_ids: Array.from(selected).join(','), lgroup_status: status }),
      })
      if (!res.success) throw new Error(res.msg ?? 'Gagal mengubah status')
      toast.success(res.msg ?? 'Status berhasil diubah')
      setStatusConfirm(null)
      setSelected(new Set())
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setUpdatingStatus(false)
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter') { setSearch(searchInput); setPage(1) }
  }

  function handleReset() {
    setSearchInput('')
    setSearch('')
    setPage(1)
  }

  const columns: DataTableColumn<LeadRow>[] = [
    {
      key: '_chk',
      header: (
        <input
          type="checkbox"
          checked={allChecked}
          ref={(el) => { if (el) el.indeterminate = someChecked && !allChecked }}
          onChange={toggleAll}
          className="w-4 h-4 rounded border-gray-300 text-brand-600"
        />
      ),
      align: 'center',
      className: 'w-10',
      cell: (row) => (
        <input
          type="checkbox"
          checked={selected.has(row.lgroup_id)}
          onChange={() => toggleOne(row.lgroup_id)}
          className="w-4 h-4 rounded border-gray-300 text-brand-600"
        />
      ),
    },
    {
      key: 'lgroup_name',
      header: 'Nama Group',
      sortable: true,
      cell: (row) => (
        <button
          onClick={() => setDetailModal({ open: true, lgroupId: row.lgroup_id, lgroupName: row.lgroup_name, cabang: row.lgroup_cabang, cabangNama: row.cabang_nama || row.lgroup_cabang })}
          className="font-medium text-blue-600 hover:text-blue-700 text-left"
        >
          {row.lgroup_name || '-'}
        </button>
      ),
    },
    {
      key: 'last_update',
      header: 'Last Update',
      sortable: true,
      cell: (row) => row.last_update
        ? <span className="text-gray-500 text-[12px]">{row.last_update}</span>
        : <span className="text-gray-300">-</span>,
    },
    {
      key: 'cabang_nama',
      header: 'Cabang',
      sortable: true,
      cell: (row) => row.cabang_nama || row.lgroup_cabang || '-',
    },
    {
      key: 'lgroup_status',
      header: 'Status',
      align: 'center',
      sortable: true,
      cell: (row) => (
        <span className={cn(
          'inline-flex px-1.5 py-0.5 rounded text-[11px] font-semibold',
          row.lgroup_status === 'Archived' ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'
        )}>
          {row.lgroup_status || 'Open'}
        </span>
      ),
    },
    {
      key: 'cnt_new',
      header: 'New',
      align: 'center',
      cell: (row) => <Badge count={Number(row.cnt_new)} color="bg-blue-100 text-blue-700" />,
    },
    {
      key: 'cnt_contacted',
      header: 'Contacted',
      align: 'center',
      cell: (row) => <Badge count={Number(row.cnt_contacted)} color="bg-cyan-100 text-cyan-700" />,
    },
    {
      key: 'cnt_appointment',
      header: 'Appt',
      align: 'center',
      cell: (row) => <Badge count={Number(row.cnt_appointment)} color="bg-purple-100 text-purple-700" />,
    },
    {
      key: 'cnt_lost',
      header: 'Lost',
      align: 'center',
      cell: (row) => <Badge count={Number(row.cnt_lost)} color="bg-red-100 text-red-600" />,
    },
    {
      key: 'cnt_converted',
      header: 'Converted',
      align: 'center',
      cell: (row) => <Badge count={Number(row.cnt_converted)} color="bg-green-100 text-green-700" />,
    },
    {
      key: 'cnt_app_canceled',
      header: 'Canceled',
      align: 'center',
      cell: (row) => <Badge count={Number(row.cnt_app_canceled)} color="bg-orange-100 text-orange-600" />,
    },
    {
      key: 'cnt_qualified',
      header: 'Qualified',
      align: 'center',
      cell: (row) => <Badge count={Number(row.cnt_qualified)} color="bg-emerald-100 text-emerald-700" />,
    },
    {
      key: 'cnt_total',
      header: 'Total',
      align: 'center',
      sortable: true,
      cell: (row) => <Badge count={Number(row.cnt_total)} color="bg-gray-100 text-gray-700" />,
    },
  ]

  return (
    <div className="flex flex-col gap-0 p-4">
      <PageHeader
        breadcrumbs={[{ label: 'Marketing', href: '#' }, { label: 'All Leads' }]}
        title="All Leads"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={(kode) => { setSelectedCabang(kode); setPage(1) }}
          />
        }
      />

      {/* Card: toolbar + tabel + pagination */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">

      {/* Toolbar */}
      <Toolbar className="border-gray-300">

        <ToolbarGhostButton icon={<List className="w-3.5 h-3.5 text-brand-500" />} onClick={() => setGroupModalOpen(true)}>Leads Group</ToolbarGhostButton>

        <ToolbarDivider />

        {/* Archive / Set Open — enabled hanya jika ada yang dicentang */}
        {allSelectedArchived ? (
          <Button
            size="sm"
            variant="outline"
            icon={<ArchiveRestore className="w-3.5 h-3.5 text-green-600" strokeWidth={2.2} />}
            style={{ zoom: '90%' }}
            disabled={selected.size === 0}
            onClick={() => setStatusConfirm('Open')}
          >
            Set Open ({selected.size})
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            icon={<Archive className="w-3.5 h-3.5 text-amber-600" strokeWidth={2.2} />}
            style={{ zoom: '90%' }}
            disabled={selected.size === 0}
            onClick={() => setStatusConfirm('Archived')}
          >
            Archived {selected.size > 0 ? `(${selected.size})` : ''}
          </Button>
        )}

        <ToolbarDivider />

        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)} onKeyDown={handleKeyDown} placeholder="Cari nama, no, campaign..." />

        {search && (
          <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>Reset</ToolbarGhostButton>
        )}

        <ToolbarDivider />

        {/* Tampilkan Lost */}
        <label className="flex items-center gap-1.5 text-[14px] text-gray-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showLost}
            onChange={(e) => { setShowLost(e.target.checked); setPage(1) }}
            className="w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
          />
          Tampilkan Lost
        </label>

        {/* Show Archive Leads */}
        <label className="flex items-center gap-1.5 text-[14px] text-gray-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showArchive}
            onChange={(e) => { setShowArchive(e.target.checked); setPage(1) }}
            className="w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
          />
          Show Archive Leads
        </label>
      </Toolbar>

      {/* Table */}
      <DataTable
        columns={columns}
        data={rows}
        rowKey={(row) => row.lgroup_id}
        fontSize={TABLE_FONT_SIZE}
        rowHeight={TABLE_ROW_HEIGHT}
        loading={loading}
        error={error}
        emptyMessage="Tidak ada leads ditemukan"
        stickyHeader={false}
        className="!flex-none border-0 border-x-0 border-t-0 rounded-none"
      />

      {/* Pagination */}
      <Pagination
        page={page}
        total={total}
        limit={PAGE_SIZE}
        loading={loading}
        onPageChange={setPage}
        onRefresh={refresh}
      />

      </div>{/* end card */}

      <LeadsGroupModal
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        cabang={selectedCabang}
        onChanged={refresh}
      />
      <LeadsDetailModal
        open={detailModal.open}
        onClose={() => setDetailModal((p) => ({ ...p, open: false }))}
        lgroupId={detailModal.lgroupId}
        lgroupName={detailModal.lgroupName}
        cabang={detailModal.cabang}
        cabangNama={detailModal.cabangNama}
      />
      <AddLeadModal
        open={addLeadOpen}
        onClose={() => setAddLeadOpen(false)}
        onCreated={() => { setAddLeadOpen(false); refresh() }}
        lgroupId=""
        cabang={selectedCabang}
      />

      <ConfirmDialog
        open={!!statusConfirm}
        onClose={() => setStatusConfirm(null)}
        onConfirm={() => statusConfirm && handleUpdateStatus(statusConfirm)}
        title={statusConfirm === 'Archived' ? 'Arsipkan Lead Group?' : 'Buka Lead Group?'}
        message={
          statusConfirm === 'Archived'
            ? <>Anda akan mengubah status <span className="font-semibold">{selected.size} group</span> menjadi <span className="font-semibold text-amber-600">Archived</span>.</>
            : <>Anda akan mengubah status <span className="font-semibold">{selected.size} group</span> menjadi <span className="font-semibold text-green-600">Open</span>.</>
        }
        confirmText={statusConfirm === 'Archived' ? 'Ya, Arsipkan' : 'Ya, Buka'}
        cancelText="Batal"
        variant={statusConfirm === 'Archived' ? 'danger' : 'primary'}
        loading={updatingStatus}
      />
    </div>
  )
}
