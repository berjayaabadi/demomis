import { useState, useEffect } from 'react'
import { RefreshCw } from 'lucide-react'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import ViewAppointmentModal from './ViewAppointmentModal'
import { API, apiFetch, toFormBody } from '@/lib/api'

interface ResourceRow {
  user_id: string
  user_name: string
  user_nama: string
  schedule_timefrom_hari_ini: string
  schedule_timeto_hari_ini: string
  total_appointment_hari_ini: number
  total_tindakan_hari_ini: number
}

interface Props {
  open: boolean
  onClose: () => void
  tanggal: string   // YYYY-MM-DD
  cabang: string
  role?: string
}

const PAGE_LIMIT = 20

function fmtTime(t?: string) {
  if (!t) return '-'
  return t.slice(0, 5)
}

export default function CheckResourceModal({ open, onClose, tanggal, cabang, role = 'Dokter' }: Props) {
  const [rows,    setRows]    = useState<ResourceRow[]>([])
  const [total,   setTotal]   = useState(0)
  const [page,    setPage]    = useState(1)
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [search,  setSearch]  = useState('')
  const [searchInput, setSearchInput] = useState('')

  const [viewModal, setViewModal] = useState<{ open: boolean; resourceId: string; resourceName: string }>({
    open: false, resourceId: '', resourceName: '',
  })

  useEffect(() => {
    if (!open || !tanggal || !cabang) return
    setPage(1)
    setSearch('')
    setSearchInput('')
    fetchData(1, '')
  }, [open, tanggal, cabang, role])

  useEffect(() => {
    if (!open) return
    fetchData(page, search)
  }, [page])

  async function fetchData(pg: number, q: string) {
    setLoading(true)
    setError(null)
    try {
      const [y, m, d] = tanggal.split('-')
      const tgl = `${d}-${m}-${y}`
      const start = (pg - 1) * PAGE_LIMIT
      const res = await apiFetch<{ success: boolean; results: ResourceRow[]; total: number }>(
        API.getJadwalResource, {
          method: 'POST',
          body: toFormBody({ tgl, cabang, role, search: q, start: String(start), limit: String(PAGE_LIMIT) }),
        }
      )
      if (!res.success) { setError('Gagal memuat data'); return }
      setRows(res.results ?? [])
      setTotal(res.total ?? 0)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }

  function handleSearch() {
    setPage(1)
    setSearch(searchInput)
    fetchData(1, searchInput)
  }

  function handleReset() {
    setSearchInput('')
    setSearch('')
    setPage(1)
    fetchData(1, '')
  }

  const columns: DataTableColumn<ResourceRow>[] = [
    {
      key: 'schedule_timefrom_hari_ini',
      header: 'Time From',
      sortable: true,
      nowrap: true,
      cell: (r) => fmtTime(r.schedule_timefrom_hari_ini),
    },
    {
      key: 'schedule_timeto_hari_ini',
      header: 'Time To',
      sortable: true,
      nowrap: true,
      cell: (r) => fmtTime(r.schedule_timeto_hari_ini),
    },
    {
      key: 'user_name',
      header: 'Sales Group',
      sortable: true,
    },
    {
      key: 'user_nama',
      header: 'Nama Lengkap',
      sortable: true,
    },
    {
      key: 'total_appointment_hari_ini',
      header: 'Total App (Hari)',
      sortable: true,
      align: 'center',
      cell: (r) => (
        <span className={`inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded text-xs font-semibold ${
          r.total_appointment_hari_ini > 0 ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-400'
        }`}>
          {r.total_appointment_hari_ini}
        </span>
      ),
    },
    {
      key: 'total_tindakan_hari_ini',
      header: 'Total (Hari)',
      sortable: true,
      align: 'center',
      cell: (r) => (
        <span className={`inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded text-xs font-semibold ${
          r.total_tindakan_hari_ini > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-400'
        }`}>
          {r.total_tindakan_hari_ini}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      align: 'center',
      sortable: false,
      cell: (r) => (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setViewModal({ open: true, resourceId: r.user_id, resourceName: r.user_nama })}
        >
          View Appointment
        </Button>
      ),
    },
  ]

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Check Available Resource"
        subtitle={tanggal}
        width="88vw"
        centered
        zoom={1}
        maxHeight="82vh"
        footer={
          <Button variant="outline" onClick={onClose}>
            Tutup
          </Button>
        }
      >
        <div className="flex flex-col min-h-0 px-4 py-3" style={{ height: '68vh', zoom: "90%" }}>

          {/* Toolbar */}
          <div className="flex items-center gap-2 px-3 py-2 bg-gray-50 border-x border-t border-gray-300 rounded-t-lg flex-shrink-0">
            <label className="text-theme-sm text-gray-600 flex items-center gap-2">
              <span>Cari:</span>
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                placeholder="Nama dokter, sales group..."
                className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[220px]"
              />
            </label>
            <Button
              variant="ghost"
              size="sm"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={handleReset}
            >
              Reset
            </Button>
          </div>

          {/* Table */}
          <DataTable
            columns={columns}
            data={rows}
            rowKey={(r) => r.user_id}
            loading={loading}
            error={error ?? undefined}
            emptyMessage="Tidak ada resource pada tanggal ini"
            stickyHeader={false}
            rowHeight={TABLE_ROW_HEIGHT}
            fontSize={TABLE_FONT_SIZE}
          />

          {/* Pagination */}
          <Pagination
            page={page}
            total={total}
            limit={PAGE_LIMIT}
            loading={loading}
            onPageChange={setPage}
            onRefresh={() => fetchData(page, search)}
          />
        </div>
      </Modal>

      <ViewAppointmentModal
        open={viewModal.open}
        onClose={() => setViewModal((m) => ({ ...m, open: false }))}
        resourceId={viewModal.resourceId}
        resourceName={viewModal.resourceName}
        date={tanggal}
      />
    </>
  )
}
